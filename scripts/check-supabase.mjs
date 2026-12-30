#!/usr/bin/env node
/**
 * Checks that the app can reach your Supabase project with the anon key and
 * that supabase/schema.sql and supabase/sync.sql have been applied. Sends no
 * content. The one thing it creates is a throwaway anonymous user, to prove
 * anonymous sign-ins are on for "Still there?" reports. It also calls the
 * account cleanup function for an id that belongs to nobody, which changes
 * nothing.
 *
 * Usage: node scripts/check-supabase.mjs   (or npm run supabase:check)
 */
import { existsSync, readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");

function loadDotEnv() {
  const file = join(root, ".env");
  if (!existsSync(file)) return {};
  const env = {};
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (match && !line.trim().startsWith("#")) env[match[1]] = match[2].replace(/^["']|["']$/g, "");
  }
  return env;
}

const env = { ...loadDotEnv(), ...process.env };
const url = env.SUPABASE_URL;
const anonKey = env.SUPABASE_ANON_KEY;
const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;

let failed = false;
const ok = (msg) => console.log(`  ok    ${msg}`);
const bad = (msg) => {
  failed = true;
  console.log(`  FAIL  ${msg}`);
};
const skip = (msg) => console.log(`  skip  ${msg}`);

console.log("Supabase check\n");

if (!url) bad("SUPABASE_URL is not set in .env");
else ok(`SUPABASE_URL is ${url}`);

if (!anonKey) bad("SUPABASE_ANON_KEY is not set in .env (Project Settings > API Keys > anon / public)");
else ok("SUPABASE_ANON_KEY is set");

if (!url || !anonKey) {
  console.log("\nFill in .env and run this again.");
  process.exit(1);
}

const anon = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });

// The anon key has no select policy, so a successful call returns no rows.
// A missing table comes back as an error instead.
let submissionsOk = false;
{
  const { error } = await anon.from("submissions").select("id", { head: true, count: "exact" });
  if (!error) {
    submissionsOk = true;
    ok("submissions table exists and answers the anon key");
  }
  else if (/does not exist|schema cache|PGRST205|42P01/i.test(`${error.code} ${error.message}`)) {
    bad("submissions table not found. Run supabase/schema.sql in the SQL Editor.");
  } else if (/Invalid API key|JWT/i.test(error.message)) {
    bad(`the anon key was rejected: ${error.message}`);
  } else {
    bad(`unexpected error from the submissions table: ${error.message}`);
  }
}

// Photos of finds already in the guide need a column that arrived after the
// first schema. An older project gets it by running schema.sql again.
if (submissionsOk) {
  const { error } = await anon.from("submissions").select("for_entry_id", { head: true, count: "exact" });
  if (!error) ok("submissions table has the for_entry_id column (photos of existing finds)");
  else if (/for_entry_id|42703|column/i.test(`${error.code} ${error.message}`)) {
    bad("submissions table has no for_entry_id column. Run supabase/schema.sql again; it adds the column and is safe to re-run.");
  } else {
    bad(`unexpected error checking the for_entry_id column: ${error.message}`);
  }
}

// The anon key must not be able to read the queue.
{
  const { data, error } = await anon.from("submissions").select("id").limit(1);
  if (error) bad(`reading the queue with the anon key errored instead of returning nothing: ${error.message}`);
  else if (Array.isArray(data) && data.length === 0) ok("anon key cannot read the review queue (row-level security is on)");
  else bad("anon key CAN read submissions. Row-level security is not applied; run schema.sql again.");
}

// "Still there?" reports live in their own insert-only table.
{
  const { error } = await anon.from("confirmations").select("id", { head: true, count: "exact" });
  if (!error) ok("confirmations table exists and answers the anon key");
  else if (/does not exist|schema cache|PGRST205|42P01/i.test(`${error.code} ${error.message}`)) {
    bad("confirmations table not found. Run supabase/schema.sql in the SQL Editor.");
  } else {
    bad(`unexpected error from the confirmations table: ${error.message}`);
  }
}

{
  const { data, error } = await anon.from("confirmations").select("id").limit(1);
  if (error) bad(`reading reports with the anon key errored instead of returning nothing: ${error.message}`);
  else if (Array.isArray(data) && data.length === 0) ok("anon key cannot read reports (row-level security is on)");
  else bad("anon key CAN read confirmations. Row-level security is not applied; run schema.sql again.");
}

