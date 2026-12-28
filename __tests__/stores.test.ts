import { useFoundStore } from '../src/store/useFoundStore';
import { useAchievementsStore } from '../src/store/useAchievementsStore';
import { useSettingsStore } from '../src/store/useSettingsStore';
import {
  computeUnlocked,
  countUnreachableAchievements,
  getAchievement,
  getAchievements,
  parkAchievementId,
} from '../src/data/achievements';
import { getDestination } from '../src/data/destinations';
import { getAllEntries } from '../src/data/query';
import { RESORTS_BUCKET_ID } from '../src/data/constants';

const entries = getAllEntries();

// A find that is alone in its land completes the land and its attraction in
// the same moment, so as a first find it earns three badges or more at once.
// Picked by that rather than by file order, so more content can't change it.
const landKey = (e: (typeof entries)[number]) => `${e.parkId}/${e.landId}`;
const landSize = new Map<string, number>();
for (const e of entries) landSize.set(landKey(e), (landSize.get(landKey(e)) ?? 0) + 1);
const loneFind = entries.find((e) => landSize.get(landKey(e)) === 1)!;

beforeAll(async () => {
  // Achievements only recompute once both stores have loaded from storage.
  await useFoundStore.persist.rehydrate();
  await useAchievementsStore.persist.rehydrate();
});

beforeEach(() => {
  useFoundStore.setState({ found: {}, trails: {} });
  useAchievementsStore.setState({ unlocked: [], earnedAt: {}, seen: [], pending: [], showing: [] });
});

describe('useFoundStore', () => {
  it('toggles found on and off with a timestamp', () => {
    const id = entries[0].id;
    expect(useFoundStore.getState().isFound(id)).toBe(false);

    useFoundStore.getState().toggleFound(id);
    expect(useFoundStore.getState().isFound(id)).toBe(true);
    expect(typeof useFoundStore.getState().getFoundAt(id)).toBe('number');

    useFoundStore.getState().toggleFound(id);
    expect(useFoundStore.getState().isFound(id)).toBe(false);
  });

  it('remembers when a find was marked and unmarked, so sync can carry the unmark', () => {
    const id = entries[0].id;
    const nowSpy = jest.spyOn(Date, 'now');
    nowSpy.mockReturnValue(1000);
    useFoundStore.getState().toggleFound(id);
    expect(useFoundStore.getState().trails[id]).toEqual({ at: 1000, marked: 1000, unmarked: 0 });

    nowSpy.mockReturnValue(2000);
    useFoundStore.getState().toggleFound(id);
    expect(useFoundStore.getState().trails[id]).toEqual({ at: 1000, marked: 1000, unmarked: 2000 });
    expect(useFoundStore.getState().isFound(id)).toBe(false);

    // Marked again later: it is found again, and keeps its first date.
    nowSpy.mockReturnValue(3000);
    useFoundStore.getState().toggleFound(id);
    expect(useFoundStore.getState().trails[id]).toEqual({ at: 1000, marked: 3000, unmarked: 2000 });
    expect(useFoundStore.getState().getFoundAt(id)).toBe(1000);
    nowSpy.mockRestore();
  });

  it('keeps an unmark ahead of its mark even if the clock steps back', () => {
    const id = entries[0].id;
    const nowSpy = jest.spyOn(Date, 'now');
    nowSpy.mockReturnValue(5000);
    useFoundStore.getState().toggleFound(id);
    nowSpy.mockReturnValue(4000);
    useFoundStore.getState().toggleFound(id);
    expect(useFoundStore.getState().trails[id].unmarked).toBeGreaterThan(useFoundStore.getState().trails[id].marked);
    nowSpy.mockRestore();
  });

  it('unmarks a find that predates sync, which has no trail yet', () => {
    const id = entries[0].id;
    useFoundStore.setState({ found: { [id]: 500 }, trails: {} });
    useFoundStore.getState().toggleFound(id);
    const trail = useFoundStore.getState().trails[id];
    expect(trail.at).toBe(500);
    expect(trail.marked).toBe(500);
    expect(trail.unmarked).toBeGreaterThan(500);
  });

  it('clearAll records an unmark for every find it removes', () => {
    useFoundStore.getState().toggleFound(entries[0].id);
    useFoundStore.getState().toggleFound(entries[1].id);
    useFoundStore.getState().clearAll();
    const { trails } = useFoundStore.getState();
    expect(trails[entries[0].id].unmarked).toBeGreaterThan(trails[entries[0].id].marked);
    expect(trails[entries[1].id].unmarked).toBeGreaterThan(trails[entries[1].id].marked);
  });

  it('clearAll empties the map', () => {
    useFoundStore.getState().toggleFound(entries[0].id);
    useFoundStore.getState().toggleFound(entries[1].id);
    useFoundStore.getState().clearAll();
    expect(useFoundStore.getState().found).toEqual({});
  });
});

