import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';

export type Appearance = 'system' | 'day' | 'night';
export type MapType = 'standard' | 'hybrid';

interface SettingsState {
  /** Which color theme to use. "system" follows the device setting. */
  appearance: Appearance;
  setAppearance: (appearance: Appearance) => void;
  /** Map tiles: drawn map, or satellite imagery with labels. */
  mapType: MapType;
  setMapType: (mapType: MapType) => void;
  /**
   * Hunting mode: park screens leave out entries already marked found, so
   * the list is only what's left to spot. Remembered across parks and launches.
   */
  hideFound: boolean;
  setHideFound: (hideFound: boolean) => void;
  /**
   * Park screens leave out finds nobody has confirmed yet, so a short visit
   * goes to the ones most likely to be there. Remembered like hideFound.
   */
  confirmedOnly: boolean;
  setConfirmedOnly: (confirmedOnly: boolean) => void;
  /**
   * Hints one at a time: an entry's where-to-look shows the scene, then opens
   * the tip and the exact spot a step per tap, and the description and fun
   * facts wait for the last step. Off shows
   * every field note in full. A find already marked always shows in full.
   */
  hintMode: boolean;
  setHintMode: (hintMode: boolean) => void;
  /** True once the first-launch intro has been seen or skipped. */
  onboarded: boolean;
  setOnboarded: (onboarded: boolean) => void;
  /**
   * Random id generated once per install. Sent with sightings so the server
   * can rate-limit them. Not a hardware identifier. A sighting sent with a
   * credit name carries that name in the same row as this id, so the id is
   * only as anonymous as what the guest typed.
   */
  deviceId: string;
}

export const SETTINGS_STORAGE_KEY = 'tlc.settings.v1';

export const useSettingsStore = create<SettingsState>()(
  persist(
    (set) => ({
      appearance: 'system',
      setAppearance: (appearance) => set({ appearance }),
      mapType: 'standard',
      setMapType: (mapType) => set({ mapType }),
      hideFound: false,
      setHideFound: (hideFound) => set({ hideFound }),
      confirmedOnly: false,
      setConfirmedOnly: (confirmedOnly) => set({ confirmedOnly }),
      hintMode: true,
      setHintMode: (hintMode) => set({ hintMode }),
      onboarded: false,
      setOnboarded: (onboarded) => set({ onboarded }),
      deviceId: Crypto.randomUUID(),
    }),
    {
      name: SETTINGS_STORAGE_KEY,
      storage: createJSONStorage(() => AsyncStorage),
      partialize: (state) => ({
        appearance: state.appearance,
        mapType: state.mapType,
        hideFound: state.hideFound,
        confirmedOnly: state.confirmedOnly,
        hintMode: state.hintMode,
        onboarded: state.onboarded,
        deviceId: state.deviceId,
      }),
    }
  )
);