// Synced progress lives in its own table that only a signed-in email account can
// touch. The plain anon key should be refused outright (permission denied) or
// see nothing; either way no row comes back.
{
  const { data, error } = await anon.from("progress_sync").select("user_id").limit(1);
  if (error && /does not exist|schema cache|PGRST205|42P01/i.test(`${error.code} ${error.message}`)) {
    bad("progress_sync table not found. Run supabase/sync.sql in the SQL Editor.");
  } else if (error && /permission denied|42501/i.test(`${error.code} ${error.message}`)) {
    ok("progress_sync exists and refuses the anon key");
  } else if (error) {
    bad(`unexpected error from the progress_sync table: ${error.message}`);
  } else if (Array.isArray(data) && data.length === 0) {
    ok("progress_sync exists and the anon key sees nothing in it");
  } else {
    bad("anon key CAN read progress_sync. Run supabase/sync.sql again.");
  }
}

// Before the delete-account function deletes a user it calls
// public.purge_account_data, which sync.sql creates. Without it every in-app
// account deletion fails. The plain anon key must be refused here: the
// function is for the service role alone. The id below belongs to nobody, so
// even on a project that left the function open, this call changes nothing.
const NOBODY = "00000000-0000-0000-0000-000000000000";
{
  const { error } = await anon.rpc("purge_account_data", { target_user: NOBODY });
  const text = error ? `${error.code} ${error.message}` : "";
  if (error && /PGRST202|schema cache/i.test(text)) {
    bad("purge_account_data function not found. Run supabase/sync.sql again in the SQL Editor; account deletion fails without it.");
  } else if (error && /permission denied for function/i.test(text)) {
    ok("purge_account_data exists and refuses the anon key");
  } else if (!error || /permission denied|42501/i.test(text)) {
    // Either it ran, or it got as far as a table before being stopped.
    bad("anon key CAN call purge_account_data. Run supabase/sync.sql again; it takes that right away.");
  } else {
    bad(`unexpected error from the purge_account_data function: ${error.message}`);
  }
}

// "Still there?" reports sign in anonymously so each row is tied to a server-issued
// id. A fresh client, so the checks above stayed on the plain anon role.
{
  const probe = createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { error } = await probe.auth.signInAnonymously();
  if (!error) {
    ok("anonymous sign-ins are on (this created one throwaway anonymous user)");
    await probe.auth.signOut().catch(() => {});
  } else if (/anonymous/i.test(error.message)) {
    bad("anonymous sign-ins are off. Turn them on under Authentication > Sign In / Providers > Anonymous, or reports will fail.");
  } else {
    bad(`anonymous sign-in failed: ${error.message}`);
  }
}

if (serviceKey) {
  const service = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await service.storage.getBucket("submission-photos");
  if (error) bad(`photo bucket not found with the service role key: ${error.message}`);
  else if (data.public) bad("submission-photos bucket is public; it should be private. Run schema.sql again.");
  else ok("submission-photos bucket exists and is private");

  const { count, error: countError } = await service.from("submissions").select("id", { head: true, count: "exact" });
  if (countError) bad(`service role key could not read submissions: ${countError.message}`);
  else ok(`service role key works; ${count ?? 0} submission${count === 1 ? "" : "s"} in the table`);

  // Run the account cleanup the way the delete-account function does, for the
  // id that belongs to nobody. It matches no photo and no report, so nothing
  // changes, but it shows the service role is allowed to run every statement
  // in it. A failure here means in-app account deletion is failing too.
  const { data: purged, error: purgeError } = await service.rpc("purge_account_data", { target_user: NOBODY });
  if (purgeError) {
    bad(`service role key could not run purge_account_data, so account deletion will fail: ${purgeError.message}`);
  } else if (purged?.photos_released === 0 && purged?.reports_deleted === 0) {
    ok("service role key can run purge_account_data (tried with an id that belongs to nobody; nothing changed)");
  } else {
    bad(`purge_account_data answered something unexpected: ${JSON.stringify(purged)}`);
  }
} else {
  skip("SUPABASE_SERVICE_ROLE_KEY not set; the bucket check and the trial run of purge_account_data need it (only the import script uses this key)");
}

console.log(failed ? "\nSomething needs attention above." : "\nAll good. Restart npm start so the app picks up .env, then send a test suggestion from your phone.");
process.exit(failed ? 1 : 0);
