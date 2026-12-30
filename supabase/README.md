# Community sightings

Users can suggest a Hidden Mickey from inside the app, or send a photo of one
already in the guide. Both land in the same private Supabase table as
"pending", you review them, and a script turns approved suggestions into draft
content files and approved photos into files ready for `npm run content:photo`.
Nothing a user submits is ever shown in the app until you have approved it,
rewritten or processed it, and shipped it as content.

## One-time setup

1. Create a project at [supabase.com](https://supabase.com). The free tier is fine.
2. Open **SQL Editor**, paste the contents of [`schema.sql`](schema.sql), and run
   it. That creates the table, the private photo bucket, the security policies,
   and a per-device rate limit.
3. Open **Project Settings > API** and copy two values into your local `.env`:

   ```
   SUPABASE_URL=https://<your-project>.supabase.co
   SUPABASE_ANON_KEY=<anon public key>
   ```

   The anon key is safe to ship in the app: the policies in `schema.sql` let it
   insert a pending submission and upload a photo, and nothing else.

   If the project was set up before photos of existing finds existed, run
   `schema.sql` again. It adds the `for_entry_id` column and is safe to re-run.
   Until you do, the app says "This project cannot take photos of existing
   finds yet. Its database needs the latest schema." when someone sends one.

4. Turn on anonymous sign-ins under **Authentication > Sign In / Providers >
   Anonymous**. "Still there?" reports use them so every report is tied to an
   id the server issued, not one the client picked. No email, password, or
   personal detail is involved. Then bound how many identities one actor can
   mint: lower the anonymous sign-in limit under **Authentication > Rate
   Limits**, and turn on CAPTCHA under **Authentication > Attack Protection**.
   Without those, someone with a script could create users until a freshness
   label reads the way they want.

5. Run `npm run supabase:check`. It confirms both tables exist, that the anon
   key cannot read them, that anonymous sign-ins are on (this creates one
   throwaway anonymous user), and (if the service role key is set) that the
   photo bucket is private. It sends no content.

6. For device builds, add the same two variables to your EAS project
   environment (`eas env:create`, or the Environment variables page on
   expo.dev), otherwise the built app will say submissions aren't set up.

7. For the import script only, also copy the **service role** key into `.env`
   as `SUPABASE_SERVICE_ROLE_KEY`. This key bypasses every policy. It is read by
   the script on your machine and never bundled into the app; `app.config.js`
   does not reference it.

## Reviewing

In the Supabase dashboard, open **Table Editor > submissions** and filter
`status = pending`. Each row has the park, attraction, title, and where-to-look
text, plus `photo_path` if the person attached a photo. Open **Storage >
submission-photos** to view it.

A photo of a find already in the guide has `for_entry_id` set to that entry.
Its title and attraction repeat the entry's, and `where_to_look` holds the
sender's note, or "Photo only" when they left none. Approve it when the photo
clearly shows the find and nothing it should not, such as other guests' faces.

Set `status` to `approved` or `rejected`. `reviewer_notes` is for you. The SQL
at the bottom of `schema.sql` does the same thing from the SQL editor if you
prefer.

## Importing approved sightings

```bash
npm run content:import
```

That fetches approved rows that haven't been imported yet and writes one draft
file per row to `content/inbox/`, shaped like a normal entry with `TODO` markers
on the fields the submitter couldn't know (stable ids, orientation, viewing
conditions). It then stamps `imported_at` on the row so it isn't fetched twice.
Pass `--dry-run` to see what would be written without touching the database.

From there:

1. Open the draft, fill in the `TODO` fields, and rewrite the description in the
   app's voice. Never publish the submitter's text verbatim.
2. Delete the `_submission` block at the bottom. It holds the review details
   (submission id, photo path, and the name to credit if they opted in) and the
   content build rejects unknown fields.
3. Move the file to `content/entries/<id>.json`, where `<id>` matches the `id`
   inside it.
4. Run `npm run content:build` and commit.

Approved photos of existing finds take a shorter path. The script downloads
each one to `content/inbox/photos/` and prints the `npm run content:photo`
command for it, with the entry id filled in and the credit if the sender
opted in. Replace the `--alt` placeholder with what the photo shows and run
it. That resizes the photo, strips its metadata, writes it to
`content/images/`, and fills the entry's `image` field. Commit the entry and
the image together.

`content/inbox/` is ignored by Git on purpose: drafts contain the submitter's
raw text and, if they opted in, their name, and the photos are untouched
originals.

## Abuse and privacy

- The table allows at most 5 submissions per device per hour. The device id is
  a random value generated by the app, not a hardware identifier.
- The form has a hidden field that bots tend to fill in; anything with that
  field set is dropped on the device before it is sent.
