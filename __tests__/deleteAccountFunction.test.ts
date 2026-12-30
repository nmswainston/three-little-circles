import type { SupabaseClient } from '@supabase/supabase-js';
import {
  handleDeleteAccount,
  PURGE_ARGUMENT,
  PURGE_FUNCTION,
  type AdminClient,
} from '../supabase/functions/delete-account/handler';

// The Edge Function itself runs on Deno and cannot be loaded here, so these
// tests drive the handler it wraps with a stand-in for the service role
// client. No Supabase project is involved.

// Checked by `npm run typecheck`, not at run time: the real client has to fit
// the small shape the handler asks for, or index.ts would hand it something
// the handler cannot use.
type Assert<T extends true> = T;
export type RealClientFitsTheHandler = Assert<SupabaseClient extends AdminClient ? true : false>;

const USER_ID = '6f1c2a9e-1111-4222-8333-444444444444';
const OTHER_ID = '0a0a0a0a-5555-4666-8777-888888888888';
const EMAIL = 'guest@example.com';
const TOKEN = 'header.payload.signature';
const GENERIC_FAILURE = { status: 500, body: { error: 'Could not delete the account. Try again.' } };

type FakeUser = { id: string; email?: string; is_anonymous?: boolean };

/**
 * A stand-in for one Supabase project with one account in it. It models the
 * strictest case Supabase documents: the user cannot be deleted while a
 * Storage object still names them as its owner. Running the cleanup function
 * clears that ownership and deletes the reports. That the real SQL keeps the
 * photos themselves is pinned in purgeAccountDataSql.test.ts.
 */
function fakeProject(start: { photosOwned?: number; reports?: number } = {}) {
  const state = { photosOwned: start.photosOwned ?? 0, reports: start.reports ?? 0, userExists: true };
  const steps: string[] = [];
  const lines: { level: string; line: string }[] = [];

  const getUser = jest.fn(async (_token: string) => ({
    data: { user: { id: USER_ID, email: EMAIL, is_anonymous: false } as FakeUser | null },
    error: null as unknown,
  }));
  const rpc = jest.fn(async (_fn: string, _args: Record<string, unknown>) => {
    steps.push('cleanup');
    const counts = { photos_released: state.photosOwned, reports_deleted: state.reports };
    state.photosOwned = 0;
    state.reports = 0;
    return { data: counts as unknown, error: null as unknown };
  });
  const deleteUser = jest.fn(async (_id: string) => {
    steps.push('deleteUser');
    if (state.photosOwned > 0) {
      // What auth-js hands back when the database refuses the delete.
      return { data: { user: null }, error: { name: 'AuthRetryableFetchError', status: 500, message: 'Database error deleting user' } as unknown };
    }
    state.userExists = false;
    return { data: { user: {} }, error: null as unknown };
  });
  const admin = { auth: { getUser, admin: { deleteUser } }, rpc };
  const createAdmin = jest.fn(() => admin);
  const log = jest.fn((level: 'info' | 'error', line: string) => {
    lines.push({ level, line });
  });
  /** Each logged line, parsed. Every line the handler writes must be JSON. */
  const logged = () => lines.map(({ level, line }) => ({ level, ...(JSON.parse(line) as Record<string, unknown>) }));
  return { deps: { createAdmin, log }, createAdmin, getUser, rpc, deleteUser, log, state, steps, lines, logged };
}

/** A request as the app sends it, plus a body that records being read. */
function request(over: { method?: string; authorization?: string | null } = {}) {
  const authorization = over.authorization === undefined ? `Bearer ${TOKEN}` : over.authorization;
  const readBody = jest.fn(async () => ({ user_id: OTHER_ID, id: OTHER_ID, [PURGE_ARGUMENT]: OTHER_ID }));
  return {
    method: over.method ?? 'POST',
    headers: { get: (name: string) => (name.toLowerCase() === 'authorization' ? authorization : null) },
    json: readBody,
    text: readBody,
    readBody,
  };
}

