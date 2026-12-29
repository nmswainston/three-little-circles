# TestFlight

The readiness checklist, then paste-ready text for the App Store Connect fields.
Each field's limit is 4000 characters. All of these fit, but What to Test is
close to the limit, so count it again whenever you add to it.

---

## Before the first build

What is already in place, and the steps that only the account owner can do.
The app config answers the questions Apple asks at upload, so none of these
should surprise you at submit time.

**Already handled in the repo**

- Bundle id `com.nmswainston.threelittlecircles`, version `1.0.0`, and EAS
  remote build numbers that increment on every production build.
- Export compliance answered in the build (`ITSAppUsesNonExemptEncryption`
  is false; the app only uses HTTPS), so App Store Connect will not ask.
- Permission strings for location while in use, photo library, and camera,
  each saying why. The "Always" location, motion activity, and microphone
  strings that the Expo plugins add by default are switched off, so the
  Info.plist declares only what the app requests.
- A 1024 px App Store icon with no transparency, which is what the upload
  validator checks, plus adaptive icons and light and dark splash images.
- The privacy policy page in `docs/privacy.html`. This one is only handled
  once the live page is the version that covers Sync: the email address, the
  copy of finds, badges, and "Still there?" reports saved to an account, and
  how to delete the account. That version also names both places the app
  asks for location, says the map background comes from Apple or Google, and
  describes the one-time unlock only for versions that offer it. Read the
  page against the App Privacy answers below before each submission. The
  two have to agree.
- Expo SDK 57 ships the privacy manifest entries for the libraries in use,
  and the app itself calls none of Apple's required-reason APIs directly.

**Do once, before `eas build`**

1. Apple Developer Program membership active, and an app record in App Store
   Connect for the bundle id above. Check the name "Three Little Circles" is
   available when you create the record.
2. EAS environment variables, since `.env` never leaves your machine. Set
   them for `production`, `preview`, and `development`:
   `SUPABASE_URL` and `SUPABASE_ANON_KEY` (plain text; the anon key is public
   by design), `GOOGLE_MAPS_ANDROID_API_KEY` (sensitive; Android only), and
   `EXPO_PUBLIC_FEEDBACK_EMAIL` (plain text; it is bundled into the app, so
   use an address you are happy for testers to see). Without the first two,
   the build ships with reports, suggestions, and Sync switched off. With
   them, Sync and its email sign-in are live in that build. Sync has no
   switch of its own, so the store answers below have to cover accounts.
   Without the last, Settings has no "Send feedback" button, since a button
   that goes nowhere is worse than none. Each profile in `eas.json` names
   the environment it loads,
   and the development client bakes the Android map key in at build time, so
   the README's dev-build workflow needs the `development` set as well.
3. The server side of Sync, as in `supabase/README.md` under Cross-device
   sync: the `progress_sync` table, the `delete-account` function, email
   sign-in with a six digit code, and a sender for the code email. A
   reviewer has to be able to sign in and to delete the account, so try both
   on a real build before you submit. Leave CAPTCHA off in the Supabase
   dashboard, even if `supabase/README.md` still says to turn it on. The app
   has no CAPTCHA step, so turning it on breaks the first "Still there?"
   report from a phone and the email code sign-in in builds already shipped.
4. Confirm the privacy policy is live: open
   https://nmswainston.github.io/three-little-circles/privacy.html in a
   browser and expect the page, not a 404. Do the same for
   https://nmswainston.github.io/three-little-circles/delete-account.html,
   the page that says how to delete an account without the app. GitHub
   Pages must be serving the `docs/` folder from `main`.
5. Run `npm run check` on `main`.

**Build and upload**

```bash
eas build --profile production --platform ios
eas submit --platform ios --latest
```

Then in App Store Connect, under TestFlight: fill Test Information with the
Beta App Description and the fields below, add yourself and any internal
testers (no review needed, up to 100 App Store Connect users), and for
friends outside the team create an external group, which triggers Beta App
Review. Paste the review notes below when it asks.

**Decide before the App Store listing, not before TestFlight**

- Pricing is settled: free download, with a one-time in-app unlock after the
  beta. Before the unlock ships, sign the Paid Apps agreement and fill in tax
  and banking under Business in App Store Connect, apply for the App Store
  Small Business Program (15% commission instead of 30%), create the
  non-consumable in-app purchase, and add a "Restore purchases" button, which
  App Review checks for. The App Privacy answers gain Purchases (Purchase
  History) in that release.

