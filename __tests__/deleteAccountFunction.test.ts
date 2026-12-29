import { handleDeleteAccount } from '../supabase/functions/delete-account/handler';

// The Edge Function itself runs on Deno and cannot be loaded here, so these
// tests drive the handler it wraps with a stand-in for the service role
// client. No Supabase project is involved.

const USER_ID = '6f1c2a9e-1111-4222-8333-444444444444';
const OTHER_ID = '0a0a0a0a-5555-4666-8777-888888888888';
const EMAIL = 'guest@example.com';
const TOKEN = 'header.payload.signature';

type FakeUser = { id: string; email?: string; is_anonymous?: boolean };

function fakeAdmin() {
  const steps: string[] = [];
  const getUser = jest.fn(async (_token: string) => ({
    data: { user: { id: USER_ID, email: EMAIL, is_anonymous: false } as FakeUser | null },
    error: null as unknown,
  }));
  const eq = jest.fn(async (_column: string, _value: string) => {
    steps.push('reports');
    return { error: null as unknown };
  });
  const from = jest.fn((_table: string) => ({ delete: () => ({ eq }) }));
  const deleteUser = jest.fn(async (_id: string) => {
    steps.push('deleteUser');
    return { data: { user: {} }, error: null as unknown };
  });
  const admin = { auth: { getUser, admin: { deleteUser } }, from };
  const createAdmin = jest.fn(() => admin);
  return { createAdmin, getUser, from, eq, deleteUser, steps };
}

/** A request as the app sends it, plus a body that records being read. */
function request(over: { method?: string; authorization?: string | null } = {}) {
  const authorization = over.authorization === undefined ? `Bearer ${TOKEN}` : over.authorization;
  const readBody = jest.fn(async () => ({ user_id: OTHER_ID, id: OTHER_ID }));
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
    const fake = fakeAdmin();
    for (const method of ['GET', 'OPTIONS', 'DELETE']) {
      const result = await handleDeleteAccount(request({ method }), fake);
      expect(result).toEqual({ status: 405, body: { error: 'Use POST.' } });
    }
    expect(fake.createAdmin).not.toHaveBeenCalled();
  });

  it('answers 401 when no token is sent, before the service role client is built', async () => {
    const fake = fakeAdmin();
    for (const authorization of [null, '', 'Bearer ']) {
      const result = await handleDeleteAccount(request({ authorization }), fake);
      expect(result).toEqual({ status: 401, body: { error: 'Sign in first.' } });
    }
    expect(fake.createAdmin).not.toHaveBeenCalled();
    expect(fake.deleteUser).not.toHaveBeenCalled();
  });

  it('answers 401 when Supabase does not recognise the token', async () => {
    const fake = fakeAdmin();
    fake.getUser.mockResolvedValueOnce({ data: { user: null }, error: { name: 'AuthApiError', status: 403, message: 'invalid JWT' } });
    const result = await handleDeleteAccount(request(), fake);
    expect(result).toEqual({ status: 401, body: { error: 'Sign in first.' } });
    expect(fake.getUser).toHaveBeenCalledWith(TOKEN);
    expect(fake.steps).toEqual([]);
  });

  it('refuses an anonymous user, who has no account to delete', async () => {
    const fake = fakeAdmin();
    fake.getUser.mockResolvedValueOnce({ data: { user: { id: USER_ID, is_anonymous: true } }, error: null });
    const result = await handleDeleteAccount(request(), fake);
    expect(result).toEqual({ status: 400, body: { error: 'Only a signed-in account can be deleted.' } });
    expect(fake.steps).toEqual([]);
  });

  it('deletes the user the token belongs to and never reads an id from the body', async () => {
    const fake = fakeAdmin();
    const req = request();
    const result = await handleDeleteAccount(req, fake);
    expect(result).toEqual({ status: 200, body: { ok: true } });
    expect(req.readBody).not.toHaveBeenCalled();
    expect(fake.deleteUser).toHaveBeenCalledTimes(1);
    expect(fake.deleteUser).toHaveBeenCalledWith(USER_ID);
    expect(JSON.stringify(fake.deleteUser.mock.calls)).not.toContain(OTHER_ID);
  });
});
