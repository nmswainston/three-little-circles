import {
  SYNC_FORMAT,
  SyncData,
  Trail,
  buildSyncDoc,
  foundFromTrails,
  isFoundTrail,
  mergeSyncData,
  mergeTrail,
  parseSyncDoc,
  reconcileTrails,
  syncDataEqual,
  syncDocFits,
} from '../src/lib/sync';

const empty = (): SyncData => ({ trails: {}, achievements: { unlocked: [], earnedAt: {}, seen: [] }, reports: {} });
const withTrails = (trails: Record<string, Trail>): SyncData => ({ ...empty(), trails });
const found = (at: number, marked = at): Trail => ({ at, marked, unmarked: 0 });

describe('a find as a trail', () => {
  it('is found when marked at least as recently as unmarked, and a tie goes to found', () => {
    expect(isFoundTrail({ at: 1, marked: 5, unmarked: 0 })).toBe(true);
    expect(isFoundTrail({ at: 1, marked: 5, unmarked: 9 })).toBe(false);
    expect(isFoundTrail({ at: 1, marked: 9, unmarked: 9 })).toBe(true);
    expect(isFoundTrail({ at: 1, marked: 0, unmarked: 4 })).toBe(false);
  });

  it('reads the found map as the first-found date of each found trail', () => {
    expect(foundFromTrails({ a: found(10), b: { at: 5, marked: 6, unmarked: 8 }, c: { at: 7, marked: 20, unmarked: 8 } })).toEqual({ a: 10, c: 7 });
  });
});

describe('merging finds', () => {
  it('lets an unmark made later beat a mark made earlier on another device', () => {
    const phone = withTrails({ a: found(100) });
    const tablet = withTrails({ a: { at: 100, marked: 100, unmarked: 200 } });
    const merged = mergeSyncData(phone, tablet);
    expect(foundFromTrails(merged.trails)).toEqual({});
  });

  it('lets a re-mark made later beat an unmark, and keeps the first date', () => {
    const phone = withTrails({ a: { at: 100, marked: 300, unmarked: 200 } });
    const tablet = withTrails({ a: { at: 100, marked: 100, unmarked: 200 } });
    expect(foundFromTrails(mergeSyncData(phone, tablet).trails)).toEqual({ a: 100 });
  });

  it('breaks an exact tie in favour of found', () => {
    const phone = withTrails({ a: { at: 100, marked: 150, unmarked: 0 } });
    const tablet = withTrails({ a: { at: 100, marked: 100, unmarked: 150 } });
    expect(foundFromTrails(mergeSyncData(phone, tablet).trails)).toEqual({ a: 100 });
  });

  it('keeps the earliest first-found date', () => {
    const merged = mergeSyncData(withTrails({ a: found(300) }), withTrails({ a: found(100) }));
    expect(merged.trails.a.at).toBe(100);
  });

  it('keeps the earliest date even when it came from a find that was later unmarked', () => {
    // Without this, the answer would depend on the order the copies met in.
    const one = withTrails({ a: found(100) });
    const two = withTrails({ a: { at: 100, marked: 100, unmarked: 200 } });
    const three = withTrails({ a: { at: 300, marked: 300, unmarked: 0 } });
    const left = mergeSyncData(mergeSyncData(one, two), three);
    const right = mergeSyncData(one, mergeSyncData(two, three));
    expect(syncDataEqual(left, right)).toBe(true);
    expect(left.trails.a).toEqual({ at: 100, marked: 300, unmarked: 200 });
  });

  it('adds finds that only one side has', () => {
    const merged = mergeSyncData(withTrails({ a: found(1) }), withTrails({ b: found(2) }));
    expect(Object.keys(foundFromTrails(merged.trails)).sort()).toEqual(['a', 'b']);
  });

  it('does not change either input', () => {
    const a = withTrails({ x: found(5) });
    const b = withTrails({ x: { at: 5, marked: 5, unmarked: 9 } });
    mergeSyncData(a, b);
    expect(a.trails.x).toEqual(found(5));
    expect(b.trails.x).toEqual({ at: 5, marked: 5, unmarked: 9 });
  });
});

