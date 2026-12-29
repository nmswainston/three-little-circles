// Deletes the signed-in account and everything tied to it.
//
// Deleting an auth user needs the service role key, which must never ship in
// the app, so the app calls this function instead. The function reads the
// caller's own sign-in token, refuses anything but a real (email) account,
// and deletes only that user. The synced progress row goes with the user
// (its foreign key cascades), and the function also removes the "Still
// there?" reports sent under that account's id.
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
  });
  return new Response(JSON.stringify(result.body), {
    status: result.status,
    headers: { "Content-Type": "application/json" },
  });
});