- iPad. `supportsTablet` is off for 1.0, so the store listing needs iPhone
  screenshots only, and an iPad installs the app in iPhone compatibility
  mode. Apple lets an update add iPad support later but never remove it, so
  this is the reversible choice. Turn it back on in `app.config.js` once the
  layout is more than phone-shaped and 13-inch iPad screenshots exist.
  TestFlight does not care either way.
- Home screen name. "Three Little Circles" is longer than iOS shows under an
  icon, so it will be cut short on the home screen. A shorter
  `CFBundleDisplayName` is a branding call, not a technical one.
- App Privacy answers. Apple only counts data that leaves the phone for us
  or a service we use. Location is "not collected". It is read on the
  device to place you on the map, sort finds by distance, and name the land
  you are in on the Parks screen, and app code never sends it anywhere. The
  map background is loaded from Apple on an iPhone, and from Google on
  Android, when the Map opens. That is a request to the map provider, not
  data we receive. Whether it changes this answer rests on Apple's
  definitions, so check against the live form.

  Progress depends on Sync. For a guest who never signs in it stays on the
  phone and is "not collected". An iPhone backup carries it, but that backup
  goes to the guest's own iCloud or computer, where we cannot read it. For a
  guest who signs in (Profile, gear, Settings, "Sync across devices"), a
  copy is saved to their account on the server, so it is collected and has
  to be declared.

  What the app sends, all of it for app functionality and none of it for
  tracking:
  - Contact Info, Email Address: only if the person types it on the Sync
    screen to sign in. It is used to send the six digit sign-in code and to
    find their account, and it is kept with the account until the account
    is deleted. The address goes to the server when they tap "Send code",
    before the code is checked. What the server keeps of an address that
    is never confirmed is not something this repository shows, and the
    in-app delete only works for a signed-in account, so never say the
    address is kept only once it is confirmed.
  - Contact Info, Name: only if the person types one and ticks the credit
    box on a suggestion.
  - User Content, Photos and Other User Content: the suggestion itself
    (park, land, attraction, title, where to look, difficulty, location
    type, and the attached photo), and a "Still there?" report (the entry
    and a seen or missing answer). A report is something the person chooses
    to send, so it counts as content rather than Product Interaction, the
    Usage Data type for taps and scrolling an app records on its own.
  - The synced copy of progress, for a signed-in person only: which finds
    they marked and unmarked and when, the badges they earned and which
    they have viewed, and a record of their own "Still there?" reports.
    Once someone is signed in it is sent with no further tap: when the app
    opens, when it comes back to the front, and a few seconds after
    progress changes. Declare it under User Content, Other User Content,
    which is already ticked for suggestions and reports. Usage Data,
    Product Interaction is the other candidate, since this copy is sent
    without a tap. Which type fits is Apple's call, so check against the
    live form.
  - Identifiers, User ID: the id the server issues for "Still there?"
    reports. It starts out anonymous. If the person signs in to Sync with a
    new email address it becomes their account id. Reports the phone
    already sent, and later ones, then sit under an account that has an
    email address, and the synced progress is stored under it too. Once a
    phone has this id, the app renews its session with the server by
    itself while it is open. That request carries the same id and no new
    type of data.
  - Identifiers, Device ID: the random install id sent with each
    suggestion. There is a second one to decide on: each time the app
    opens, the update check sends Expo's update service a random install id
    that the service makes, with the app version, platform, and channel.
    Whether Apple counts that as collected depends on its definition and on
    how long Expo keeps it, which this repository does not show. Check
    against the live form, and write the decision here so the form and the
    privacy policy agree.

  Answer "linked to the user" for all of them. An account holds the email
  address, the account id, the synced progress, and the reports together. A
  suggestion row holds the install id, the text, the photo path, and
  sometimes a real name together, and Apple's question is whether the data
  can be tied to a person, not whether it usually is. The update check id is
  the exception if you declare it: app code ties it to no account and to
  none of the other ids, so "not linked" is the working answer for that one
  (check against the live form). The app version and platform sent alongside
  are not a data type Apple asks about.
- Trademarks. The names of real parks and attractions appear as plain text,
  the app ships no logos, characters, or artwork, and the disclaimer is on the
  intro, the Parks screen, and Settings under About. The review notes below
  make that case.
  It is the one guideline (5.2.1) where a reviewer might still ask questions.

