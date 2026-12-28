import { AppState } from "react-native";
import { useFoundStore } from "../store/useFoundStore";
import { useAchievementsStore } from "../store/useAchievementsStore";
import { useConfirmationsStore } from "../store/useConfirmationsStore";
import { getAccount, syncNow } from "./syncAccount";

const QUIET_MS = 4000;

/**
 * Keeps a signed-in device in sync without the guest doing anything: once when
 * the app opens, again each time it comes back to the front, and a few seconds
 * after progress changes (so several finds in a row make one request). Does
 * nothing for a device that is not signed in. Returns a function that stops it.
 */
export function startAutoSync(): () => void {
  let timer: ReturnType<typeof setTimeout> | undefined;

  const run = () => {
    getAccount()
      .then((account) => (account ? syncNow() : undefined))
      .catch(() => {});
  };
  const later = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(run, QUIET_MS);
  };

  run();
  const unsubscribes = [useFoundStore, useAchievementsStore, useConfirmationsStore].map((store) => store.subscribe(later));
  const appState = AppState.addEventListener("change", (state) => {
    if (state === "active") run();
  });

  return () => {
    if (timer) clearTimeout(timer);
    unsubscribes.forEach((off) => off());
    appState.remove();
  };
}