- Photos are shrunk on the device to 2048 pixels on the long side and re-encoded
  as JPEG before they are sent, so a camera photo stays well under the bucket's
  5 MB limit and park cell service has less to carry.
- Photos go to a private bucket that only your dashboard login and the service
  role key can read. A photo of a suggested find is never published. A photo
  of an existing find is published only after you have approved it and run it
  through `content:photo`, which strips every scrap of metadata first.
- Names are optional and only stored when the person ticks the credit box.

## Still there? reports

Every entry has two buttons, "Saw it today" and "Couldn't find it". On the day
a find is marked found, the line under the Found button also offers "Tell other
guests it's still there", which sends the same "seen" row. Marking a find found
sends nothing by itself: a report only goes when one of the three is tapped. The
first tap signs the install in anonymously; every tap then inserts one row into
`public.confirmations` with the entry id and the status. The server fills in
the voter id from the session, and the insert policy refuses a row that claims
any other id, so a client cannot vote under an id it chose. A client can still
sign in anonymously again, so the anonymous sign-in rate limit and CAPTCHA from
the setup steps are what keep one actor from becoming many. The table allows
at most 30 reports per voter per hour, and nobody but the service role can
read it.

The app never reads the table. Instead:

```bash
npm run confirmations:pull
```

reads the last 90 days with the service role key, keeps one vote per device
per entry (its latest, so a device that said "seen" and later "missing" counts
once, as missing), and writes `src/data/confirmations.generated.ts`. Commit
that file and ship it. The entry screen then shows "Last seen 3 weeks ago", or
"Reported missing 2 days ago" when the most recent vote says it's gone, along
with how many devices said each.

The pull also prints a status review when the votes disagree with the
content. An `Unverified` entry that at least two devices saw, with more
sightings than misses and a sighting as the newest vote, is listed under
"promote": set its `status` to `Current`. An entry expected to be there
that at least two devices couldn't find, with more misses than sightings and
a miss as the newest vote, is listed under "check": go and look, or research
whether it was removed, before changing it to `Removed`. Nothing is changed
for you; edit the entries, run `npm run content:build`, and ship them in a
content pull request of their own.

Pull before each release, or whenever you want the freshness to move. Pass
`--dry-run` to print the summary without writing. `npm run supabase:check`
verifies the table exists and that the anon key cannot read it.

## Cross-device sync

Signing in with an email address lets someone carry their progress to another
phone. Nothing about it is on until the app ships the sign-in screen; this
section is the server side.

1. Run [`sync.sql`](sync.sql) in the SQL Editor, after `schema.sql`. It
   creates `public.progress_sync`, one row per signed-in account holding that
   account's progress document, capped at 256 KB. Row-level security lets an
   account read and write only its own row. Anonymous users, which is every
   install until its owner signs in, and the plain anon key can do nothing
   there. The server sets `updated_at` on every write, so the app can tell
   that another device wrote first. It also creates
   `public.purge_account_data`, the cleanup the function in step 2 runs
   before it deletes a user. Safe to run again.

2. Deploy the delete-account function, which the app calls for in-app account
   deletion (Apple and Google both require it):

   ```bash
   supabase functions deploy delete-account
   ```

   It reads the caller's own sign-in token, refuses anonymous users, and
   calls `public.purge_account_data`, which deletes that user's "Still
   there?" reports and takes the user's id off any photos they sent. The
   photos themselves stay. Then it deletes the user. The progress row
   goes with the user because its foreign key cascades. Supabase provides the
   service role key to the function itself; nothing is set by hand.

3. Under **Authentication > Sign In / Providers > Email**, keep email sign-in
   on and use the six-digit code, not a magic link. Set the code expiry short
   (10 minutes), and change the email template to show the code.

4. Under **Authentication > SMTP Settings**, turn on custom SMTP so the codes
   come from your own sender. The built-in sender is capped at a few emails an
   hour and is only for testing. Use a dedicated API key for this project, not
   one shared with another product.

5. Under **Authentication > Rate Limits**, keep the email limit low, and keep
   CAPTCHA on under **Attack Protection**. Both stop one script from sending
   codes to strangers.

`npm run supabase:check` confirms the table exists and that the anon key
cannot read it.

## Keeping a free project awake

Supabase pauses a free-tier project that shows low database activity over
seven days. Its docs put the safe level at a few requests to the database
each day, so a single daily ping is not enough. Paused, the project fails
every "Still there?" report, suggestion, and photo until someone restores it
from the dashboard, and `npm run content:import` and
`npm run confirmations:pull` fail too. Real guests keep a project awake on
their own. Before there are any, the
[keep-alive workflow](../.github/workflows/keep-alive.yml) stands in for them
with a small request every six hours.

