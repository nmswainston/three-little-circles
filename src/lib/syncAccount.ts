import { isSupabaseConfigured, ensureAnonymousSession, supabase } from "./supabase";
import { createSupabaseTransport } from "./syncTransport";
import { runSync, SyncOutcome } from "./syncRun";
import { applySyncData, readSyncData } from "../store/sync";
import { useSyncStatusStore } from "../store/useSyncStatusStore";

/**
 * The signed-in side of sync: email code sign-in, running a sync, signing out
 * of this device and deleting the account. Every call returns a plain result
 * with words a guest can read, never a raw error.
 *
 * One flow serves new and returning guests. The device already holds an
 * anonymous account (for "Still there?" reports), so a new email is linked to
 * it with updateUser, which keeps that account's id. If the email already
 * belongs to an account, Supabase says so and we sign in to that account with
 * a one-time code instead. The guest sees the same two steps either way.
 */

export type Account = { email: string; userId: string };

/** "link" confirms a new email on this device's account. "signin" opens an existing account. */
export type CodeMode = "link" | "signin";

type Failed = { ok: false; message: string };

const NOT_SET_UP: Failed = { ok: false, message: "Sync isn't set up in this build yet." };
const OFFLINE = "Couldn't connect. Check your connection and try again.";

export const CODE_LENGTH = 6;

export function looksLikeEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value.trim());
}

/** Keeps only digits, so a pasted "123 456" or "123-456" works. */
export function cleanCode(value: string): string {
  return value.replace(/\D/g, "").slice(0, CODE_LENGTH);
}

type AuthErrorLike = { message?: string; code?: string; status?: number };

function friendly(error: AuthErrorLike, fallback: string = OFFLINE): Failed {
  if (error.status === 429 || error.code === "over_email_send_rate_limit" || error.code === "over_request_rate_limit") {
    return { ok: false, message: "Too many tries. Wait a few minutes, then try again." };
  }
  if (error.code === "otp_expired" || /expired|invalid/i.test(error.message ?? "")) {
    return { ok: false, message: "That code didn't work. It may have expired. Send a new one and try again." };
  }
  if (error.code === "email_address_invalid" || error.code === "validation_failed") {
    return { ok: false, message: "That email address doesn't look right." };
  }
  return { ok: false, message: fallback };
}

function emailTaken(error: AuthErrorLike): boolean {
  return error.code === "email_exists" || error.code === "user_already_exists" || /already (been )?registered/i.test(error.message ?? "");
}

/** The account this device is signed in to, or null for a device that is only anonymous. */
export async function getAccount(): Promise<Account | null> {
  if (!isSupabaseConfigured) return null;
  try {
    const { data } = await supabase.auth.getSession();
    const user = data.session?.user;
    if (!user || user.is_anonymous || !user.email) return null;
    return { email: user.email, userId: user.id };
  } catch {
    return null;
  }
}

/** Step one: email the guest a six digit code. */
export async function sendCode(email: string): Promise<{ ok: true; mode: CodeMode } | Failed> {
  if (!isSupabaseConfigured) return NOT_SET_UP;
  const address = email.trim();
  if (!looksLikeEmail(address)) return { ok: false, message: "That email address doesn't look right." };
  try {
    const session = await ensureAnonymousSession();
    if (!session.ok) return session;

    const linked = await supabase.auth.updateUser({ email: address });
    if (!linked.error) return { ok: true, mode: "link" };
    if (!emailTaken(linked.error)) return friendly(linked.error);

    const existing = await supabase.auth.signInWithOtp({ email: address, options: { shouldCreateUser: false } });
    if (existing.error) return friendly(existing.error);
    return { ok: true, mode: "signin" };
  } catch {
    return { ok: false, message: OFFLINE };
  }
}

