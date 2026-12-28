import { useEffect, useState } from "react";
import { AccessibilityInfo, Platform } from "react-native";
import * as Haptics from "expo-haptics";
import { create } from "zustand";
import { sendConfirmation, ConfirmationStatus } from "./confirm";
import { isSupabaseConfigured } from "./supabase";
import { MyReport, useConfirmationsStore } from "../store/useConfirmationsStore";
import { useFoundStore } from "../store/useFoundStore";

/**
 * Which finds have a report on its way, and what it says. Kept here and not
 * in each button, so every place on the screen that can send a report goes
 * busy together and a second tap elsewhere cannot send a second one.
 */
const useReportsInFlight = create<{ sending: Record<string, ConfirmationStatus | undefined> }>(() => ({
  sending: {},
}));

const setInFlight = (entryId: string, status: ConfirmationStatus | undefined) =>
  useReportsInFlight.setState((state) => ({ sending: { ...state.sending, [entryId]: status } }));

export type ReportOutcome =
  /** Sent. markedFound is true when this report also marked the find found. */
  { ok: true; markedFound: boolean } | { ok: false; message: string };

export interface StillThereReport {
  /** False in a build with no reporting backend, where nothing can be sent. */
  available: boolean;
  /** This device's latest report on the find, if it has sent one. */
  mine: MyReport | undefined;
  /** The answer being sent right now, from anywhere on the screen. */
  sending: ConfirmationStatus | undefined;
  /** Why the last send from this spot failed, in words for the guest. */
  error: string | undefined;
  /** Sends a report. Answers nothing when one is already on its way. */
  send: (status: ConfirmationStatus) => Promise<ReportOutcome | undefined>;
}

/**
 * Says it out loud on iOS, which has no live regions. Android and web read a
 * live region on their own, so the same words on screen are enough there.
 */
export function announceOnIos(message: string) {
  if (Platform.OS === "ios") AccessibilityInfo.announceForAccessibility(message);
}

/**
 * The one way a "Still there?" report leaves the phone, shared by the card
 * and by the line under the Found button, so both read and write the same
 * record. A report is only ever sent because a guest tapped to send it:
 * marking a find found stays on the phone.
 *
 * Seeing a find is finding it, so a "seen" report that goes through also
 * marks the find found. "Couldn't find it" leaves the found state alone, and
 * unmarking a find later does not take a report back.
 */
export function useStillThereReport(entryId: string): StillThereReport {
  const mine = useConfirmationsStore((s) => s.reported[entryId]);
  const sending = useReportsInFlight((s) => s.sending[entryId]);
  const [error, setError] = useState<string | undefined>();

  // A report that lands from anywhere settles the matter, so an older
  // failure from this spot has nothing left to say.
  useEffect(() => setError(undefined), [mine]);

  const send = async (status: ConfirmationStatus): Promise<ReportOutcome | undefined> => {
    if (useReportsInFlight.getState().sending[entryId]) return undefined;
    // Watch the find while the report is on its way. If the guest marks or
    // unmarks it in that time, that is their last word on it, and the answer
    // coming back must not mark it again. Comparing before and after is not
    // enough: marked then unmarked ends where it began.
    let touched = false;
    const stopWatching = useFoundStore.subscribe((now, before) => {
      if ((entryId in now.found) !== (entryId in before.found)) touched = true;
    });
    setError(undefined);
    setInFlight(entryId, status);
    let result;
    try {
      result = await sendConfirmation(entryId, status);
    } finally {
      stopWatching();
      setInFlight(entryId, undefined);
    }
    if (!result.ok) {
      setError(result.message);
      announceOnIos(result.message);
      return result;
    }

    useConfirmationsStore.getState().record(entryId, status);
    // The same call the Found button makes, so progress and badges follow.
    const { found, toggleFound } = useFoundStore.getState();
    const markedFound = status === "seen" && !touched && !(entryId in found);
    if (markedFound) toggleFound(entryId);
    if (Platform.OS !== "web") Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    return { ok: true, markedFound };
  };

  return { available: isSupabaseConfigured, mine, sending, error, send };
}