describe('delete-account function: who may call it', () => {
  it('answers 405 to anything but POST and touches nothing', async () => {
    const fake = fakeProject();
    for (const method of ['GET', 'OPTIONS', 'DELETE']) {
      const result = await handleDeleteAccount(request({ method }), fake.deps);
      expect(result).toEqual({ status: 405, body: { error: 'Use POST.' } });
    }
    expect(fake.createAdmin).not.toHaveBeenCalled();
  });

  it('answers 401 when no token is sent, before the service role client is built', async () => {
    const fake = fakeProject();
    for (const authorization of [null, '', 'Bearer ']) {
      const result = await handleDeleteAccount(request({ authorization }), fake.deps);
      expect(result).toEqual({ status: 401, body: { error: 'Sign in first.' } });
    }
    expect(fake.createAdmin).not.toHaveBeenCalled();
    expect(fake.deleteUser).not.toHaveBeenCalled();
  });

  it('answers 401 when Supabase does not recognise the token', async () => {
    const fake = fakeProject();
    fake.getUser.mockResolvedValueOnce({ data: { user: null }, error: { name: 'AuthApiError', status: 403, message: 'invalid JWT' } });
    const result = await handleDeleteAccount(request(), fake.deps);
    expect(result).toEqual({ status: 401, body: { error: 'Sign in first.' } });
    expect(fake.getUser).toHaveBeenCalledWith(TOKEN);
    expect(fake.steps).toEqual([]);
  });

  it('refuses an anonymous user, who has no account to delete', async () => {
    const fake = fakeProject();
    fake.getUser.mockResolvedValueOnce({ data: { user: { id: USER_ID, is_anonymous: true } }, error: null });
    const result = await handleDeleteAccount(request(), fake.deps);
    expect(result).toEqual({ status: 400, body: { error: 'Only a signed-in account can be deleted.' } });
    expect(fake.steps).toEqual([]);
  });

  it('deletes the user the token belongs to and never reads an id from the body', async () => {
    const fake = fakeProject();
    const req = request();
    const result = await handleDeleteAccount(req, fake.deps);
    expect(result).toEqual({ status: 200, body: { ok: true } });
    expect(req.readBody).not.toHaveBeenCalled();
    expect(fake.deleteUser).toHaveBeenCalledTimes(1);
    expect(fake.deleteUser).toHaveBeenCalledWith(USER_ID);
    expect(JSON.stringify([fake.rpc.mock.calls, fake.deleteUser.mock.calls])).not.toContain(OTHER_ID);
  });
});

describe('delete-account function: cleanup first, user last', () => {
  it('deletes a guest who owns a photo: the cleanup for their own id runs first, then the user goes', async () => {
    const fake = fakeProject({ photosOwned: 1, reports: 2 });
    const result = await handleDeleteAccount(request(), fake.deps);

    expect(result).toEqual({ status: 200, body: { ok: true } });
    expect(fake.rpc).toHaveBeenCalledTimes(1);
    expect(fake.rpc).toHaveBeenCalledWith(PURGE_FUNCTION, { [PURGE_ARGUMENT]: USER_ID });
    expect(fake.steps).toEqual(['cleanup', 'deleteUser']);
    expect(fake.state).toEqual({ photosOwned: 0, reports: 0, userExists: false });
  });

  it('stops with a 500 when the cleanup fails, and leaves the user alone', async () => {
    const fake = fakeProject({ photosOwned: 1, reports: 2 });
    fake.rpc.mockResolvedValueOnce({
      data: null,
      error: { code: 'PGRST202', message: 'Could not find the function public.purge_account_data(target_user) in the schema cache', details: null, hint: null },
    });
    const result = await handleDeleteAccount(request(), fake.deps);

    expect(result).toEqual(GENERIC_FAILURE);
    expect(fake.deleteUser).not.toHaveBeenCalled();
    expect(fake.state.userExists).toBe(true);
    expect(fake.logged()).toEqual([
      expect.objectContaining({ level: 'error', fn: 'delete-account', step: 'purge_account_data', code: 'PGRST202', message: expect.stringContaining('schema cache') }),
    ]);
  });

  it('stops with a 500 when the cleanup throws, and still answers in JSON', async () => {
    const fake = fakeProject({ reports: 1 });
    fake.rpc.mockRejectedValueOnce(new TypeError('fetch failed'));
    const result = await handleDeleteAccount(request(), fake.deps);

    expect(result).toEqual(GENERIC_FAILURE);
    expect(fake.deleteUser).not.toHaveBeenCalled();
    expect(fake.logged()).toEqual([expect.objectContaining({ level: 'error', step: 'purge_account_data', name: 'TypeError', message: 'fetch failed' })]);
  });

  it('answers 500 when deleting the user fails, logs why, and a retry finishes the job', async () => {
    const fake = fakeProject({ photosOwned: 1, reports: 2 });
    fake.deleteUser.mockResolvedValueOnce({
      data: { user: null },
      error: { name: 'AuthRetryableFetchError', status: 502, message: 'Bad Gateway' },
    });

    const first = await handleDeleteAccount(request(), fake.deps);
    expect(first).toEqual(GENERIC_FAILURE);
    expect(fake.state.userExists).toBe(true);
    expect(fake.logged()).toEqual([
      expect.objectContaining({ level: 'error', step: 'delete_user', name: 'AuthRetryableFetchError', status: 502, message: 'Bad Gateway' }),
    ]);

    // The guest taps the button again. The cleanup has nothing left to do,
    // runs without complaint, and this time the user goes.
    const second = await handleDeleteAccount(request(), fake.deps);
    expect(second).toEqual({ status: 200, body: { ok: true } });
    expect(fake.rpc).toHaveBeenCalledTimes(2);
    expect(fake.rpc).toHaveBeenLastCalledWith(PURGE_FUNCTION, { [PURGE_ARGUMENT]: USER_ID });
    expect(fake.steps).toEqual(['cleanup', 'cleanup', 'deleteUser']);
    expect(fake.state).toEqual({ photosOwned: 0, reports: 0, userExists: false });
  });

  it('answers 500 in JSON when the service role client cannot be built', async () => {
    const fake = fakeProject();
    fake.createAdmin.mockImplementationOnce(() => {
      throw new Error('supabaseUrl is required.');
    });
    const result = await handleDeleteAccount(request(), fake.deps);

    expect(result).toEqual(GENERIC_FAILURE);
    expect(fake.logged()).toEqual([expect.objectContaining({ level: 'error', step: 'create_client', message: 'supabaseUrl is required.' })]);
  });
});

