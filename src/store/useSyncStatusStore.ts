import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';

interface SyncStatusState {
  /** When this device last finished a sync, in milliseconds. */
  lastSyncedAt?: number;
  setLastSyncedAt: (at: number | undefined) => void;
}

export const SYNC_STATUS_STORAGE_KEY = 'tlc.syncStatus.v1';

/**
 * The one thing the Sync screen remembers between launches. It describes this
 * device, not progress, so it stays out of backups and out of the synced copy.
 */
export const useSyncStatusStore = create<SyncStatusState>()(
  persist(
    (set) => ({
      lastSyncedAt: undefined,
      setLastSyncedAt: (at) => set({ lastSyncedAt: at }),
    }),
    {
      name: SYNC_STATUS_STORAGE_KEY,
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({ lastSyncedAt: state.lastSyncedAt }),
    }
  )
);