---

## Beta App Description

*App Store Connect: TestFlight > Test Information > Beta App Description.
This is what testers read in the TestFlight app before installing.*

Three Little Circles is a field guide for finding Hidden Mickeys and the other
details the people who built the parks tucked into murals, props, and
architecture.

Most guides give you a one-line hint, which is not much help when you are
standing in a queue looking at an actual wall. Every entry here is a structured
field note instead: the scene to find first, the exact spot inside it, the angle
to look from, the lighting and crowding to expect, and one best tip. Each entry
also carries a confidence rating, so you know the difference between a sighting
that is well established and one that is a lead.

Tap Found to mark something off. Progress and badges are worked out from your
finds and saved on your phone. You don't need an account. If you use more than
one phone, an optional sign-in with an email code keeps your finds and badges
on all of them. Signing in saves your email address and a copy of your
progress to your account, and you can delete the account in the app.

This build covers 771 entries, 646 Hidden Mickeys and 125 other hidden
details, across Magic Kingdom, EPCOT, Disney's Hollywood Studios, Disney's
Animal Kingdom, Disney Springs, the Walt Disney World resorts, Disneyland Park,
Disney California Adventure, the Disneyland Resort hotels, and Downtown Disney,
plus 229 facts about the parks and their attractions.
(Update these numbers for each build. `npm run content:check` prints them in
this form.)

An independent fan project. Not affiliated with, endorsed by, or sponsored by
any theme park company.

---

## What to Test

*App Store Connect: TestFlight > build > What to Test.
Per-build notes. Rewrite this for each build you push.*

First build, so anything you notice is fair game. When you report something,
copy the line that names the version, build, and commit, so I know what you
were running. It is at the end of About in Settings, which opens from the gear
on Profile. These are the parts I most want eyes on:

**From the couch**

- The intro on first launch. Does three screens explain the app, or is it in the
  way? You can replay it from Settings, About, "Show the intro again".
- "Hints one at a time" under Settings, Hunting. With it on, an entry opens its
  directions one step at a time instead of all at once. Does that feel like a
  hunt, or just feel slow?
- Browse a park and try "Hide found" to clear out what you already have.
- The land chips at the top of a park. Tap one and the list should jump to that
  land. Lands are listed in the order you would walk them, and the finds on a
  ride in the order you pass them.
- "Did you know?" at the bottom of a park, and the "About" card on a find's
  page. Both are facts about the place the find is in. Do they earn their
  spot, or get in the way of the directions?
- Two Disneyland Park entries carry a photo so far: Transport Ship Number 28 in
  Rise of the Resistance, and the loading rafters in Mr. Toad's Wild Ride. With
  hints on, the photo sits blurred behind "Reveal photo". Does the blur hide
  enough?
- Badges on Profile. Five are new: Eagle Eye (5 Hard finds), Queue Master (3
  finds in queues), Surprise Spotter (any Hidden Surprise rather than a Mickey),
  Hot Streak (3 finds in one day), and Coast to Coast (finds in two regions).
  Badges you cannot reach with the content that ships today are meant to stay
  hidden, so tell me if you see one that looks impossible.
- Share progress, from Profile, from a park, or from a single entry.
- Backup, under Settings. It exports your progress as a block of text. Send it
  to yourself, import it back, and tell me whether it survives the round trip.
  An iPhone backup carries your progress too, so if you restore this iPhone
  from one, or set up a new one from it, tell me whether your finds came with
  you.
- Sync, under Settings. New and optional. Sign in with your email address and
  the six digit code we email you, on two phones if you can. Mark a find on
  one and tell me whether it shows up on the other. Then try Sign out, which
  should sign out that phone only, and "Delete my account and synced data".
  Signing in saves your email address and a copy of your finds, badges, and
  "Still there?" reports to your account.

**In a park, if you are going**

- Whether the directions actually work when you are standing there. This is the
  one that matters most.
- The map's closest-to-you list. Tap locate and it should sort pins by distance,
  and switch parks if you have walked into a different one.
- "Still there?" on each entry. Tap "Saw it today" or "Couldn't find it". Those
  reports drive the "Last seen" line other people see.
- "Suggest a find" if you spot something that is not listed.
- "Got a photo of this one?" on an entry you found. It goes to a review queue,
  never straight into the app. The phone shrinks the photo before sending, so
  it should go in a few seconds on park cell service.