describe('achievement catalog', () => {
  it('has one badge per destination with content, after the milestones', () => {
    const all = getAchievements();
    const parkIds = new Set(entries.map((e) => e.parkId));
    const parkBadges = all.filter((a) => a.kind === 'park');
    expect(parkBadges.map((a) => a.parkId).sort()).toEqual([...parkIds].sort());
    expect(all[0].id).toBe('FIRST_FIND');
    expect(new Set(all.map((a) => a.id)).size).toBe(all.length);
  });
});

describe('computeUnlocked', () => {
  it('unlocks nothing with no finds', () => {
    expect(computeUnlocked({})).toEqual([]);
  });

  it('unlocks FIRST_FIND after one real entry', () => {
    expect(computeUnlocked({ [entries[0].id]: 1 })).toContain('FIRST_FIND');
  });

  it('ignores ids that are not real entries', () => {
    expect(computeUnlocked({ 'not-an-entry': 1 })).toEqual([]);
  });

  it('unlocks ATTRACTION_COMPLETE when every entry at one attraction is found', () => {
    const first = entries[0];
    const sameAttraction = entries.filter(
      (e) =>
        e.parkId === first.parkId &&
        e.landId === first.landId &&
        e.attractionId === first.attractionId
    );
    const found = Object.fromEntries(sameAttraction.map((e) => [e.id, 1]));
    expect(computeUnlocked(found)).toContain('ATTRACTION_COMPLETE');
  });

  it('unlocks a park badge only when that whole park is found', () => {
    const resortEntries = entries.filter((e) => e.parkId === RESORTS_BUCKET_ID);
    const allButOne = Object.fromEntries(resortEntries.slice(1).map((e) => [e.id, 1]));
    expect(computeUnlocked(allButOne)).not.toContain(parkAchievementId(RESORTS_BUCKET_ID));

    const all = Object.fromEntries(resortEntries.map((e) => [e.id, 1]));
    expect(computeUnlocked(all)).toContain(parkAchievementId(RESORTS_BUCKET_ID));
  });

  it('unlocks every milestone and park badge when everything is found', () => {
    const found = Object.fromEntries(entries.map((e) => [e.id, 1]));
    const unlocked = computeUnlocked(found);
    expect(unlocked).toEqual(
      expect.arrayContaining(['FIRST_FIND', 'TEN_FINDS', 'LAND_COMPLETE', 'ATTRACTION_COMPLETE'])
    );
    for (const parkId of new Set(entries.map((e) => e.parkId))) {
      expect(unlocked).toContain(parkAchievementId(parkId));
    }
    // Count tiers depend on how much content exists, so derive them from the catalog.
    expect(unlocked.includes('TWENTY_FIVE_FINDS')).toBe(entries.length >= 25);
    expect(unlocked.includes('FIFTY_FINDS')).toBe(entries.length >= 50);
  });
});

