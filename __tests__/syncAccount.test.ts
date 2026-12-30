import { cleanCode, confirmCode, deleteAccount, looksLikeEmail, sendCode, signOut } from '../src/lib/syncAccount';
import { useSyncStatusStore } from '../src/store/useSyncStatusStore';

const mockAuth = {
  getSession: jest.fn(),
  updateUser: jest.fn(),
  signInWithOtp: jest.fn(),
  verifyOtp: jest.fn(),
  refreshSession: jest.fn(),
  signOut: jest.fn(),
};
const mockInvoke = jest.fn();

jest.mock('../src/lib/supabase', () => ({
  isSupabaseConfigured: true,
  ensureAnonymousSession: jest.fn(() => Promise.resolve({ ok: true })),
  supabase: {
    auth: {
      getSession: (...a: unknown[]) => mockAuth.getSession(...a),
      updateUser: (...a: unknown[]) => mockAuth.updateUser(...a),
      signInWithOtp: (...a: unknown[]) => mockAuth.signInWithOtp(...a),
      verifyOtp: (...a: unknown[]) => mockAuth.verifyOtp(...a),
      refreshSession: (...a: unknown[]) => mockAuth.refreshSession(...a),
      signOut: (...a: unknown[]) => mockAuth.signOut(...a),
    },
    functions: { invoke: (...a: unknown[]) => mockInvoke(...a) },
  },
}));

const signedIn = { data: { session: { user: { id: 'u1', email: 'a@b.co', is_anonymous: false } } } };

beforeEach(() => {
  Object.values(mockAuth).forEach((m) => m.mockReset());
  mockInvoke.mockReset();
  mockAuth.signOut.mockResolvedValue({ error: null });
});

describe('input helpers', () => {
  it('accepts plain emails and rejects the rest', () => {
    expect(looksLikeEmail(' a@b.co ')).toBe(true);
    expect(looksLikeEmail('nope')).toBe(false);
    expect(looksLikeEmail('a@b')).toBe(false);
  });
  it('keeps only the first six digits of a pasted code', () => {
    expect(cleanCode('123 456')).toBe('123456');
    expect(cleanCode('12-34-56-78')).toBe('123456');
    expect(cleanCode('abc')).toBe('');
  });
});

describe('sendCode', () => {
  it('links a new email to this device and asks for the link-type code', async () => {
    mockAuth.updateUser.mockResolvedValue({ error: null });
    const result = await sendCode(' a@b.co ');
    expect(result).toEqual({ ok: true, mode: 'link' });
    expect(mockAuth.updateUser).toHaveBeenCalledWith({ email: 'a@b.co' });
    expect(mockAuth.signInWithOtp).not.toHaveBeenCalled();
  });

  it('signs in to the existing account when the email is taken', async () => {
    mockAuth.updateUser.mockResolvedValue({ error: { code: 'email_exists', message: 'exists', status: 422 } });
    mockAuth.signInWithOtp.mockResolvedValue({ error: null });
    const result = await sendCode('a@b.co');
    expect(result).toEqual({ ok: true, mode: 'signin' });
    expect(mockAuth.signInWithOtp).toHaveBeenCalledWith({ email: 'a@b.co', options: { shouldCreateUser: false } });
  });

  it('says to wait when the email limit is hit', async () => {
    mockAuth.updateUser.mockResolvedValue({ error: { code: 'over_email_send_rate_limit', status: 429, message: 'rate' } });
    const result = await sendCode('a@b.co');
    expect(result.ok).toBe(false);
    expect(!result.ok && result.message).toMatch(/Too many tries/);
  });

  it('refuses a bad address without calling the server', async () => {
    const result = await sendCode('nope');
    expect(result.ok).toBe(false);
    expect(mockAuth.updateUser).not.toHaveBeenCalled();
  });

  it('reports a dropped connection in plain words', async () => {
    mockAuth.updateUser.mockRejectedValue(new Error('network'));
    const result = await sendCode('a@b.co');
    expect(!result.ok && result.message).toMatch(/Check your connection/);
  });
});

