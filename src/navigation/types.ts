import { NavigatorScreenParams } from '@react-navigation/native';

/**
 * Screens that live inside a tab's stack. Both the Parks and Map tabs use
 * this list; each registers the subset it needs.
 */
export type RootStackParamList = {
  Parks: undefined;
  Park: { parkId: string };
  /** The finds a guest has picked to look for on this visit. */
  Today: undefined;
  EntryDetail: { entryId: string };
  /** parkId preselects the park for a new find. forEntryId sends a photo of a find already in the guide instead. */
  SubmitSighting: { parkId?: string; forEntryId?: string } | undefined;
  /**
   * focusEntryId zooms to that entry's pin and opens its label. challengeId
   * shows only that challenge's finds until the guest picks a park or clears it.
   * locate finds the guest on the map as soon as it opens.
   */
  Map: { focusEntryId?: string; challengeId?: string; locate?: boolean } | undefined;
  Profile: undefined;
  /** Appearance, hints, the unlock, backup and About. Opened from the gear on Profile. */
  Settings: undefined;
  /** tab opens on Challenges instead of Badges */
  Badges: { tab?: "badges" | "challenges" } | undefined;
  ChallengeDetail: { challengeId: string };
  ImportProgress: undefined;
  /** Optional sign-in with an email code, so progress follows the guest across phones. */
  SyncAccount: undefined;
};

export type RootTabParamList = {
  ParksTab: NavigatorScreenParams<RootStackParamList> | undefined;
  MapTab: NavigatorScreenParams<RootStackParamList> | undefined;
  ProfileTab: undefined;
};