Set two repository secrets under **Settings > Secrets and variables >
Actions**: `SUPABASE_URL` and `SUPABASE_ANON_KEY`, the same values as in
`.env`. The job fails with a message naming them until both exist. It makes
the same request as `npm run supabase:check`, a select on the submissions
table with the anon key, and expects no rows back, so it also notices if the
queue ever becomes readable.

Upgrading to the Pro plan also stops the pausing. That makes sense once the
app has steady users, not for a beta with a handful of testers.

## Account deletion and photos

"Delete my account and synced data" removes the account, its email address,
its synced progress, and the "Still there?" reports sent under it. It does
not remove suggestions or photos: the privacy policy says those are removed
on request. What it does to photos is take the account's id off them.

That step exists because Storage records who uploaded each file. A photo sent
while the phone held a session, whether an anonymous one from a "Still
there?" report or a signed-in one, carries that user's id in the `owner` and
`owner_id` columns of `storage.objects`. A phone that signs in with a new
email address keeps its id, so photos it sent before signing in belong to the
account too. Supabase's documentation says a user who owns Storage objects
cannot be deleted. Storage's own migrations dropped the database rule behind
that in 2023, and on a project where it is gone the delete goes through and
the photo's record keeps the id of an account that no longer exists. Neither
outcome is acceptable, so the delete-account function works in two steps:

1. It calls `public.purge_account_data` from [`sync.sql`](sync.sql). In one
   transaction that sets both owner columns to null on the user's files in
   `submission-photos` and deletes the user's rows in `confirmations`. It
   deletes no file and no `storage.objects` row.
2. It deletes the user. The progress row goes with it.

Each step can be repeated without harm. A guest whose first try failed part
way can tap the button again, and the second try finishes the job.

A photo sent with no session at all has no owner and is left as it is. The
photo's path and its `submissions` row hold the random install id, not the
account id, and deleting an account does not change them.

### Updating a project that already has Sync

Do both steps, in this order. The function calls the SQL, so deploying first
would make every deletion fail until the SQL is in place.

1. Open **SQL Editor**, paste the contents of [`sync.sql`](sync.sql), and run
   it. It is safe to run again.
2. Deploy the function:

   ```bash
   supabase functions deploy delete-account
   ```

Then run `npm run supabase:check`. It confirms `purge_account_data` exists
and refuses the anon key. If the service role key is set, it also runs the
function the way the Edge Function does, for an id that belongs to nobody,
which changes nothing but proves the service role is allowed to run it. It
cannot tell whether the function is deployed or which version is. The test
below does that.

### Testing deletion end to end

Run this once after the update above, and again before each store
submission. Use a test phone and a spare email address. The steps set up the
case that needs the cleanup: an account with a report and a photo to its name.

1. On a fresh install, open any entry and tap "Saw it today". That signs the
   phone in anonymously and sends one report.
2. On an entry, tap "Got a photo of this one?" and send any picture.
3. Open Settings, "Sync across devices", and sign in with the spare address
   and the emailed code. Tap "Sync now" once.
4. In the dashboard, open **Authentication > Users**, find the address, and
   copy the user's id.
5. In the **SQL Editor**, look at what the account holds. Expect one photo
   with both owner columns filled, one report, and one progress row. Note the
   photo's `name`.

   ```sql
   select name, owner, owner_id from storage.objects
   where bucket_id = 'submission-photos' and owner_id = '<user id>';

   select count(*) from public.confirmations where device_id = '<user id>';

   select count(*) from public.progress_sync where user_id = '<user id>';
   ```

6. In the app, tap "Delete my account and synced data" and confirm. The app
   should say "Account deleted".
7. Check the result. The user is gone from **Authentication > Users**. All
   three queries above now come back empty or zero. The photo is still under
   **Storage > submission-photos**, its `submissions` row is untouched, and
   its record has no owner:

   ```sql
   select name, owner, owner_id from storage.objects
   where bucket_id = 'submission-photos' and name = '<name from step 5>';
   ```

8. Open **Edge Functions > delete-account > Logs**. A delete that worked
   leaves one line like
   `{"fn":"delete-account","step":"done","photos_released":1,"reports_deleted":1}`.

Afterwards, delete the test photo in **Storage** and remove its `submissions`
row, so the review queue stays clean.

If the delete fails, the app says "Couldn't delete the account. Check your
connection and try again." whatever the cause. The cause is in the function's
logs: filter them to the Error level and read the `step` in the newest line.

- `purge_account_data` with code `PGRST202`: the SQL function is missing.
  Run `sync.sql`.
