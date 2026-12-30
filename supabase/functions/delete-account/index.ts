// Deletes the signed-in account: the user, its email address, its synced
// progress, and the "Still there?" reports sent under it. Suggestions and
// photos the guest sent are kept, because the privacy policy says those are
// removed on request, but the account's id is taken off the photos first so
// nothing left in the project points at an account that is gone.
//
// Deleting an auth user needs the service role key, which must never ship in
// the app, so the app calls this function instead. The function reads the
// caller's own sign-in token, refuses anything but a real (email) account,
// and deletes only that user.
//
// It works in two steps, cleanup first and user last:
//   1. public.purge_account_data (supabase/sync.sql) clears the owner on the
//      account's photos and deletes its reports, in one transaction.
//   2. The auth user is deleted. The synced progress row goes with it,
//      because its foreign key cascades.
// Run sync.sql before deploying this, or step 1 has nothing to call and
// every deletion fails. supabase/README.md, "Account deletion and photos",
// has the order, a test to run, and how to read the logs.
//
// SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are provided to the function by
// Supabase itself. Nothing needs to be set by hand.
import { createClient } from "jsr:@supabase/supabase-js@2";
// The checks and the order of the steps live in handler.ts, which the Jest
// suite tests. Deno needs the ".ts" on a local import.
import { handleDeleteAccount } from "./handler.ts";

Deno.serve(async (req: Request) => {
  const result = await handleDeleteAccount(req, {
    createAdmin: () =>
      createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
        auth: { persistSession: false, autoRefreshToken: false },
      }),
    // console.error lines show up at the Error level in the function's logs.
    log: (level, line) => (level === "error" ? console.error(line) : console.log(line)),
  });
  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: { "Content-Type": "application/json" },
  });
});
