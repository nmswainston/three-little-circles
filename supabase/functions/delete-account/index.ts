// Deletes the signed-in account and everything tied to it.
//
// Deleting an auth user needs the service role key, which must never ship in
// the app, so the app calls this function instead. The function reads the
// caller's own sign-in token, refuses anything but a real (email) account,
// and deletes only that user. The synced progress row goes with the user
// (its foreign key cascades), and the function also removes the "Still
// there?" reports sent under that account's id.
//
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided to the function by
// Supabase itself. Nothing needs to be set by hand.
import { createClient } from "jsr:@supabase/supabase-js@2";

const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json(405, { error: "Use POST." });

  const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return json(401, { error: "Sign in first." });

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Ask Supabase who this token belongs to. Never trust an id sent in the body.
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return json(401, { error: "Sign in first." });
  if (data.user.is_anonymous) return json(400, { error: "Only a signed-in account can be deleted." });

  const userId = data.user.id;
  const reports = await admin.from("confirmations").delete().eq("device_id", userId);
  if (reports.error) return json(500, { error: "Could not delete the account. Try again." });

  const deleted = await admin.auth.admin.deleteUser(userId);
  if (deleted.error) return json(500, { error: "Could not delete the account. Try again." });

  return json(200, { ok: true });
});