describe('achievements react to found changes', () => {
  it('unlocks with a timestamp, puts up a toast, and stays unlocked after un-toggling', () => {
    const id = loneFind.id;
    useFoundStore.getState().toggleFound(id);

    const state = useAchievementsStore.getState();
    expect(state.isUnlocked('FIRST_FIND')).toBe(true);
    expect(typeof state.earnedAt.FIRST_FIND).toBe('number');
    // The first find, its land and its attraction all land together. They
    // share the one toast, FIRST_FIND first, with nothing waiting behind it.
    expect(state.showing.length).toBeGreaterThanOrEqual(3);
    expect(state.showing[0]).toBe('FIRST_FIND');
    expect(state.showing).toEqual(state.unlocked);
    expect(state.pending).toEqual([]);

    useFoundStore.getState().toggleFound(id);
    expect(useAchievementsStore.getState().isUnlocked('FIRST_FIND')).toBe(true);
  });

  it('dismissPending takes down the whole toast and leaves the new marker for markSeen', () => {
    useFoundStore.getState().toggleFound(loneFind.id);
    expect(useAchievementsStore.getState().showing.length).toBeGreaterThan(1);
    useAchievementsStore.getState().dismissPending();
    expect(useAchievementsStore.getState().showing).toEqual([]);
    expect(useAchievementsStore.getState().pending).toEqual([]);

    // A badge stays new until it is looked at, however its toast went away.
    expect(useAchievementsStore.getState().seen).toEqual([]);
    useAchievementsStore.getState().markSeen();
    expect(useAchievementsStore.getState().seen.sort()).toEqual([...useAchievementsStore.getState().unlocked].sort());
  });

  it('keeps badges earned while a toast is up for the next toast, together', () => {
    const found = { [loneFind.id]: 1 };
    const [front, ...rest] = computeUnlocked(found);
    expect(rest.length).toBeGreaterThanOrEqual(2);

    // Only the front badge is news at first, so it goes up on its own.
    useAchievementsStore.setState({ unlocked: rest });
    useFoundStore.setState({ found });
    expect(useAchievementsStore.getState().showing).toEqual([front]);

    // The rest land in two lots while that toast is still up. They wait, and
    // the toast that is up does not change under the guest.
    useAchievementsStore.setState({ unlocked: [front, ...rest.slice(1)] });
    useAchievementsStore.getState().checkAchievements();
    useAchievementsStore.setState({ unlocked: [front, rest[0]] });
    useAchievementsStore.getState().checkAchievements();
    expect(useAchievementsStore.getState().showing).toEqual([front]);
    expect(useAchievementsStore.getState().pending).toEqual(rest);

    // When it goes, everything that was waiting shares the next toast.
    useAchievementsStore.getState().dismissPending();
    expect(useAchievementsStore.getState().showing).toEqual(rest);
    expect(useAchievementsStore.getState().pending).toEqual([]);

    useAchievementsStore.getState().dismissPending();
    expect(useAchievementsStore.getState().showing).toEqual([]);
  });

  it('gives a badge earned after the toast has gone a toast of its own', () => {
    const found = { [loneFind.id]: 1 };
    const [front, ...rest] = computeUnlocked(found);
    useAchievementsStore.setState({ unlocked: rest });
    useFoundStore.setState({ found });
    useAchievementsStore.getState().dismissPending();
    expect(useAchievementsStore.getState().showing).toEqual([]);

    useAchievementsStore.setState({ unlocked: [front, ...rest.slice(1)] });
    useAchievementsStore.getState().checkAchievements();
    expect(useAchievementsStore.getState().showing).toEqual([rest[0]]);
    expect(useAchievementsStore.getState().pending).toEqual([]);
  });

  it('a silent check records the unlock without putting up a toast', () => {
    useFoundStore.setState({ found: { [entries[0].id]: 1 } });
    useAchievementsStore.setState({ unlocked: [], earnedAt: {}, seen: [], pending: [], showing: [] });
    useAchievementsStore.getState().checkAchievements({ silent: true });
    expect(useAchievementsStore.getState().isUnlocked('FIRST_FIND')).toBe(true);
    expect(useAchievementsStore.getState().showing).toEqual([]);
    expect(useAchievementsStore.getState().pending).toEqual([]);
  });
});

describe('useSettingsStore', () => {
  it('starts with Hide found off and remembers the toggle', () => {
    expect(useSettingsStore.getState().hideFound).toBe(false);
    useSettingsStore.getState().setHideFound(true);
    expect(useSettingsStore.getState().hideFound).toBe(true);
    useSettingsStore.getState().setHideFound(false);
    expect(useSettingsStore.getState().hideFound).toBe(false);
  });
});