describe('merging badges and reports', () => {
  it('unions badges and never revokes one, keeping the earlier earned date', () => {
    const a: SyncData = { ...empty(), achievements: { unlocked: ['FIRST_FIND'], earnedAt: { FIRST_FIND: 50 }, seen: ['FIRST_FIND'] } };
    const b: SyncData = { ...empty(), achievements: { unlocked: ['FIRST_FIND', 'TEN'], earnedAt: { FIRST_FIND: 20, TEN: 70 }, seen: [] } };
    const merged = mergeSyncData(a, b);
    expect([...merged.achievements.unlocked].sort()).toEqual(['FIRST_FIND', 'TEN']);
    expect(merged.achievements.earnedAt).toEqual({ FIRST_FIND: 20, TEN: 70 });
    expect(merged.achievements.seen).toEqual(['FIRST_FIND']);
  });

  it('keeps the most recent report for each find', () => {
    const a: SyncData = { ...empty(), reports: { e1: { status: 'seen', at: 10 }, e2: { status: 'missing', at: 50 } } };
    const b: SyncData = { ...empty(), reports: { e1: { status: 'missing', at: 20 }, e2: { status: 'seen', at: 5 } } };
    expect(mergeSyncData(a, b).reports).toEqual({ e1: { status: 'missing', at: 20 }, e2: { status: 'missing', at: 50 } });
  });

  it('resolves two reports at the same instant the same way in either order', () => {
    const a: SyncData = { ...empty(), reports: { e: { status: 'seen', at: 10 } } };
    const b: SyncData = { ...empty(), reports: { e: { status: 'missing', at: 10 } } };
    expect(mergeSyncData(a, b).reports).toEqual(mergeSyncData(b, a).reports);
  });
});

// A small seeded generator, so a failure can be reproduced.
function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

function randomData(next: () => number): SyncData {
  const ids = ['a', 'b', 'c', 'd', 'e'];
  const badges = ['FIRST_FIND', 'TEN', 'PARK_X', 'PARK_Y'];
  const trails: Record<string, Trail> = {};
  const reports: SyncData['reports'] = {};
  for (const id of ids) {
    if (next() < 0.6) {
      const marked = next() < 0.8 ? 1 + Math.floor(next() * 5) : 0;
      const unmarked = next() < 0.5 ? 1 + Math.floor(next() * 5) : 0;
      if (marked === 0 && unmarked === 0) continue;
      trails[id] = { at: 1 + Math.floor(next() * 5), marked, unmarked };
    }
    if (next() < 0.3) reports[id] = { status: next() < 0.5 ? 'seen' : 'missing', at: 1 + Math.floor(next() * 4) };
  }
  const unlocked = badges.filter(() => next() < 0.4);
  const earnedAt = Object.fromEntries(unlocked.map((b) => [b, 1 + Math.floor(next() * 9)]));
  return { trails, reports, achievements: { unlocked, earnedAt, seen: unlocked.filter(() => next() < 0.5) } };
}

describe('the merge converges, whatever order devices meet in', () => {
  it('is commutative, associative, and idempotent over many random histories', () => {
    const next = rng(20261215);
    for (let i = 0; i < 400; i += 1) {
      const a = randomData(next);
      const b = randomData(next);
      const c = randomData(next);
      expect(syncDataEqual(mergeSyncData(a, b), mergeSyncData(b, a))).toBe(true);
      expect(syncDataEqual(mergeSyncData(mergeSyncData(a, b), c), mergeSyncData(a, mergeSyncData(b, c)))).toBe(true);
      expect(syncDataEqual(mergeSyncData(a, a), a)).toBe(true);
      const once = mergeSyncData(a, b);
      expect(syncDataEqual(mergeSyncData(once, b), once)).toBe(true);
    }
  });

  it('never loses a find that is marked later than every unmark', () => {
    const next = rng(7);
    for (let i = 0; i < 200; i += 1) {
      const a = randomData(next);
      const b = randomData(next);
      const merged = mergeSyncData(a, b);
      for (const side of [a, b]) {
        for (const [id, trail] of Object.entries(side.trails)) {
          const other = (side === a ? b : a).trails[id];
          if (isFoundTrail(trail) && trail.marked >= (other?.unmarked ?? 0)) {
            expect(isFoundTrail(merged.trails[id])).toBe(true);
          }
        }
      }
    }
  });
});

