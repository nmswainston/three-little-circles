import { syncNow } from '../src/lib/syncAccount';

const mockRunSync = jest.fn();

jest.mock('../src/lib/supabase', () => ({
  isSupabaseConfigured: true,
  ensureAnonymousSession: jest.fn(),
  supabase: {
    auth: { getSession: () => Promise.resolve({ data: { session: { user: { id: 'u1', email: 'a@b.co', is_anonymous: false } } } }) },
  },
}));
jest.mock('../src/lib/syncTransport', () => ({ createSupabaseTransport: jest.fn(() => ({})) }));
jest.mock('../src/lib/syncRun', () => ({ runSync: (...a: unknown[]) => mockRunSync(...a) }));
jest.mock('../src/store/sync', () => ({ readSyncData: jest.fn(), applySyncData: jest.fn() }));

beforeEach(() => mockRunSync.mockReset());

describe('syncNow', () => {
  it('runs one pass for calls made while idle', async () => {
    mockRunSync.mockResolvedValue({ ok: true });
    await syncNow();
    expect(mockRunSync).toHaveBeenCalledTimes(1);
  });

  it('runs a follow-up pass when asked again during a pass, so late changes are not dropped', async () => {
    let release: () => void = () => {};
    mockRunSync
      .mockImplementationOnce(() => new Promise((resolve) => { release = () => resolve({ ok: true }); }))
      .mockResolvedValue({ ok: true });
    const first = syncNow();
    await Promise.resolve();
    await new Promise((r) => setTimeout(r, 0));
    const second = syncNow();
    expect(second).toBe(first);
    release();
    await first;
    expect(mockRunSync).toHaveBeenCalledTimes(2);
  });

  it('does not chase a failing pass with another', async () => {
    mockRunSync.mockResolvedValue({ ok: false, reason: 'network', message: 'x' });
    const first = syncNow();
    syncNow();
    await first;
    expect(mockRunSync).toHaveBeenCalledTimes(1);
  });
});
