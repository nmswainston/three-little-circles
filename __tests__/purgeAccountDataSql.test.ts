import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PURGE_ARGUMENT, PURGE_FUNCTION } from '../supabase/functions/delete-account/handler';

// supabase/sync.sql is pasted into the SQL editor by hand, so nothing here can
// run it. These tests read it as text and pin the parts of the account
// cleanup function that must not quietly change: who may call it, that it
// keeps the photos, and that its name matches what the Edge Function calls.

const root = join(__dirname, '..');
const read = (...parts: string[]) => readFileSync(join(root, ...parts), 'utf8');

/** The SQL with comments dropped, whitespace collapsed and letters lowered. */
const sql = read('supabase', 'sync.sql')
  .split(/\r?\n/)
  .map((line) => line.replace(/--.*$/, ''))
  .join('\n')
  .replace(/\s+/g, ' ')
  .toLowerCase();

const name = `public.${PURGE_FUNCTION}`;
const start = sql.indexOf(`create or replace function ${name}(`);
const end = sql.indexOf('$$;', start);
/** Everything from "create or replace function" to the closing "$$;". */
const definition = start === -1 || end === -1 ? '' : sql.slice(start, end + 3);
/** The clauses before the body: arguments, return type, security, search_path. */
const header = definition.slice(0, definition.indexOf('as $$'));

describe('sync.sql: the account cleanup function', () => {
  it('exists under the name and argument the Edge Function calls it with', () => {
    expect(PURGE_FUNCTION).toBe('purge_account_data');
    expect(PURGE_ARGUMENT).toBe('target_user');
    expect(definition).not.toBe('');
    expect(header).toContain(`create or replace function ${name}(${PURGE_ARGUMENT} uuid) returns jsonb`);
  });

  it('can be created again by rerunning the file without losing its grants', () => {
    // Dropping a function throws its grants away, and the recreated one would
    // be open to every role again until the revoke below it ran.
    expect(sql).not.toContain(`drop function ${name}`);
    expect(sql).not.toContain(`drop function if exists ${name}`);
  });

  it('runs with the rights of its caller and a fixed, empty search_path', () => {
    expect(header).toContain('security invoker');
    expect(header).not.toContain('security definer');
    expect(header).toContain("set search_path = ''");
  });

  it('is closed to the app and open only to the service role', () => {
    expect(sql).toContain(`revoke execute on function ${name}(uuid) from public, anon, authenticated;`);
    // Every grant in the file that could reach this function: one that names
    // it, in any wording ("grant all on function ..." opens it as surely as
    // "grant execute"), and one that covers every function in a schema at
    // once. The single grant to the service role is the only one allowed.
    const grants = sql
      .split(';')
      .map((statement) => statement.trim())
      .filter((statement) => statement.startsWith('grant '))
      .filter((statement) => /purge_account_data|all (functions|routines|procedures)/.test(statement));
    const grant = `grant execute on function ${name}(uuid) to service_role`;
    expect(grants).toEqual([grant]);
    // The revoke has to come after the function exists and before the grant.
    const revokeAt = sql.indexOf(`revoke execute on function ${name}(uuid)`);
    expect(revokeAt).toBeGreaterThan(end);
    expect(sql.indexOf(`${grant};`)).toBeGreaterThan(revokeAt);
  });

  it('never deletes a photo: nothing in the file deletes from the storage schema', () => {
    expect(sql).not.toMatch(/delete\s+from\s+(only\s+)?storage\./);
    expect(sql).not.toMatch(/truncate[^;]*storage\./);
    expect(sql).not.toMatch(/drop\s+table[^;]*storage\./);
  });

  it('clears both owner columns for that user, and only in the submission-photos bucket', () => {
    const updates = [...definition.matchAll(/update storage\.objects set (.*?) where (.*?);/g)];
    // Two statements, in this order: one for a project that still has the
    // older "owner" column, and one for the day Supabase has removed it.
    expect(updates).toHaveLength(2);
    const [withOwner, withoutOwner] = updates.map(([statement, set, where]) => ({
      at: definition.indexOf(statement),
      set,
      where,
    }));

    // The first is the one that matters today. "owner" is the column the old
    // foreign key to auth.users sat on, so leaving the id in it is what made
    // deleting the user fail. It has to be cleared as well as owner_id, and a
    // row has to match on either column, or a photo that names the user in
    // only one of them is missed.
    expect(withOwner.set).toBe('owner = null, owner_id = null');
    expect(withOwner.where).toContain("bucket_id = 'submission-photos'");
    expect(withOwner.where).toContain(`(owner_id = ${PURGE_ARGUMENT}::text or owner = ${PURGE_ARGUMENT})`);

    // The second must not name "owner" at all, or it fails once the column
    // is gone, and every account deletion fails with it.
    expect(withoutOwner.set).toBe('owner_id = null');
    expect(withoutOwner.where).toContain("bucket_id = 'submission-photos'");
    expect(withoutOwner.where).toContain(`owner_id = ${PURGE_ARGUMENT}::text`);
    expect(withoutOwner.where).not.toMatch(/\bowner\b/);

    // Which of the two runs is decided by looking for the column first.
    const guardAt = definition.indexOf("attname = 'owner'");
    const elseAt = definition.indexOf(' else ', withOwner.at);
    expect(guardAt).toBeGreaterThan(-1);
    expect(guardAt).toBeLessThan(withOwner.at);
    expect(elseAt).toBeGreaterThan(withOwner.at);
    expect(elseAt).toBeLessThan(withoutOwner.at);

    // No other statement in the function writes to the storage schema.
    expect(definition.match(/(insert into|update|delete from) storage\./g)).toHaveLength(updates.length);
  });

  it("deletes that user's reports and nothing else in public", () => {
    const deletes = definition.match(/delete from [^;]+;/g) ?? [];
    expect(deletes).toEqual([`delete from public.confirmations where device_id = ${PURGE_ARGUMENT}::text;`]);
  });

  it('reports how many photos it released and reports it deleted', () => {
    expect(definition).toContain("jsonb_build_object('photos_released', photos_released, 'reports_deleted', reports_deleted)");
  });
});

describe('scripts/check-supabase.mjs', () => {
  it('probes the cleanup function by the same name and argument', () => {
    const script = read('scripts', 'check-supabase.mjs');
    expect(script).toContain(`"${PURGE_FUNCTION}"`);
    expect(script).toContain(`${PURGE_ARGUMENT}:`);
  });
});
