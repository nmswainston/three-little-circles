import { useFoundStore } from '../src/store/useFoundStore';
import { useAchievementsStore } from '../src/store/useAchievementsStore';
import { useSettingsStore } from '../src/store/useSettingsStore';
import { useConfirmationsStore } from '../src/store/useConfirmationsStore';
import { applySyncData, readSyncData } from '../src/store/sync';
import { SyncData, foundFromTrails, isFoundTrail } from '../src/lib/sync';
import { getAllEntries } from '../src/data/query';

const entries = getAllEntries();
const [first, second, third] = entries.map((e) => e.id);

beforeAll(async () => {
  await Promise.all([useFoundStore, useAchievementsStore, useSettingsStore, useConfirmationsStore].map((s) => s.persist.rehydrate()));
});

beforeEach(() => {
  useFoundStore.setState({ found: {}, trails: {} });
  useAchievementsStore.setState({ unlocked: [], earnedAt: {}, seen: [], pending: [] });
  useConfirmationsStore.setState({ reported: {} });
});

const remote = (over: Partial<SyncData> = {}): SyncData => ({
  trails: {},
  achievements: { unlocked: [], earnedAt: {}, seen: [] },
  reports: {},
  ...over,
});

describe('readSyncData', () => {
  it('treats a find that predates sync as found once and never unmarked', () => {
    useFoundStore.setState({ found: { [first]: 700 }, trails: {} });
    const data = readSyncData(9000);
    expect(data.trails[first]).toEqual({ at: 700, marked: 700, unmarked: 0 });
  });

  it('notices a find removed without a toggle, such as a Replace import', () => {
    useFoundStore.setState({ found: {}, trails: { [first]: { at: 10, marked: 10, unmarked: 0 } } });
    const data = readSyncData(9000);
    expect(isFoundTrail(data.trails[first])).toBe(false);
    expect(data.trails[first].unmarked).toBe(9000);
  });

  it('leaves settings out', () => {
    expect(Object.keys(readSyncData()).sort()).toEqual(['achievements', 'reports', 'trails']);
  });
});

describe('applySyncData', () => {
  it('brings in finds, badges and reports from another device', () => {
    applySyncData(
      remote({
        trails: { [first]: { at: 50, marked: 50, unmarked: 0 } },
        achievements: { unlocked: ['FIRST_FIND'], earnedAt: { FIRST_FIND: 60 }, seen: [] },
        reports: { [first]: { status: 'seen', at: 70 } },
      })
    );
    expect(useFoundStore.getState().found).toEqual({ [first]: 50 });
    expect(useAchievementsStore.getState().unlocked).toContain('FIRST_FIND');
    expect(useConfirmationsStore.getState().reported[first]).toEqual({ status: 'seen', at: 70 });
  });

  it('removes a find another device unmarked later', () => {
    useFoundStore.setState({ found: { [first]: 50 }, trails: { [first]: { at: 50, marked: 50, unmarked: 0 } } });
    applySyncData(remote({ trails: { [first]: { at: 50, marked: 50, unmarked: 400 } } }));
    expect(useFoundStore.getState().found).toEqual({});
    expect(useFoundStore.getState().trails[first].unmarked).toBe(400);
  });

  it('keeps a find marked here after the other device unmarked it', () => {
    useFoundStore.setState({ found: { [first]: 50 }, trails: { [first]: { at: 50, marked: 900, unmarked: 400 } } });
    applySyncData(remote({ trails: { [first]: { at: 50, marked: 50, unmarked: 400 } } }));
    expect(useFoundStore.getState().found).toEqual({ [first]: 50 });
  });

  it('keeps a find marked while the sync was in flight', () => {
    // The merged result was computed before this find existed.
    const merged = remote({ trails: { [first]: { at: 50, marked: 50, unmarked: 0 } } });
    useFoundStore.getState().toggleFound(second);
    applySyncData(merged);
    expect(Object.keys(useFoundStore.getState().found).sort()).toEqual([first, second].sort());
  });

  it('never revokes a badge', () => {
    useAchievementsStore.setState({ unlocked: ['FIRST_FIND'], earnedAt: { FIRST_FIND: 5 }, seen: ['FIRST_FIND'] });
    applySyncData(remote());
    expect(useAchievementsStore.getState().unlocked).toEqual(['FIRST_FIND']);
  });

  it('leaves settings and the device id alone', () => {
    useSettingsStore.setState({ hintMode: true });
    applySyncData(remote({ trails: { [third]: { at: 5, marked: 5, unmarked: 0 } } }));
    expect(useSettingsStore.getState().hintMode).toBe(true);
  });

  it('is safe to apply twice', () => {
    const data = remote({ trails: { [first]: { at: 50, marked: 50, unmarked: 0 } } });
    applySyncData(data);
    const once = foundFromTrails(useFoundStore.getState().trails);
    applySyncData(data);
    expect(foundFromTrails(useFoundStore.getState().trails)).toEqual(once);
  });
});

describe('before the stores have loaded', () => {
  it('refuses to read, rather than sync an empty device', () => {
    const spy = jest.spyOn(useFoundStore.persist, 'hasHydrated').mockReturnValue(false);
    expect(() => readSyncData()).toThrow(/still loading/i);
    spy.mockRestore();
  });
});
