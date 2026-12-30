// The decisions behind account deletion, kept apart from index.ts so the
// project's Jest suite can run them against a stand-in for Supabase
// (__tests__/deleteAccountFunction.test.ts).
//
// Keep this file plain TypeScript: no Deno globals, no "jsr:" or "npm:"
// imports, and no imports of other local files. index.ts runs on Deno and the
// tests run on Node, and this is the one file both of them load.

/**
 * The SQL function in supabase/sync.sql that cleans up after an account, and
 * the name of its one argument. Both must match the SQL exactly: the API
 * finds a function by its name and argument names, and answers "not found"
 * for anything else. __tests__/purgeAccountDataSql.test.ts checks that.
 */
export const PURGE_FUNCTION = "purge_account_data";
export const PURGE_ARGUMENT = "target_user";

/** What the handler reads from the request. A real Request fits this shape. */
export type DeleteRequest = {
  method: string;
  headers: { get(name: string): string | null };
};

/** The few calls the handler makes on the service role client. */
export type AdminClient = {
  auth: {
    getUser(token: string): Promise<{
      data: { user: { id: string; email?: string; is_anonymous?: boolean } | null };
      error: unknown;
    }>;
    admin: { deleteUser(id: string): Promise<{ error: unknown }> };
  };
  rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: unknown }>;
};

export type DeleteDeps = {
  /** Builds the service role client. Called only once a token has been sent. */
  createAdmin: () => AdminClient;
  /** Writes one line to the function logs. index.ts sends "error" lines to console.error. */
  log: (level: "info" | "error", line: string) => void;
};

export type DeleteResult = { status: number; body: Record<string, unknown> };

type Step = "create_client" | "get_user" | typeof PURGE_FUNCTION | "delete_user";

// The caller gets the same sentence whatever went wrong. The cause goes to
// the function logs, where only the project's owner can read it.
const FAILED: DeleteResult = { status: 500, body: { error: "Could not delete the account. Try again." } };

/** Takes every copy of the given values out of a piece of text. */
function scrub(text: string, hide: string[]): string {
  let clean = text;
  for (const value of hide) {
    if (value) clean = clean.split(value).join("[removed]");
  }
  return clean.slice(0, 1000);
}

// Free text is left out for the step that checks the token. If that step
// fails the account is not known, so there is nothing to scrub its id or
// email address against, and the name, status and code already say what
// happened.
const FIELDS_BEFORE_THE_USER_IS_KNOWN = ["name", "status", "code"];
const FIELDS = [...FIELDS_BEFORE_THE_USER_IS_KNOWN, "message", "details", "hint"];

/**
 * Picks the useful fields off whatever went wrong. supabase-js hands back
 * auth errors with a name, status and code, and database errors with a code,
 * message, details and hint. Anything thrown has a name and message.
 */
function describeFailure(cause: unknown, keys: string[], hide: string[]): Record<string, string | number> {
  const fields: Record<string, string | number> = {};
  if (typeof cause !== "object" || cause === null) return fields;
  const source = cause as Record<string, unknown>;
  for (const key of keys) {
    const value = source[key];
    if (typeof value === "number") fields[key] = value;
    else if (typeof value === "string" && value) fields[key] = scrub(value, hide);
  }
  return fields;
}

/** The two counts the SQL function returns, if that is what came back. */
function cleanupCounts(data: unknown): Record<string, number> {
  const counts: Record<string, number> = {};
  if (typeof data !== "object" || data === null) return counts;
  const source = data as Record<string, unknown>;
  for (const key of ["photos_released", "reports_deleted"]) {
    const value = source[key];
    if (typeof value === "number") counts[key] = value;
  }
  return counts;
}

/**
 * Deletes the account the request's sign-in token belongs to.
 *
 * The order is the point. The cleanup runs first and the user goes last, and
 * each step can be run again without harm. So if anything fails part way, the
 * guest taps the button again and the second try picks up where the first
 * stopped, instead of leaving an account that can never be deleted.
 */
export async function handleDeleteAccount(request: DeleteRequest, deps: DeleteDeps): Promise<DeleteResult> {
  if (request.method !== "POST") return { status: 405, body: { error: "Use POST." } };

  const token = (request.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return { status: 401, body: { error: "Sign in first." } };

  // Nothing in this list may reach the logs: the sign-in token, and below it
  // the account's id and email address. Supabase's own error messages can
  // repeat them back, so every logged field is scrubbed against the list.
  const hide = [token];
  const logFailure = (step: Step, cause: unknown) => {
    const keys = step === "get_user" ? FIELDS_BEFORE_THE_USER_IS_KNOWN : FIELDS;
    deps.log("error", JSON.stringify({ fn: "delete-account", step, ...describeFailure(cause, keys, hide) }));
  };

  let step: Step = "create_client";
  try {
    const admin = deps.createAdmin();

    // Ask Supabase who this token belongs to. Never trust an id sent in the
    // body: the handler is not even given the body.
    step = "get_user";
    const { data, error } = await admin.auth.getUser(token);
    if (error || !data.user) {
      // Usually an expired or deleted session. The status in the log tells
      // that apart from Supabase Auth being unreachable.
      logFailure(step, error);
      return { status: 401, body: { error: "Sign in first." } };
    }
    if (data.user.is_anonymous) return { status: 400, body: { error: "Only a signed-in account can be deleted." } };

    const userId = data.user.id;
    hide.push(userId);
    if (data.user.email) hide.push(data.user.email);

    // Step one: release the account's photos and delete its reports, in one
    // database transaction. If this fails the user must stay, so the guest
    // can try again with the same sign-in.
    step = PURGE_FUNCTION;
    const purged = await admin.rpc(PURGE_FUNCTION, { [PURGE_ARGUMENT]: userId });
    if (purged.error) {
      logFailure(step, purged.error);
      return FAILED;
    }

    // Step two: the user itself. The synced progress row goes with it. For a
    // database failure Supabase Auth only says "Database error deleting
    // user" here; the detail is in the project's Auth logs at the same time.
    step = "delete_user";
    const deleted = await admin.auth.admin.deleteUser(userId);
    if (deleted.error) {
      logFailure(step, deleted.error);
      return FAILED;
    }

    deps.log("info", JSON.stringify({ fn: "delete-account", step: "done", ...cleanupCounts(purged.data) }));
    return { status: 200, body: { ok: true } };
  } catch (thrown) {
    // A network failure or a missing setting throws instead of returning an
    // error. Answer the same way, so the app always gets JSON back.
    logFailure(step, thrown);
    return FAILED;
  }
}
