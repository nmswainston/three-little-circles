import { useMemo } from "react";
import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { AchievementId, AchievementProgress, computeProgress, computeUnlocked } from "../data/achievements";
import { useFoundStore } from "./useFoundStore";

export type { Achievement, AchievementId, AchievementProgress } from "../data/achievements";
export {
  getAchievements,
  getAchievement,
  computeUnlocked,
  closestToEarning,
  tierLadder,
  visibleBadges,
} from "../data/achievements";

interface AchievementsState {
  /** Achievements ever earned. Once earned, an achievement stays earned. */
  unlocked: AchievementId[];
  /** When each achievement was earned, ms since epoch. */
  earnedAt: Record<AchievementId, number>;
  /** Earned achievements the user has looked at on the Profile screen. */
  seen: AchievementId[];
  /** The badges on the unlock toast that is up now: one, or several that landed together. Not persisted. */
  showing: AchievementId[];
  /** Badges earned while that toast is up. They wait for the next one. Not persisted. */
  pending: AchievementId[];

  checkAchievements: (options?: { silent?: boolean }) => void;
  isUnlocked: (id: AchievementId) => boolean;
  /** Mark the given achievements as seen, or every earned one when omitted. */
  markSeen: (ids?: AchievementId[]) => void;
  /** Takes down the toast that is up and puts up the next, if anything is waiting. */
  dismissPending: () => void;
}

// A toast takes everything that is waiting at the moment it goes up, so badges
// that land together share one toast instead of covering the header one after
// another. While a toast is up it never changes; later badges wait their turn.
const queueToast = (showing: AchievementId[], waiting: AchievementId[]) =>
  showing.length > 0 ? { showing, pending: waiting } : { showing: waiting, pending: [] };

export const ACHIEVEMENTS_STORAGE_KEY = "tlc.achievements.v1";

export const useAchievementsStore = create<AchievementsState>()(
  persist(
    (set, get) => ({
      unlocked: [],
      earnedAt: {},
      seen: [],
      showing: [],
      pending: [],

      checkAchievements: ({ silent = false } = {}) => {
        const earned = computeUnlocked(useFoundStore.getState().found);
        const have = new Set(get().unlocked);
        const fresh = earned.filter((id) => !have.has(id));
        if (fresh.length === 0) return;

        const now = Date.now();
        set((state) => ({
          unlocked: [...state.unlocked, ...fresh],
          earnedAt: { ...state.earnedAt, ...Object.fromEntries(fresh.map((id) => [id, now])) },
          ...(silent ? {} : queueToast(state.showing, [...state.pending, ...fresh])),
        }));
      },

      isUnlocked: (id) => get().unlocked.includes(id),

      markSeen: (ids) =>
        set((state) => ({
          seen: Array.from(new Set([...state.seen, ...(ids ?? state.unlocked)])),
        })),

      dismissPending: () => set((state) => queueToast([], state.pending)),
    }),
    {
      name: ACHIEVEMENTS_STORAGE_KEY,
      storage: createJSONStorage(() => AsyncStorage),
      version: 2,
      partialize: (state) => ({ unlocked: state.unlocked, earnedAt: state.earnedAt, seen: state.seen }),
      migrate: (persisted, version) => {
        const old = (persisted ?? {}) as Partial<AchievementsState>;
        if (version < 2) {
          // Version 1 stored only the unlocked list. Treat those as already
          // seen so an update never greets the user with a stack of toasts.
          const unlocked = Array.isArray(old.unlocked) ? old.unlocked : [];
          return { unlocked, earnedAt: {}, seen: unlocked };
        }
        return old;
      },
    }
  )
);

// Achievements are recomputed whenever the found map changes, but only once
// both stores have loaded from disk; before that the comparison would be
// against empty state and everything would look freshly earned.
const bothHydrated = () => useFoundStore.persist.hasHydrated() && useAchievementsStore.persist.hasHydrated();

useFoundStore.subscribe((state, prev) => {
  if (state.found !== prev.found && bothHydrated()) {
    useAchievementsStore.getState().checkAchievements();
  }
});

// Anything discovered while loading (for example a badge added in an update
// that the user already qualifies for) gets the "new" marker but no toast.
const onHydrated = () => {
  if (bothHydrated()) useAchievementsStore.getState().checkAchievements({ silent: true });
};
useFoundStore.persist.onFinishHydration(onHydrated);
useAchievementsStore.persist.onFinishHydration(onHydrated);

/**
 * Progress toward every badge, recomputed when finds change. Take "earned"
 * from the unlocked list, not from full progress: an unlock is kept for good.
 */
export function useBadgeProgress(): Record<AchievementId, AchievementProgress> {
  const found = useFoundStore((s) => s.found);
  return useMemo(() => computeProgress(found), [found]);
}
