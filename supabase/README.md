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

   The anon key is made to ship in the app. On its own it can insert a pending
   submission, upload a photo, and ask Supabase Auth to start a sign-in: an
   anonymous one for "Still there?" reports, or an emailed code for Sync. It
   cannot read any table or the photo bucket. Once signed in, a phone can add
   "Still there?" rows under its own id, and an email account can read and
   write its own row of synced progress and ask for its own deletion. Because
   the key can ask for sign-in emails, the rate limits in the steps below
   matter.

   If the project was set up before photos of existing finds existed, run
   `schema.sql` again. It adds the `for_entry_id` column and is safe to re-run.
   Until you do, the app says "This project cannot take photos of existing
   finds yet. Its database needs the latest schema." when someone sends one.

4. Turn on anonymous sign-ins under **Authentication > Sign In / Providers >
   Anonymous**. "Still there?" reports use them so every report is tied to an
   id the server issued, not one the client picked. No email, password, or
   personal detail is involved at this point. If the guest later signs in for
   Sync with a new email address, that address is attached to this same id,
   so their earlier reports then sit under an account with an email address.
   Then bound how many identities one actor can mint: lower the anonymous
   sign-in limit under **Authentication > Rate Limits**. That limit is the
   only thing in the way today. It slows down someone with a script who wants
   a freshness label to read their way; it does not stop them.

   Leave CAPTCHA off under **Authentication > Attack Protection**. The app
   has no CAPTCHA step, so with it on Supabase refuses the sign-in requests
   the app makes: a phone's first "Still there?" report and Sync sign-in fail
   in every build already installed, and `npm run supabase:check` fails at
   its anonymous sign-in test. Turning it on has to wait until every build
   still in use sends a CAPTCHA answer, so plan that switch on its own.