describe('mergeTrail', () => {
  it('takes the earliest date and the latest mark and unmark', () => {
    expect(mergeTrail({ at: 5, marked: 9, unmarked: 2 }, { at: 3, marked: 4, unmarked: 8 })).toEqual({ at: 3, marked: 9, unmarked: 8 });
  });
});

describe('reconcileTrails', () => {
  it('trusts the found map when something wrote it directly', () => {
    // A pasted backup added "new" and removed "gone" without touching the trails.
    const trails = { gone: found(10), kept: found(20) };
    const out = reconcileTrails({ kept: 20, new: 40 }, trails, 1000);
    expect(isFoundTrail(out.new)).toBe(true);
    expect(out.new.at).toBe(40);
    expect(isFoundTrail(out.gone)).toBe(false);
    expect(out.gone.unmarked).toBe(1000);
    expect(out.kept).toEqual(found(20));
  });

  it('brings back a find whose trail said unmarked but the map holds', () => {
    const out = reconcileTrails({ a: 50 }, { a: { at: 10, marked: 10, unmarked: 30 } }, 1000);
    expect(isFoundTrail(out.a)).toBe(true);
    expect(out.a.at).toBe(10);
  });

  it('adopts an earlier date from the map', () => {
    expect(reconcileTrails({ a: 5 }, { a: found(20) }, 1000).a.at).toBe(5);
  });
});

describe('the sync document', () => {
  const data: SyncData = {
    trails: { a: found(10), b: { at: 5, marked: 6, unmarked: 8 } },
    achievements: { unlocked: ['FIRST_FIND'], earnedAt: { FIRST_FIND: 12 }, seen: [] },
    reports: { a: { status: 'seen', at: 11 } },
  };

  it('round-trips through JSON', () => {
    const doc = buildSyncDoc(data, Date.UTC(2026, 11, 15));
    expect(doc.format).toBe(SYNC_FORMAT);
    expect(doc.savedAtISO).toBe('2026-12-15T00:00:00.000Z');
    const parsed = parseSyncDoc(JSON.parse(JSON.stringify(doc)));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) expect(syncDataEqual(parsed.data, data)).toBe(true);
  });

  it('leaves settings out', () => {
    expect(Object.keys(buildSyncDoc(data)).sort()).toEqual(['achievements', 'app', 'format', 'reports', 'savedAtISO', 'trails']);
  });

  it('refuses a newer format without reading it', () => {
    const doc = { ...buildSyncDoc(data), format: SYNC_FORMAT + 1 };
    const parsed = parseSyncDoc(doc);
    expect(parsed).toMatchObject({ ok: false, reason: 'newer' });
  });

  it('refuses things that are not a sync document', () => {
    for (const raw of [null, 'x', 5, [], {}, { app: 'other', format: 1 }, { app: 'three-little-circles' }, { app: 'three-little-circles', format: 1 }]) {
      expect(parseSyncDoc(raw)).toMatchObject({ ok: false, reason: 'damaged' });
    }
  });

  it('drops malformed trails rather than failing the whole document', () => {
    const doc = buildSyncDoc(data) as unknown as Record<string, unknown>;
    (doc.trails as Record<string, unknown>).bad = { at: 'x', marked: 1, unmarked: 0 };
    (doc.trails as Record<string, unknown>).empty = { at: 5, marked: 0, unmarked: 0 };
    const parsed = parseSyncDoc(doc);
    expect(parsed.ok && Object.keys(parsed.data.trails).sort()).toEqual(['a', 'b']);
  });

  it('fits the server limit with a whole guide of finds, and notices when it does not', () => {
    const many: Record<string, Trail> = {};
    for (let i = 0; i < 1500; i += 1) many[`some-fairly-long-entry-id-number-${i}`] = { at: 1760000000000, marked: 1760000000000, unmarked: 1760000100000 };
    expect(syncDocFits(buildSyncDoc({ ...empty(), trails: many }))).toBe(true);
    const huge: Record<string, Trail> = {};
    for (let i = 0; i < 6000; i += 1) huge[`some-fairly-long-entry-id-number-${i}`] = { at: 1760000000000, marked: 1760000000000, unmarked: 1760000100000 };
    expect(syncDocFits(buildSyncDoc({ ...empty(), trails: huge }))).toBe(false);
  });
});
