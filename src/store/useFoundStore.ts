import { create } from "zustand";
import { persist, createJSONStorage } from "zustand/middleware";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { Trail, legacyTrail } from "../lib/sync";

interface FoundState {
  /** entryId -> timestamp (ms since epoch) when it was first marked found */
  found: Record<string, number>;
  /**
   * entryId -> when it was first found and when it was last marked and
   * unmarked. Sync needs this to tell "unmarked here" apart from "never
   * marked here", so unmarking travels between devices instead of being
   * undone. A find that predates sync has no trail until it is next toggled;
   * src/lib/sync.ts treats it as found once and never unmarked.
   */
  trails: Record<string, Trail>;
  toggleFound: (entryId: string) => void;
  isFound: (entryId: string) => boolean;
  getFoundAt: (entryId: string) => number | undefined;
  clearAll: () => void;
}

export const FOUND_STORAGE_KEY = "tlc.found.v1";

export const useFoundStore = create<FoundState>()(
  persist(
    (set, get) => ({
      found: {},
      trails: {},

      toggleFound: (entryId) => {
        set((state) => {
          const now = Date.now();
          const found = { ...state.found };
          const known = entryId in found ? (state.trails[entryId] ?? legacyTrail(found[entryId])) : state.trails[entryId];
          if (entryId in found) {
            // Unmark. The +1 keeps the unmark ahead of the mark even if the clock stepped back.
            const trail = known as Trail;
            delete found[entryId];
            return { found, trails: { ...state.trails, [entryId]: { ...trail, unmarked: Math.max(now, trail.marked + 1) } } };
          }
          // Mark. A find that was found before keeps its first date.
          const at = known ? known.at : now;
          found[entryId] = at;
          return {
            found,
            trails: { ...state.trails, [entryId]: { at, marked: Math.max(now, known?.unmarked ?? 0), unmarked: known?.unmarked ?? 0 } },
          };
        });
      },

      isFound: (entryId) => entryId in get().found,

      getFoundAt: (entryId) => get().found[entryId],

      clearAll: () =>
        set((state) => {
          const now = Date.now();
          const trails = { ...state.trails };
          for (const [id, at] of Object.entries(state.found)) {
            const trail = trails[id] ?? legacyTrail(at);
            trails[id] = { ...trail, unmarked: Math.max(now, trail.marked + 1) };
          }
          return { found: {}, trails };
        }),
    }),
    {
      name: FOUND_STORAGE_KEY,
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({ found: state.found, trails: state.trails }),
    }
  )
);
