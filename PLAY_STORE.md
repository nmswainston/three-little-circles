# Google Play

The Android counterpart to [TESTFLIGHT.md](TESTFLIGHT.md): the readiness
checklist, then paste-ready text and answers for the Play Console forms.

---

## Before the first build

**Already handled in the repo**

- Package `com.nmswainston.threelittlecircles`, version `1.0.0`, and EAS
  remote version codes that increment on every production build.
- Adaptive icon with a monochrome layer for themed icons, plus light and dark
  splash images.
- Only the permissions the app uses, as far as the checkout shows. Location
  (fine and coarse, foreground only), camera, internet, vibrate for haptics,
  and network state and Wi-Fi state, which the network status library
  declares for the offline check. Storage read and write are capped at
  Android 12, and on Android 13 and later the image picker uses the
  system photo picker, so the manifest never asks for `READ_MEDIA_IMAGES` and
  Play will not ask for a photo permissions declaration. Microphone and "draw
  over other apps" are removed in `app.config.js`. No background location and
  no foreground service. This list comes from the app's config and the
  libraries in the checkout. One library cannot be read that way: the
  purchases library (`react-native-purchases`) is compiled into every build,
  even while the one-time unlock is off, and its Android parts are only
  pulled in when a build is made. It may add Google's billing permission and
  the advertising id permission. Read the real list in a built bundle before
  you answer the Advertising ID question under App content, then bring this
  bullet in line with what you saw.
- `eas submit` sends production builds to the internal testing track as a
  draft (`eas.json`), which is what Play requires while the app has never been
  reviewed.
- The privacy policy at
  https://nmswainston.github.io/three-little-circles/privacy.html. Before
  you submit, the live page must be the version that covers Sync, as
  [TESTFLIGHT.md](TESTFLIGHT.md) says.
- The page that says how to delete an account without the app, at
  https://nmswainston.github.io/three-little-circles/delete-account.html.
  Confirm it is live too. Google asks for its address in the Data safety
  form (check against the live form).

**Do once, as the account owner**

1. A Google Play developer account. The $25 fee is one-time, and identity
   verification can take a few days. A personal account needs a closed test
   before production (step 7). An organization account skips that, but it
   needs a registered business and a D-U-N-S number.
2. Create the app in Play Console: name "Three Little Circles", app (not
   game), free. The package name is fixed by the first upload.

   Pricing is settled: the app is a free download, and a one-time in-app
   unlock comes after the beta. Free is the right choice on this form even
   though the app will earn money, because Google Play never lets a free app
   become paid; charging later has to happen inside the app. Before the unlock
   ships, set up a payments profile in Play Console, create the one-time
   product under Monetize, and update the content rating answer on purchases
   (see App content below).
3. EAS environment variables for `production`, as in
   [TESTFLIGHT.md](TESTFLIGHT.md). Android also needs
   `GOOGLE_MAPS_ANDROID_API_KEY` or the Map tab is a grey box. The two
   Supabase variables switch on Sync and its email sign-in as well as
   reports and suggestions, so the server side of Sync has to be set up
   first, as the same file says.
4. Build and upload the first release **by hand**. Google's API cannot create
   an app's first release, so `eas submit` only works from the second one on.

   ```bash
   eas build --profile production --platform android
   ```

   Download the `.aab` from the build page and upload it in Play Console under
   Testing, Internal testing, Create new release. Accept Play App Signing when
   asked.
5. Restrict the Maps key. In Play Console under Setup, App signing, copy the
   **app signing key** SHA-1 and add it to the key's Android restrictions in
   Google Cloud, next to the upload key SHA-1 from `eas credentials`. Skip this
   and the map is grey in every copy installed from Play.
6. For later releases, let EAS submit. In Google Cloud create a service
   account, download its JSON key, and invite its email in Play Console under
   Users and permissions with release rights for this app. Then
   `eas credentials`, Android, production, Google Service Account, and upload
   the key there so it never sits in the repo. After that:

   ```bash
   eas build --profile production --platform android --auto-submit
   ```

7. Closed test. Create a closed testing track, add at least 12 testers by
   email or Google Group, and keep at least 12 of them opted in for 14 days in
   a row. Then Play Console offers "Apply for production", which asks a few
   questions about the test. Internal testing does not count toward the 14
   days.

---

## Store listing

*Play Console: Grow users, Store presence, Main store listing.*

**App name** (30 max)

Three Little Circles

**Short description** (80 max)

Field notes for finding Hidden Mickeys: the scene, the spot, and the angle.

**Full description** (4000 max)

Three Little Circles is a field guide for finding Hidden Mickeys and the other
details the people who built the parks tucked into murals, props, and
architecture.