**Rough edges I already know about**

- Map pins were placed by hand from satellite view. They are accurate to the
  building, not to the spot.
- Most entries, about nine in ten, were researched from published sources and
  have not yet been checked in person. Each one says so in a line at the top
  of its entry, most often "From community reports. Not yet checked in
  person." If you find one, "Saw it today" is the fastest way to tell me.
- On an iPad it runs as a phone-sized window (iPhone compatibility mode). A
  real iPad layout comes later.

Tell me what is confusing before you tell me what is broken. Confusing is the
harder problem.

---

## Beta App Review Notes

*App Store Connect: TestFlight > Test Information > notes for the review team.
Only Apple sees this. It exists to answer the questions a reviewer will have
before they ask them.*

**Owner decision needed: how a reviewer signs in.** This paragraph is for
you, not for Apple. Do not paste it. The app now has a login, so Apple will
expect a way in (check against the live form: App Review Information has a
"Sign-in required" box with fields for the details). The only sign-in is a
one-time code sent by email, so there is no password to hand over. The
options:

- A demo account on an email address whose mailbox you control, with the
  code supplied to the reviewer on request. A code is short-lived (the app
  says ten minutes), so this only works if you can answer quickly.
- A review-only fixed code, if the server supports one. Nothing in this
  repository sets one up.

A reviewer can also sign in with any address they can read, since a new
address makes a new account. Whether Apple accepts that by itself is store
policy, so check against the live form. Once you have decided, add one
sentence to the notes below saying how the reviewer gets in, and fill in the
sign-in fields to match. Until then the notes below are true as written, but
they do not give the reviewer a way in.

*Paste from here down.*

No account or login is needed to use the guide. Every part of the guide works
straight after launch.

There is one optional sign-in, called Sync, for keeping finds and badges on
more than one phone. To find it, open Profile, tap the gear, then tap "Sync
across devices". It uses an email address and a six digit code sent to that
address. There is no password.

Account deletion is on the same screen: tap "Delete my account and synced
data". It removes the account, the email address, the saved copy of finds and
badges, and the "Still there?" reports sent under that account. Finds already
on a phone stay on that phone.

This is an independent, unofficial fan-made guide. It is not affiliated with,
endorsed by, or sponsored by The Walt Disney Company or any other theme park
operator, and it does not represent itself as such. A disclaimer to that effect
appears in the first-run intro, on the main Parks screen, and in Settings
under About.

The guide names real parks, lands, and attractions because naming them is the
only way it can do its job. Someone holding this app is standing in a particular
queue looking at a particular mural, and an invented or altered location name
would make the directions useless. The names are used descriptively, to identify
the real place being described, and never as branding or as a claim of
association. The app ships no logos, wordmarks, characters, artwork, audio, or
other assets belonging to any park operator. Names appear only as plain text set
in the app's own typeface. Every written entry and every image in the app is
original work.

Privacy policy: https://nmswainston.github.io/three-little-circles/privacy.html

Account deletion without the app:
https://nmswainston.github.io/three-little-circles/delete-account.html

Location is requested only when the user asks for it, by tapping the locate
button on the Map tab or the "Find what's near you" card on the Parks screen.
Once allowed, it is used while the app is open, and the Parks screen reads it
when the app opens to name the land the user is in. The app never transmits
it. The map background is loaded from Apple Maps. Photo and camera access is
requested only when the user taps "Take photo" or "Choose photo", to attach a
picture to a find they are suggesting or to send a photo of a find already in
the guide.

---

## The other required fields

| Field | Value |
| --- | --- |
| Feedback email | the address you want tester replies sent to; the same one as `EXPO_PUBLIC_FEEDBACK_EMAIL` keeps it simple |
| Privacy policy URL | https://nmswainston.github.io/three-little-circles/privacy.html |
| Support URL | Asked for on the App Store version page (check against the live form). A support page is needed and does not exist yet. Until there is one, https://nmswainston.github.io/three-little-circles/delete-account.html or the privacy policy page can serve. Owner decision |
| Marketing URL | optional, your GitHub repo works |
| Sign-in information | See "Owner decision needed" at the top of the review notes above |
| Beta App Review contact | your name, email, and phone |

Screenshots are not needed for TestFlight. They are only required for a full
App Store submission.