describe('confirmCode', () => {
  it('verifies a link code as email_change and refreshes the session', async () => {
    mockAuth.verifyOtp.mockResolvedValue({ error: null });
    mockAuth.refreshSession.mockResolvedValue({ error: null });
    mockAuth.getSession.mockResolvedValue(signedIn);
    const result = await confirmCode('a@b.co', '123 456', 'link');
    expect(mockAuth.verifyOtp).toHaveBeenCalledWith({ email: 'a@b.co', token: '123456', type: 'email_change' });
    expect(mockAuth.refreshSession).toHaveBeenCalled();
    expect(result).toEqual({ ok: true, account: { email: 'a@b.co', userId: 'u1' } });
  });

  it('verifies a sign-in code as email', async () => {
    mockAuth.verifyOtp.mockResolvedValue({ error: null });
    mockAuth.getSession.mockResolvedValue(signedIn);
    await confirmCode('a@b.co', '123456', 'signin');
    expect(mockAuth.verifyOtp).toHaveBeenCalledWith({ email: 'a@b.co', token: '123456', type: 'email' });
    expect(mockAuth.refreshSession).not.toHaveBeenCalled();
  });

  it('asks for all six digits before calling the server', async () => {
    const result = await confirmCode('a@b.co', '123', 'link');
    expect(result.ok).toBe(false);
    expect(mockAuth.verifyOtp).not.toHaveBeenCalled();
  });

  it('explains a wrong or expired code', async () => {
    mockAuth.verifyOtp.mockResolvedValue({ error: { code: 'otp_expired', message: 'Token has expired or is invalid' } });
    const result = await confirmCode('a@b.co', '123456', 'link');
    expect(!result.ok && result.message).toMatch(/didn't work/);
  });
});

describe('signOut and deleteAccount', () => {
  it('signs out this phone only, so other phones on the account stay signed in', async () => {
    const result = await signOut();
    expect(mockAuth.signOut.mock.calls).toEqual([[{ scope: 'local' }]]);
    expect(result).toEqual({ ok: true });
  });

  it('signing out clears the last synced time', async () => {
    useSyncStatusStore.setState({ lastSyncedAt: 5 });
    await signOut();
    expect(mockAuth.signOut).toHaveBeenCalled();
    expect(useSyncStatusStore.getState().lastSyncedAt).toBeUndefined();
  });

  it('tries once more, still for this phone only, when the sign-out comes back with an error', async () => {
    useSyncStatusStore.setState({ lastSyncedAt: 5 });
    mockAuth.signOut
      .mockResolvedValueOnce({ error: { message: 'offline' } })
      .mockResolvedValueOnce({ error: null });
    const result = await signOut();
    expect(mockAuth.signOut.mock.calls).toEqual([[{ scope: 'local' }], [{ scope: 'local' }]]);
    expect(result).toEqual({ ok: true });
    expect(useSyncStatusStore.getState().lastSyncedAt).toBeUndefined();
  });

  it('tries once more, still for this phone only, when the sign-out throws', async () => {
    useSyncStatusStore.setState({ lastSyncedAt: 5 });
    mockAuth.signOut.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce({ error: null });
    const result = await signOut();
    expect(mockAuth.signOut.mock.calls).toEqual([[{ scope: 'local' }], [{ scope: 'local' }]]);
    expect(result).toEqual({ ok: true });
    expect(useSyncStatusStore.getState().lastSyncedAt).toBeUndefined();
  });

  it('reports a failure, and stays signed in, when the second try fails too', async () => {
    useSyncStatusStore.setState({ lastSyncedAt: 5 });
    mockAuth.signOut.mockResolvedValue({ error: { message: 'nope' } });
    const result = await signOut();
    expect(mockAuth.signOut.mock.calls).toEqual([[{ scope: 'local' }], [{ scope: 'local' }]]);
    expect(result).toEqual({ ok: false, message: "Couldn't sign out. Try again." });
    expect(useSyncStatusStore.getState().lastSyncedAt).toBe(5);
  });

  it('reports a failure, and stays signed in, when both tries throw', async () => {
    useSyncStatusStore.setState({ lastSyncedAt: 5 });
    mockAuth.signOut.mockRejectedValue(new Error('network'));
    const result = await signOut();
    expect(mockAuth.signOut).toHaveBeenCalledTimes(2);
    expect(result).toEqual({ ok: false, message: "Couldn't sign out. Try again." });
    expect(useSyncStatusStore.getState().lastSyncedAt).toBe(5);
  });

  it('deletes through the edge function, then signs out locally', async () => {
    mockInvoke.mockResolvedValue({ data: {}, error: null });
    const result = await deleteAccount();
    expect(mockInvoke).toHaveBeenCalledWith('delete-account', { method: 'POST' });
    expect(mockAuth.signOut).toHaveBeenCalledWith({ scope: 'local' });
    expect(result).toEqual({ ok: true });
  });

  it('stays signed in when the delete fails', async () => {
    mockInvoke.mockResolvedValue({ data: null, error: new Error('boom') });
    const result = await deleteAccount();
    expect(result.ok).toBe(false);
    expect(mockAuth.signOut).not.toHaveBeenCalled();
  });
});