describe('delete-account function: what reaches the logs and the caller', () => {
  let consoleSpies: jest.SpyInstance[];
  beforeEach(() => {
    consoleSpies = (['log', 'info', 'warn', 'error'] as const).map((method) => jest.spyOn(console, method).mockImplementation(() => {}));
  });
  afterEach(() => {
    consoleSpies.forEach((spy) => spy.mockRestore());
  });

  it('logs how much a successful delete cleaned up, as one info line', async () => {
    const fake = fakeProject({ photosOwned: 1, reports: 2 });
    await handleDeleteAccount(request(), fake.deps);
    expect(fake.logged()).toEqual([{ level: 'info', fn: 'delete-account', step: 'done', photos_released: 1, reports_deleted: 2 }]);
  });

  it('logs an unknown token as an error with the status, so an outage can be told from a bad token', async () => {
    const fake = fakeProject();
    fake.getUser.mockResolvedValueOnce({ data: { user: null }, error: { name: 'AuthRetryableFetchError', status: 503, message: 'Service Unavailable' } });
    await handleDeleteAccount(request(), fake.deps);
    expect(fake.logged()).toEqual([expect.objectContaining({ level: 'error', step: 'get_user', name: 'AuthRetryableFetchError', status: 503 })]);
  });

  it('never puts the token, the email address or the user id in a log line or a response', async () => {
    // Worst case: every upstream error message repeats all three back.
    const leaky = `token ${TOKEN} for ${EMAIL}: Key (id)=(${USER_ID}) is still referenced from table "objects".`;
    const outcomes: unknown[] = [];
    const lines: string[] = [];
    const run = async (arrange: (fake: ReturnType<typeof fakeProject>) => void) => {
      const fake = fakeProject({ photosOwned: 1, reports: 1 });
      arrange(fake);
      outcomes.push(await handleDeleteAccount(request(), fake.deps));
      lines.push(...fake.lines.map((entry) => entry.line));
    };

    await run(() => {});
    await run((fake) => fake.getUser.mockResolvedValueOnce({ data: { user: null }, error: { name: 'AuthApiError', status: 403, message: leaky } }));
    await run((fake) => fake.getUser.mockRejectedValueOnce(new Error(leaky)));
    await run((fake) => fake.rpc.mockResolvedValueOnce({ data: null, error: { code: '42501', message: leaky, details: leaky, hint: leaky } }));
    await run((fake) => fake.rpc.mockRejectedValueOnce(new Error(leaky)));
    await run((fake) => fake.deleteUser.mockResolvedValueOnce({ data: { user: null }, error: { name: 'AuthRetryableFetchError', status: 500, message: leaky } }));
    await run((fake) => fake.deleteUser.mockRejectedValueOnce(new Error(leaky)));

    // One line for the success and one for each of the six failures.
    expect(lines).toHaveLength(7);
    const everything = JSON.stringify({ outcomes, lines });
    expect(everything).not.toContain(TOKEN);
    expect(everything).not.toContain(EMAIL);
    expect(everything).not.toContain(USER_ID);
    // The handler logs only through the logger it is given.
    consoleSpies.forEach((spy) => expect(spy).not.toHaveBeenCalled());
  });

  it('tells the caller nothing about the cause of a failure', async () => {
    const fake = fakeProject({ photosOwned: 1 });
    fake.rpc.mockResolvedValueOnce({ data: null, error: { code: '42501', message: 'permission denied for table objects' } });
    const result = await handleDeleteAccount(request(), fake.deps);
    expect(result).toEqual(GENERIC_FAILURE);
  });
});