Most guides give you a one-line hint, which is not much help when you are
standing in a queue looking at an actual wall. Every entry here is a structured
field note instead: the scene to find first, the exact spot inside it, the
angle to look from, the lighting and crowding to expect, and one best tip. Each
entry carries a confidence rating, so you know which sightings are well
established and which still need a second pair of eyes.

What you get:

- More than 700 Hidden Mickeys and other hidden details across Magic Kingdom,
  EPCOT, Disney's Hollywood Studios, Disney's Animal Kingdom, Disney Springs,
  the Walt Disney World resorts, Disneyland Park, Disney California Adventure,
  the Disneyland Resort hotels, and Downtown Disney.
- Facts about the parks and their attractions, shown alongside the finds.
- Hints one step at a time, if you would rather hunt than be told.
- A park map with the finds closest to where you are standing.
- Progress for every park, and badges to earn along the way.
- "Still there?" reports, so everyone can see when a find was last seen.
- Suggest a find you spotted that is not in the guide yet.

No account needed. Your progress is saved on your phone, with a text backup
you can export and import. If you use more than one phone, an optional sign-in
with an email code keeps your finds and badges on all of them. Signing in
saves your email address and a copy of your progress to your account, and you
can delete the account in the app. No ads, no analytics, no tracking.

Three Little Circles is an independent fan project. It is not affiliated with,
endorsed by, or sponsored by The Walt Disney Company or any other theme park
operator. Park and attraction names are used only to say where each find is.

*(The count is rounded down so it stays true between releases. Raise it when
`npm run content:check` reports the next hundred.)*

**Graphics**

| Asset | Size | Notes |
| --- | --- | --- |
| App icon | 512 x 512 PNG | Export from `assets/icon.png` |
| Feature graphic | 1024 x 500 PNG or JPG | Required. The app's own art only, no park logos |
| Phone screenshots | 2 to 8, 16:9 or 9:16 | Take from a real Android build, not the web build in `docs/screenshots` |

Keep park logos, characters, and official artwork out of every image, the same
as in the app.

**Categorization and contact**

| Field | Value |
| --- | --- |
| App category | Travel & Local |
| Tags | Travel guide, Theme parks |
| Email | Shown publicly on the listing. Use an address you are happy to publish |
| Website | https://github.com/nmswainston/three-little-circles |
| Privacy policy | https://nmswainston.github.io/three-little-circles/privacy.html |

---

## App content

*Play Console: Policy, App content. Every item must be complete before any
release goes out, including internal testing.*

**Privacy policy:** the URL above.

**Ads:** No, the app does not contain ads.

**App access:** All or some functionality is restricted (check the option
label against the live form). Paste-ready instructions for the reviewer:

The guide itself needs no login. Every part of the guide works straight after
launch. One optional feature, Sync, sits behind a sign-in. To find it, open
Profile, tap the gear, then tap "Sync across devices". It uses an email
address and a six digit code sent to that address. There is no password.
Account deletion is on the same screen: tap "Delete my account and synced
data". It removes the account, the email address, the saved copy of finds and
badges, and the "Still there?" reports sent under that account. Finds already
on a phone stay on that phone.

**Owner decision needed: how a reviewer signs in.** This paragraph is for
you, not for Google. Do not paste it. Google asks for sign-in details that
work every time and do not depend on a one-time code (check against the live
form). The only sign-in here is a one-time code sent by email, so there is no
password to hand over. The options:

- A demo account on an email address whose mailbox you control, with the
  code supplied to the reviewer on request. A code is short-lived (the app
  says ten minutes), so this only works if you can answer quickly.
- A review-only fixed code, if the server supports one. Nothing in this
  repository sets one up.

A reviewer can also sign in with any address they can read, since a new
address makes a new account. Whether Google accepts that by itself is store
policy, so check against the live form. Once you have decided, add one
sentence to the instructions above saying how the reviewer gets in. Until
then they are true as written, but they do not give the reviewer a way in.

**Content rating:** fill in the questionnaire as a Reference, News, or
Educational app. Answer no to violence, sexuality, language, controlled
substances, gambling, and purchases (switch purchases to yes in the release
that adds the one-time unlock). For "Can users interact or exchange
content?" answer no: suggestions go to a private review queue and nobody else
sees them unless they are published as content. The app shares no location
with other users. Expect Everyone or the local equivalent.

**Target audience:** 13 and older, matching the privacy policy. When asked
whether the app could unintentionally appeal to children, answer no. It is a
text guide with no characters or games.

**News app:** No. **Health apps:** None. **Financial features:** None.
**Government app:** No.

