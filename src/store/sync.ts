import { useFoundStore } from "./useFoundStore";
import { useAchievementsStore } from "./useAchievementsStore";
import { useConfirmationsStore } from "./useConfirmationsStore";
import { SyncData, foundFromTrails, mergeSyncData, reconcileTrails, syncDataEqual } from "../lib/sync";
import { backupStoresHydrated, STILL_LOADING_MESSAGE } from "./backup";

function assertHydrated(): void {
  // Reading early would sync the empty initial state, and a late load would
  // overwrite whatever a sync just applied.
  if (!backupStoresHydrated()) throw new Error(STILL_LOADING_MESSAGE);
}

/** The parts of this device's progress that sync, read from the stores. */
export function readSyncData(now: number = Date.now()): SyncData {
  assertHydrated();
  const found = useFoundStore.getState();
  const achievements = useAchievementsStore.getState();
  return {
    trails: reconcileTrails(found.found, found.trails, now),
    achievements: { unlocked: achievements.unlocked, earnedAt: achievements.earnedAt, seen: achievements.seen },
    reports: useConfirmationsStore.getState().reported,
  };
}

/**
 * Applies merged progress to the stores. It merges with whatever the stores
 * hold right now before writing, so a find marked while a sync was in flight
 * is kept. Achievements go first so the found subscription, which recomputes
 * badges, only toasts ones that really are new.
 */
export function applySyncData(merged: SyncData, now: number = Date.now()): void {
  const current = readSyncData(now);
  const next = mergeSyncData(current, merged);
  // Nothing new to apply. Writing anyway would wake the auto-sync listener, which would sync again.
  if (syncDataEqual(next, current)) return;
  useAchievementsStore.setState({
    unlocked: next.achievements.unlocked,
    earnedAt: next.achievements.earnedAt,
    seen: next.achievements.seen,
  });
  useConfirmationsStore.setState({ reported: next.reports });
  useFoundStore.setState({ found: foundFromTrails(next.trails), trails: next.trails });
}