/** Step two: check the code. On success the device is signed in. */
export async function confirmCode(email: string, code: string, mode: CodeMode): Promise<{ ok: true; account: Account } | Failed> {
  if (!isSupabaseConfigured) return NOT_SET_UP;
  const token = cleanCode(code);
  if (token.length !== CODE_LENGTH) return { ok: false, message: `Enter the ${CODE_LENGTH} digit code from the email.` };
  try {
    const { error } = await supabase.auth.verifyOtp({
      email: email.trim(),
      token,
      type: mode === "link" ? "email_change" : "email",
    });
    if (error) return friendly(error);
    // The access token still says "anonymous" until it is refreshed, and the
    // sync table's policies read that claim.
    if (mode === "link") await supabase.auth.refreshSession();
    const account = await getAccount();
    if (!account) return { ok: false, message: "Couldn't finish signing in. Try again." };
    return { ok: true, account };
  } catch {
    return { ok: false, message: OFFLINE };
  }
}

type SyncResult = SyncOutcome | { ok: false; reason: "signed-out"; message: string };

let inFlight: Promise<SyncResult> | undefined;
let askedDuringPass = false;

async function syncPass(): Promise<SyncResult> {
  try {
    const account = await getAccount();
    if (!account) return { ok: false as const, reason: "signed-out" as const, message: "Not signed in." };
    const outcome = await runSync({
      transport: createSupabaseTransport(supabase, account.userId),
      readLocal: () => readSyncData(),
      writeLocal: (merged) => applySyncData(merged),
    });
    if (outcome.ok) useSyncStatusStore.getState().setLastSyncedAt(Date.now());
    return outcome;
  } catch (error) {
    // readSyncData throws while the stores are still loading.
    return {
      ok: false as const,
      reason: "network" as const,
      message: error instanceof Error ? error.message : OFFLINE,
    };
  }
}

/**
 * Runs one sync pass for the signed-in account. A call made while a pass is
 * already running shares it, and also asks for one more pass once it ends,
 * because progress marked during the running pass may have missed it.
 */
export function syncNow(): Promise<SyncResult> {
  if (inFlight) {
    askedDuringPass = true;
    return inFlight;
  }
  inFlight = (async () => {
    try {
      let outcome: SyncResult;
      do {
        askedDuringPass = false;
        outcome = await syncPass();
      } while (askedDuringPass && outcome.ok);
      return outcome;
    } finally {
      inFlight = undefined;
      askedDuringPass = false;
    }
  })();
  return inFlight;
}

/**
 * Ends the session on this device only. Supabase's own default is "global",
 * which signs the account out everywhere, so the scope is always named.
 * True when the session is gone.
 */
async function endSessionHere(): Promise<boolean> {
  try {
    const { error } = await supabase.auth.signOut({ scope: "local" });
    return !error;
  } catch {
    return false;
  }
}

/**
 * Signs out of this device only. Other devices signed in to the same account
 * stay signed in and keep syncing. Progress stays on this device; the synced
 * copy stays on the server.
 *
 * Offline, the first try comes back with an error even when the session was
 * cleared from this device, so a second try checks. Only when that fails too
 * does this report a problem, so the screen never says "signed out" while the
 * device could still upload.
 */
export async function signOut(): Promise<{ ok: true } | Failed> {
  if (!(await endSessionHere()) && !(await endSessionHere())) {
    return { ok: false, message: "Couldn't sign out. Try again." };
  }
  useSyncStatusStore.getState().setLastSyncedAt(undefined);
  return { ok: true };
}

/** Deletes the account and its synced copy on the server, then signs out here. Progress on this device is kept. */
export async function deleteAccount(): Promise<{ ok: true } | Failed> {
  if (!isSupabaseConfigured) return NOT_SET_UP;
  try {
    const { error } = await supabase.functions.invoke("delete-account", { method: "POST" });
    if (error) return { ok: false, message: "Couldn't delete the account. Check your connection and try again." };
    await supabase.auth.signOut({ scope: "local" }).catch(() => {});
    useSyncStatusStore.getState().setLastSyncedAt(undefined);
    return { ok: true };
  } catch {
    return { ok: false, message: OFFLINE };
  }
}