**Advertising ID:** Verify in the merged Android manifest of a real build
before answering. The app's own code does not use the advertising id, and the
app has no ads or analytics library. But the purchases library
(`react-native-purchases`) is compiled into every build, even while the
one-time unlock is switched off, and a library's manifest is merged into the
app's when the build is made. Upload a production `.aab` to a draft internal
testing release (you do not need to roll it out), open it in App bundle
explorer, and look for
`com.google.android.gms.permission.AD_ID` in its permissions. If it is not
there, answer No. If it is there, No will not match the bundle. Decide then
whether to block the permission in `app.config.js`, which is a native change
and needs a new build, or to answer Yes (check against the live form). Write
the date and what you saw here once you have checked.

**Data safety**

Google, like Apple, only counts data that leaves the phone. Location is read
on the device to place you on the map, sort finds by distance, and name the
land you are in on the Parks screen. App code never sends it, so it is **not
collected** by us. One thing to check first: on Android the map background is
drawn by Google's Maps SDK, and Google's form also counts what the libraries
in an app collect. Read Google's Data safety guidance for the Maps SDK for
Android and check against the live form before relying on this answer.

Overview questions:

| Question | Answer |
| --- | --- |
| Does the app collect or share any required user data types? | Yes |
| Is all collected data encrypted in transit? | Yes (HTTPS to Supabase, and to Expo for the update check) |
| Which account creation methods does the app support? | An email address and a one-time code. The optional Sync feature makes an account from an email address and a six digit code sent to it, with no password. The guide itself needs no account. Check the option label against the live form: "Username and other authentication" looks like the nearest fit, but that is a reading of the form, not something this repository shows |
| Delete account URL | https://nmswainston.github.io/three-little-circles/delete-account.html. Check against the live form for where this field sits and what the page must say |
| Can users request that their data be deleted? | Yes. In the app: Profile, gear, Settings, "Sync across devices", then "Delete my account and synced data". Without the app: the delete account page above. Deleting the account does not remove suggestions or photos someone sent. Those are removed on request by email, as the privacy policy says |

Data types collected. For every one: collected, not shared, not processed
ephemerally, and used for **App functionality**. On sharing: Supabase stores
the data on our behalf, and the email delivery service set up in Supabase
sends the sign-in code on our behalf. Google does not count a service
provider as sharing (check against the live form).

Each type is optional, with one exception. The person chooses to send a
suggestion or a report, and chooses to sign in to Sync. After sign-in the
synced progress is sent with no further tap: when the app opens, when it
comes back to the front, and a few seconds after progress changes, until the
person signs out or deletes the account. The exception is the update check
id in the last row, which is sent each time the app opens.

One more request runs by itself. Once a phone has sent a report or signed in,
the app renews its session with Supabase while it is open. That request
carries the id the phone already has and no new type of data, and it only
starts after the person's own choice, so it is not counted as a second
exception here (check against the live form).

Tick **Account management** as well for Email address and User IDs, since
they are what make the account, sign the person in, and let them delete it.
Tick **Fraud prevention, security, and compliance** as well for Device or
other IDs, since the ids also limit spam.

| Category | Type | What it is |
| --- | --- | --- |
| Personal info | Name | Only if the person types one and ticks the credit box on a suggestion |
| Personal info | Email address | Only if the person types it on the Sync screen to sign in. Used to send the six digit sign-in code and to find their account |
| Personal info | User IDs | The account id of a signed-in person. Their synced progress and their "Still there?" reports are stored under it |
| Photos and videos | Photos | The photo attached to a suggestion, or sent for a find already in the guide |
| App activity | Other user-generated content | The suggestion text and choices, and each "Still there?" answer |
| App activity | App interactions | For a signed-in person only, the synced copy of their progress: which finds they marked and unmarked and when, the badges they earned and which they have viewed, and a record of their own "Still there?" reports. "Other actions" and "Other user-generated content" are the other candidates, so check against the live form |
| Device or other IDs | Device or other IDs | The random install id sent with suggestions, and the id the server issues for "Still there?" reports before someone signs in. After sign-in with a new email address that id is the account id, declared above under User IDs. Also the random install id that Expo's update service makes, sent with the app version, platform, and channel each time the app opens. Whether Google counts that one as collected is store policy, so check against the live form |

Nothing is used for analytics, advertising, or personalization. In a version
that offers the one-time unlock, this table gains a purchase history row, the
same as the Apple answers (check against the live form).

---

## Release notes

*Play Console: the release's "Release notes" box. 500 characters per
language. Rewrite for each release.*

First release. A field guide to more than 700 Hidden Mickeys and other hidden
details, with step-by-step hints, a park map, badges, and "Still there?"
reports. Optional Sync keeps your finds and badges on more than one phone:
sign in with your email address and a code we email you. Signing in saves
your email address and a copy of your progress to your account. The privacy
policy has the details.

*(The privacy policy promises that a change to what is collected is noted in
the release notes. Sync is such a change, so keep the Sync sentences in the
notes for the first release that carries it, on both stores.)*
