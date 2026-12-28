import { BACKUP_APP, BackupAchievements, BackupReports, cleanAchievements, cleanReports } from "./backup";

/**
 * Cross-device sync, the pure part: what a device's progress looks like as a
 * document, and how two copies of it combine. Nothing here touches a store or
 * the network; src/store/sync.ts reads and writes the stores, and
 * src/lib/syncRun.ts talks to the server.
 *
 * The one hard rule is that unmarking a find must travel between devices. The
 * paste-a-backup merge only ever adds, which is right for a one-off import
 * but would make a sync undo every unmark. So each find carries a Trail:
 *
 *   at        the earliest date this find is known to have been found
 *   marked    when it was last marked found (0 if never)
 *   unmarked  when it was last unmarked (0 if never)
 *
 * A find counts as found when it was marked at least as recently as it was
 * unmarked, so a tie goes to found. Two trails combine by taking the earliest
 * `at` and the latest `marked` and `unmarked`. That makes the merge
 * commutative, associative, and idempotent: every device ends in the same
 * state no matter what order the copies meet in, and merging twice is safe,
 * which is what lets a failed write simply retry.
 */
export const SYNC_FORMAT = 1;

/** The server rejects a document bigger than this, so the app checks first. */
export const SYNC_MAX_BYTES = 262144;

export type Trail = { at: number; marked: number; unmarked: number };

/** The parts of a device's progress that sync. Settings and Today's list stay on the device. */
export type SyncData = {
  trails: Record<string, Trail>;
  achievements: BackupAchievements;
  reports: BackupReports;
};

export type SyncDoc = SyncData & {
  app: typeof BACKUP_APP;
  format: number;
  savedAtISO: string;
};

export const isFoundTrail = (trail: Trail): boolean => trail.marked > 0 && trail.marked >= trail.unmarked;

/** The found map the rest of the app reads: entry id to the date it was first found. */
export function foundFromTrails(trails: Record<string, Trail>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const [id, trail] of Object.entries(trails)) {
    if (isFoundTrail(trail)) out[id] = trail.at;
  }
  return out;
}

/** What a find that predates sync looks like: found once, never unmarked. */
export const legacyTrail = (at: number): Trail => ({ at, marked: at, unmarked: 0 });

/**
 * Brings a device's trails in line with its found map, which is the truth the
 * screens show. Toggling and clearing already keep them in step. This covers
 * anything that wrote the found map directly, such as an import from a pasted
 * backup: a find with no matching trail counts as marked now, and a trail
 * that says found for a find the map no longer holds counts as unmarked now.
 */
export function reconcileTrails(found: Record<string, number>, trails: Record<string, Trail>, now: number): Record<string, Trail> {
  const out: Record<string, Trail> = { ...trails };
  for (const [id, foundAt] of Object.entries(found)) {
    const trail = out[id];
    if (trail && isFoundTrail(trail)) {
      out[id] = { ...trail, at: Math.min(trail.at, foundAt) };
    } else {
      const unmarked = trail?.unmarked ?? 0;
      out[id] = { at: Math.min(trail?.at ?? foundAt, foundAt), marked: Math.max(foundAt, unmarked), unmarked };
    }
  }
  for (const [id, trail] of Object.entries(trails)) {
    if (!(id in found) && isFoundTrail(trail)) {
      out[id] = { ...trail, unmarked: Math.max(now, trail.marked + 1) };
    }
  }
  return out;
}

export function mergeTrail(a: Trail, b: Trail): Trail {
  return { at: Math.min(a.at, b.at), marked: Math.max(a.marked, b.marked), unmarked: Math.max(a.unmarked, b.unmarked) };
}

const union = (a: string[], b: string[]): string[] => Array.from(new Set([...a, ...b]));

const earliest = (a: Record<string, number>, b: Record<string, number>): Record<string, number> => {
  const out = { ...a };
  for (const [id, at] of Object.entries(b)) out[id] = id in out ? Math.min(out[id], at) : at;
  return out;
};

/**
 * Combines two copies of progress. Finds follow the trail rule above. Badges
 * are unioned and never revoked, matching the app today. For "Still there?"
 * reports the most recent per find wins.
 */
