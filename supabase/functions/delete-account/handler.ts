// The decisions behind account deletion, kept apart from index.ts so the
// project's Jest suite can run them against a stand-in for Supabase
// (__tests__/deleteAccountFunction.test.ts).
//
// Keep this file plain TypeScript: no Deno globals, no "jsr:" or "npm:"
// imports, and no imports of other local files. index.ts runs on Deno and the
// tests run on Node, and this is the one file both of them load.

/** What the handler reads from the request. A real Request fits this shape. */
export type DeleteRequest = {
  method: string;
  headers: { get(name: string): string | null };
};

/** The few calls the handler makes on the service role client. */
export type AdminClient = {
  auth: {
    getUser(token: string): Promise<{
      data: { user: { id: string; is_anonymous?: boolean } | null };
      error: unknown;
    }>;
    admin: { deleteUser(id: string): Promise<{ error: unknown }> };
  };
  from(table: string): {
    delete(): { eq(column: string, value: string): PromiseLike<{ error: unknown }> };
  };
};

export type DeleteDeps = {
  /** Builds the service role client. Called only once a token has been sent. */
  createAdmin: () => AdminClient;
};

export type DeleteResult = { status: number; body: Record<string, unknown> };

const FAILED: DeleteResult = { status: 500, body: { error: "Could not delete the account. Try again." } };

export async function handleDeleteAccount(request: DeleteRequest, deps: DeleteDeps): Promise<DeleteResult> {
  if (request.method !== "POST") return { status: 405, body: { error: "Use POST." } };

  const token = (request.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return { status: 401, body: { error: "Sign in first." } };

  const admin = deps.createAdmin();

  // Ask Supabase who this token belongs to. Never trust an id sent in the body.
  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) return { status: 401, body: { error: "Sign in first." } };
  if (data.user.is_anonymous) return { status: 400, body: { error: "Only a signed-in account can be deleted." } };

  const userId = data.user.id;
  const reports = await admin.from("confirmations").delete().eq("device_id", userId);
  if (reports.error) return FAILED;

  const deleted = await admin.auth.admin.deleteUser(userId);
  if (deleted.error) return FAILED;

  return { status: 200, body: { ok: true } };
}