- `purge_account_data` with code `42501`: the service role was refused, and
  the message says where. What to do depends on what it names:
  - "permission denied for function purge_account_data" or "permission
    denied for table confirmations": run `sync.sql` again. It grants both.
  - "permission denied for table objects", or a message that says to use the
    Storage API: running `sync.sql` again changes nothing, because it grants
    nothing on `storage.objects`. That table belongs to Supabase Storage, and
    this means Storage no longer lets the service role clear the owner
    columns the way the function does. Every in-app deletion fails until the
    function in `sync.sql` is changed to suit. `npm run supabase:check` with
    the service role key set runs the same statements and should show the
    same message. This read-only query tells the two causes apart: `false`
    means the service role's right to update the table has been taken away,
    `true` means something newer in Storage is refusing the update.

    ```sql
    select has_table_privilege('service_role', 'storage.objects', 'update');
    ```

    For a request that cannot wait, try the by-hand steps below. The SQL
    Editor runs as a different database role, which may still be allowed.
- `delete_user`: Supabase Auth could not delete the user. For a database
  problem the line only says "Database error deleting user". The real error
  is under **Logs > Auth** at the same time.
- `get_user`: the sign-in token was not accepted. A status of 0, or of 500
  or higher, means Supabase Auth could not be reached, not that the token
  was bad.
- `create_client`: the function could not build its Supabase client.

Two results leave nothing at the Error level. Both point at the deploy, not
the SQL, and the likely slip right after the update above is that the SQL
was run and the deploy was not.

- The app says "Account deleted", but in step 7 the photo still has its
  owner columns filled, or in step 8 there is no "done" line: the old
  version of the function is still deployed. It deleted the user without
  releasing the photo first, and it wrote nothing to the logs. Run
  `supabase functions deploy delete-account` again. The test account is
  already gone, so clear what it left behind with
  `select public.purge_account_data('<user id>');` and the id from step 4,
  then repeat the test with a new account.
- The app fails and the logs hold no line for it at all: the request most
  likely never reached this version of the function. Check that
  `delete-account` is listed under **Edge Functions**, then deploy it
  again. The old version wrote nothing to the logs when it failed either, so
  an old deploy and a missing one look the same from here.

The lines never hold the sign-in token, the email address, or the user id,
so match a line to a test by its time.

To see which of the two outcomes described above the project had before this
change, run this read-only query. If it lists `objects_owner_fkey`, the old
rule is still there and deleting a user who owned a photo was failing. If it
lists only the bucket key, the delete went through and left the id behind.

```sql
select conname, pg_get_constraintdef(oid) from pg_constraint
where conrelid = 'storage.objects'::regclass and contype = 'f';
```

### Deleting an account on request, by hand

For a request that reaches you by email and not through the app. Act only on
one sent from the account's own address, which is the only proof the account
is theirs. The steps use the same SQL function as the app, in the same order.

1. Under **Authentication > Users**, find the user by that address and copy
   its id.
2. Only if they also asked for their photos to be removed: list them now.
   The next step removes the only record of which photos the account sent.

   ```sql
   select name from storage.objects
   where bucket_id = 'submission-photos' and owner_id = '<user id>';
   ```

   Each `name` is the `photo_path` of a row in `submissions`. Delete those
   files under **Storage > submission-photos** and their rows by hand. The
   list holds only photos sent while the phone was signed in under this id.
3. In the **SQL Editor**, run the cleanup. It answers with how many photos it
   released and how many reports it deleted, and it is safe to run again.

   ```sql
   select public.purge_account_data('<user id>');
   ```

4. Back under **Authentication > Users**, delete the user. The progress row
   goes with it.

If the address is not in the users list, the guest may have typed it on the
Sync screen and never entered the code. It is then not an account. Supabase
Auth keeps an unconfirmed address in the `email_change` column of the phone's
anonymous user, and the users list may not show it. Look for it from the
**SQL Editor**:

```sql
select id, is_anonymous, email_change_sent_at from auth.users
where lower(email_change) = lower('<address>');
```

Act only on rows where `is_anonymous` is true. For each of those, run steps 3
and 4 with its id. Deleting that anonymous user is what removes the address.
It also removes the reports that phone sent under the anonymous id. If
nothing comes back, the project holds no account and no pending sign-in for
the address.

A row where `is_anonymous` is false is a different thing: a real account,
signed in under another address, with a change to this address waiting to be
confirmed. Do not run the steps on it. That would delete another person's
account and synced progress on the word of someone who has not shown the
account is theirs. Stop and look closer at how the row came about first.

The same limit applies after a deletion made in the app: once an account is
gone, nothing on the server says which photos it sent. A later request to
remove them has to be matched from what the guest can tell you about the
photos.
