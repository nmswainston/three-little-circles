import { createSupabaseTransport } from '../src/lib/syncTransport';
import type { SupabaseClient } from '@supabase/supabase-js';

type Call = { method: string; args: unknown[] };

/** A chainable stand-in for the query builder that records the calls and resolves to `result`. */
function fakeClient(result: unknown) {
  const calls: Call[] = [];
  const builder: Record<string, unknown> = {};
  for (const method of ['from', 'select', 'insert', 'update', 'eq']) {
    builder[method] = (...args: unknown[]) => {
      calls.push({ method, args });
      return builder;
    };
  }
  builder.maybeSingle = () => Promise.resolve(result);
  builder.single = () => Promise.resolve(result);
  builder.then = (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve);
  return { client: builder as unknown as SupabaseClient, calls };
}

const doc = { app: 'three-little-circles', format: 1 } as never;

describe('createSupabaseTransport', () => {
  it('reads only the signed-in accounts row', async () => {
    const { client, calls } = fakeClient({ data: { data: { x: 1 }, updated_at: '2026-12-15T10:00:00.123456+00:00' }, error: null });
    const row = await createSupabaseTransport(client, 'user-1').read();
    expect(row).toEqual({ data: { x: 1 }, updatedAt: '2026-12-15T10:00:00.123456+00:00' });
    expect(calls).toContainEqual({ method: 'from', args: ['progress_sync'] });
    expect(calls).toContainEqual({ method: 'eq', args: ['user_id', 'user-1'] });
  });

  it('returns null when the account has no row yet', async () => {
    const { client } = fakeClient({ data: null, error: null });
    expect(await createSupabaseTransport(client, 'u').read()).toBeNull();
  });

  it('throws a read error so the runner can report it', async () => {
    const { client } = fakeClient({ data: null, error: new Error('boom') });
    await expect(createSupabaseTransport(client, 'u').read()).rejects.toThrow('boom');
  });

  it('creates the row under the account id', async () => {
    const { client, calls } = fakeClient({ data: { updated_at: 't1' }, error: null });
    expect(await createSupabaseTransport(client, 'user-1').create(doc)).toEqual({ updatedAt: 't1' });
    expect(calls).toContainEqual({ method: 'insert', args: [{ user_id: 'user-1', data: doc }] });
  });

  it('reports a row that already exists as a conflict, not an error', async () => {
    const { client } = fakeClient({ data: null, error: { code: '23505', message: 'duplicate key' } });
    expect(await createSupabaseTransport(client, 'u').create(doc)).toBe('conflict');
  });

  it('throws other create errors', async () => {
    const { client } = fakeClient({ data: null, error: { code: '42501', message: 'denied' } });
    await expect(createSupabaseTransport(client, 'u').create(doc)).rejects.toMatchObject({ code: '42501' });
  });

  it('updates only when updated_at still matches, and returns the new one', async () => {
    const { client, calls } = fakeClient({ data: [{ updated_at: 't2' }], error: null });
    expect(await createSupabaseTransport(client, 'user-1').update(doc, 't1')).toEqual({ updatedAt: 't2' });
    expect(calls).toContainEqual({ method: 'eq', args: ['user_id', 'user-1'] });
    expect(calls).toContainEqual({ method: 'eq', args: ['updated_at', 't1'] });
  });

  it('reports an update that matched no row as a conflict', async () => {
    const { client } = fakeClient({ data: [], error: null });
    expect(await createSupabaseTransport(client, 'u').update(doc, 't1')).toBe('conflict');
  });
});