export function mergeSyncData(a: SyncData, b: SyncData): SyncData {
  const trails: Record<string, Trail> = { ...a.trails };
  for (const [id, trail] of Object.entries(b.trails)) {
    trails[id] = id in trails ? mergeTrail(trails[id], trail) : trail;
  }

  const reports: BackupReports = { ...a.reports };
  for (const [id, report] of Object.entries(b.reports)) {
    const mine = reports[id];
    if (!mine || report.at > mine.at || (report.at === mine.at && report.status > mine.status)) reports[id] = report;
  }

  return {
    trails,
    achievements: {
      unlocked: union(a.achievements.unlocked, b.achievements.unlocked),
      earnedAt: earliest(a.achievements.earnedAt, b.achievements.earnedAt),
      seen: union(a.achievements.seen, b.achievements.seen),
    },
    reports,
  };
}

const sortedKeys = (record: Record<string, unknown>): string[] => Object.keys(record).sort();

/** True when two copies describe the same progress, whatever order lists and keys are in. */
export function syncDataEqual(a: SyncData, b: SyncData): boolean {
  const same = (x: string[], y: string[]) => x.length === y.length && x.every((value, i) => value === y[i]);
  const ids = sortedKeys(a.trails);
  if (!same(ids, sortedKeys(b.trails))) return false;
  for (const id of ids) {
    const x = a.trails[id];
    const y = b.trails[id];
    if (x.at !== y.at || x.marked !== y.marked || x.unmarked !== y.unmarked) return false;
  }
  const reportIds = sortedKeys(a.reports);
  if (!same(reportIds, sortedKeys(b.reports))) return false;
  for (const id of reportIds) {
    if (a.reports[id].at !== b.reports[id].at || a.reports[id].status !== b.reports[id].status) return false;
  }
  if (!same([...a.achievements.unlocked].sort(), [...b.achievements.unlocked].sort())) return false;
  if (!same([...a.achievements.seen].sort(), [...b.achievements.seen].sort())) return false;
  const earnedIds = sortedKeys(a.achievements.earnedAt);
  if (!same(earnedIds, sortedKeys(b.achievements.earnedAt))) return false;
  return earnedIds.every((id) => a.achievements.earnedAt[id] === b.achievements.earnedAt[id]);
}

export function buildSyncDoc(data: SyncData, now: number = Date.now()): SyncDoc {
  return {
    app: BACKUP_APP,
    format: SYNC_FORMAT,
    savedAtISO: new Date(now).toISOString(),
    trails: Object.fromEntries(Object.entries(data.trails).map(([id, trail]) => [id, { ...trail }])),
    achievements: {
      unlocked: [...data.achievements.unlocked],
      earnedAt: { ...data.achievements.earnedAt },
      seen: [...data.achievements.seen],
    },
    reports: { ...data.reports },
  };
}

/** True when the document will fit the server's size limit. */
export function syncDocFits(doc: SyncDoc): boolean {
  return new TextEncoder().encode(JSON.stringify(doc)).length <= SYNC_MAX_BYTES;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isTime = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value) && value >= 0;

function cleanTrails(value: unknown): Record<string, Trail> {
  const out: Record<string, Trail> = {};
  if (!isRecord(value)) return out;
  for (const [id, raw] of Object.entries(value)) {
    if (id.trim().length === 0 || !isRecord(raw)) continue;
    const { at, marked, unmarked } = raw;
    if (!isTime(at) || at <= 0 || !isTime(marked) || !isTime(unmarked) || (marked <= 0 && unmarked <= 0)) continue;
    out[id] = { at: Math.floor(at), marked: Math.floor(marked), unmarked: Math.floor(unmarked) };
  }
  return out;
}

export type ParseSyncResult = { ok: true; data: SyncData } | { ok: false; reason: "damaged" | "newer"; message: string };

/**
 * Reads a document that came back from the server. A document from a newer
 * version of the app is refused rather than half-read, and so is anything
 * that is not a sync document at all; in both cases the caller must leave
 * the server copy alone instead of overwriting it.
 */
export function parseSyncDoc(raw: unknown): ParseSyncResult {
  const damaged = { ok: false as const, reason: "damaged" as const, message: "The synced copy of your progress could not be read." };
  if (!isRecord(raw) || raw.app !== BACKUP_APP) return damaged;
  const format = raw.format;
  if (!Number.isInteger(format) || (format as number) < 1) return damaged;
  if ((format as number) > SYNC_FORMAT) {
    return { ok: false, reason: "newer", message: "Your synced progress was saved by a newer version of the app. Update the app, then try again." };
  }
  if (!isRecord(raw.trails) || !isRecord(raw.achievements)) return damaged;
  return {
    ok: true,
    data: {
      trails: cleanTrails(raw.trails),
      achievements: cleanAchievements(raw.achievements),
      reports: cleanReports(raw.reports),
    },
  };
}