5. Run `npm run supabase:check`. It confirms both tables exist, that the anon
   key cannot read them, that anonymous sign-ins are on (this creates one
   throwaway anonymous user), and (if the service role key is set) that the
   photo bucket is private. It sends no content. It also looks for the sync
   table, so it reports a failure there until `sync.sql` from
   [Cross-device sync](#cross-device-sync) has been run.

6. For device builds, add the same two variables to your EAS project
   environment (`eas env:create`, or the Environment variables page on
   expo.dev), otherwise the built app will say suggestions, reports, and Sync
   aren't set up. With them, all three are on. There is no separate switch
   for Sync, so finish [Cross-device sync](#cross-device-sync) below before a
   build with these variables reaches testers or a store.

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

Rejecting a row only changes its status, and nothing deletes the row or its
photo for you. The privacy policy tells guests that nothing is deleted
automatically and that they can ask for a submission to be removed, so clear
rejected ones out by hand:

1. Copy the row's `photo_path`, if it has one. It reads
   `<install id>/<file name>`.
2. Open **Storage > submission-photos**, open the folder named with that
   install id, select the file, and delete it.
3. Delete the row, in the Table Editor or from the SQL Editor:

   ```sql
   delete from public.submissions where id = '<id>';
   ```

Do the same when someone emails asking for a submission to be removed, and
delete any copy already imported into `content/inbox/`. Deleting an account
in the app does not remove submissions. The `submissions` table holds no
account id, but a photo sent while the phone held a server session is recorded
in Storage with that session's user id as its owner, so a photo can be tied to
an account even though its row is not.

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
  5 MB limit and park cell service has less to carry. If the shrink step
  fails, the file from the photo picker is sent as it is, unchanged, so treat
  every file in the bucket as an untouched original.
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
first tap signs the install in anonymously, unless the phone already has a
session, which includes a guest signed in for Sync. Every tap then inserts one
row into `public.confirmations` with the entry id, the status, the app
version, and the platform. The server fills in the voter id from the session:
the anonymous id or, for a guest signed in to Sync, their account id. The
insert policy refuses a row that claims any other id, so a client cannot vote
under an id it chose. A client can still sign in anonymously again, so the
anonymous sign-in rate limit from the setup steps is the only thing that
limits how many voters one actor can become. The table allows at most 30
reports per voter per hour, and nobody but the service role can read it.

Reports are anonymous only until the guest uses Sync. Signing in with a new
email address keeps the phone's id, so the reports it already sent, and later
ones, sit under an account that has an email address. A phone that signs in
to an account that already existed switches to that account's id, and its
earlier reports stay under the old anonymous id.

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

The pull deletes nothing. Every report stays in the table as its own row,
with its voter id, the app version, and the platform, and the 90 days only
limits what the pull reads. A row leaves the table when you delete it by
hand, or when a guest deletes their account in the app, which removes the
reports sent under that account. Whatever the privacy policy says about how
long reports are kept has to match that.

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
phone. The sign-in screen is in the app now, under Settings, "Sync across
devices", and it is live in any build that has `SUPABASE_URL` and
`SUPABASE_ANON_KEY`. There is no separate switch. This section is the server
side. Finish every step below before a build with those variables reaches
testers or a store, or "Send code" and "Delete my account and synced data"
fail for a guest or a store reviewer. Sync also means the app collects an
email address, so `docs/privacy.html`, the App Privacy answers, and the Play
Data safety form have to say so in the same release.

1. Run [`sync.sql`](sync.sql) in the SQL Editor, after `schema.sql`. It
   creates `public.progress_sync`, one row per signed-in account holding that
   account's progress document, capped at 256 KB. Row-level security lets an
   account read and write only its own row. Anonymous users, which is every
   install until its owner signs in, and the plain anon key can do nothing
   there. The server sets `updated_at` on every write, so the app can tell
   that another device wrote first. Safe to run again.

2. Deploy the delete-account function, which the app calls for in-app account
   deletion (Apple and Google both require it):

   ```bash
   supabase functions deploy delete-account
   ```

   It reads the caller's own sign-in token, refuses anonymous users, deletes
   that user's "Still there?" reports, then deletes the user. The progress row
   goes with the user because its foreign key cascades. Supabase provides the
   service role key to the function itself; nothing is set by hand.

   `npm run supabase:check` does not test the function, and until it is
   deployed the button only answers "Couldn't delete the account. Check your
   connection and try again." So check it before every store submission.
   Confirm `delete-account` is listed under **Edge Functions** in the
   dashboard. Then sign in on a test phone with a spare address, send one
   "Still there?" report, and tap "Delete my account and synced data". The
   user should be gone from **Authentication > Users**, and so should its row
   in `progress_sync` and its rows in `confirmations`.

   Deleting removes the account, its email address, the synced copy, and the
   reports sent under that account. It leaves suggestions and photos, which
   are filed under the random install id and not the account; anything
   already on a phone; and reports a phone sent before it joined an account
   that already existed, which sit under that phone's earlier anonymous id.

   A guest can also ask for deletion without the app, from
   https://nmswainston.github.io/three-little-circles/delete-account.html.
   Handle that request by hand, and act only on one sent from the account's
   own email address: that page tells guests to write from it, and it is the
   only proof the account is theirs. Find the user by that address under
   **Authentication > Users** and copy its id, delete its reports from the
   SQL Editor with the statement below, then go back to
   **Authentication > Users** and delete the user. The progress row goes with
   the user.

   ```sql
   delete from public.confirmations where device_id = '<user id>';
   ```

3. Under **Authentication > Sign In / Providers > Email**, keep email sign-in
   on and keep **Confirm email** on. With it off, Supabase attaches a new
   address to the account at once, with no proof the guest owns it, and sends
   no code. Then make two settings match what the app tells guests: a code
   six digits long, and **Email OTP expiration** of 600 seconds. The app
   accepts exactly six digits and says the code "works for ten minutes", so
   neither number is a suggestion.

   On the email templates page, change two templates to show the code
   (`{{ .Token }}`) and no link: **Change email address**, which a first-time
   sign-in uses, and **Magic link or OTP**, which a returning sign-in uses.
   If only one is changed, the other kind of sign-in gets a link and the
   guest has no code to type.

4. Under **Authentication > SMTP Settings**, turn on custom SMTP so the codes
   come from your own sender. The built-in sender is capped at a few emails an
   hour and is only for testing. Use a dedicated API key for this project, not
   one shared with another product.

   Whichever email delivery service you plug in becomes a second company that
   handles guests' email addresses. It receives each address and code, and it
   keeps its own delivery logs, which deleting an account in the app does not
   clear. Name it in `docs/privacy.html` next to Supabase, and in the App
   Privacy answers and the Play Data safety form, before a build with Sync
   ships. In that service's own settings, switch off open tracking and click
   tracking: the privacy policy says there is no tracking, and Supabase's
   documentation warns that link tracking breaks the links in its emails.

5. Under **Authentication > Rate Limits**, keep the email limit low. Today
   that limit is the only thing that stops one script from sending codes to
   strangers. Leave CAPTCHA off under **Attack Protection**, for the reason
   in step 4 of the one-time setup: the app sends no CAPTCHA answer, so
   turning it on breaks reports and Sync sign-in in every installed build.

`npm run supabase:check` confirms the table exists and that the anon key
cannot read it. It does not check the function, the email settings, or the
templates. Before each store build, run a full sign-in on a phone twice: once
with an address that is new to the project, and once more with the same
address after signing out, so both kinds of email are seen to carry a code.

## Keeping a free project awake

Supabase pauses a free-tier project that shows low database activity over
seven days. Its docs put the safe level at a few requests to the database
each day, so a single daily ping is not enough. Paused, the project fails
every "Still there?" report, suggestion, photo, sign-in, and sync until
someone restores it from the dashboard, and `npm run content:import` and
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