describe('useSettingsStore hints', () => {
  it('starts with hints one at a time on, and can be turned off', () => {
    expect(useSettingsStore.getState().hintMode).toBe(true);
    useSettingsStore.getState().setHintMode(false);
    expect(useSettingsStore.getState().hintMode).toBe(false);
    useSettingsStore.getState().setHintMode(true);
    expect(useSettingsStore.getState().hintMode).toBe(true);
  });
});

describe('badge catalog reachability', () => {
  it('hides fixed badges the shipped content cannot satisfy, but can still resolve them by id', () => {
    const shown = getAchievements().map((a) => a.id);
    const all = getAchievements({ includeUnreachable: true }).map((a) => a.id);
    expect(all.length).toBe(shown.length + countUnreachableAchievements());
    for (const id of shown) expect(all).toContain(id);

    if (entries.length < 25) {
      expect(shown).not.toContain('TWENTY_FIVE_FINDS');
      expect(getAchievement('TWENTY_FIVE_FINDS')?.title).toBe('Adventurer');
    }
    if (entries.length >= 10) expect(shown).toContain('TEN_FINDS');
  });
});

describe('skill badges', () => {
  const hard = entries.filter((e) => e.difficulty === 'Hard');
  const queue = entries.filter((e) => e.locationType === 'Queue');
  const facts = entries.filter((e) => e.entryType === 'FACT');
  const asFound = (list: typeof entries, at = 1) => Object.fromEntries(list.map((e) => [e.id, at]));

  it('EAGLE_EYE needs five Hard finds', () => {
    if (hard.length < 5) return;
    expect(computeUnlocked(asFound(hard.slice(0, 4)))).not.toContain('EAGLE_EYE');
    expect(computeUnlocked(asFound(hard.slice(0, 5)))).toContain('EAGLE_EYE');
  });

  it('QUEUE_MASTER needs three finds in queues', () => {
    if (queue.length < 3) return;
    expect(computeUnlocked(asFound(queue.slice(0, 2)))).not.toContain('QUEUE_MASTER');
    expect(computeUnlocked(asFound(queue.slice(0, 3)))).toContain('QUEUE_MASTER');
  });

  it('EASTER_EGG needs one Hidden Surprise', () => {
    if (facts.length === 0) return;
    const finds = entries.filter((e) => e.entryType === 'FIND');
    expect(computeUnlocked(asFound(finds))).not.toContain('EASTER_EGG');
    expect(computeUnlocked(asFound(facts.slice(0, 1)))).toContain('EASTER_EGG');
  });

  it('HOT_STREAK needs three finds on the same calendar day', () => {
    const noon = Date.parse('2026-09-20T12:00:00Z');
    const minute = 60 * 1000;
    const day = 24 * 60 * 60 * 1000;
    const three = entries.slice(0, 3);
    const sameDay = { [three[0].id]: noon, [three[1].id]: noon + 5 * minute, [three[2].id]: noon + 10 * minute };
    const spread = { [three[0].id]: noon, [three[1].id]: noon + 2 * day, [three[2].id]: noon + 4 * day };
    expect(computeUnlocked(sameDay)).toContain('HOT_STREAK');
    expect(computeUnlocked(spread)).not.toContain('HOT_STREAK');
  });

  it('COAST_TO_COAST waits for content in a second region', () => {
    const regions = new Set(entries.map((e) => getDestination(e.parkId)?.region ?? 'Florida'));
    const everything = computeUnlocked(asFound(entries));
    if (regions.size < 2) {
      expect(getAchievements().map((a) => a.id)).not.toContain('COAST_TO_COAST');
      expect(everything).not.toContain('COAST_TO_COAST');
    } else {
      expect(everything).toContain('COAST_TO_COAST');
    }
  });
});

describe('useSettingsStore onboarding', () => {
  it('starts not onboarded and remembers when the intro was seen', () => {
    expect(useSettingsStore.getState().onboarded).toBe(false);
    useSettingsStore.getState().setOnboarded(true);
    expect(useSettingsStore.getState().onboarded).toBe(true);
    useSettingsStore.getState().setOnboarded(false);
  });
});
