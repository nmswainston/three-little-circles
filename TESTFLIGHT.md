# TestFlight

The readiness checklist, then paste-ready text for the App Store Connect fields.
Each field's limit is 4000 characters; all of these are well under.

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
- The privacy policy page in `docs/privacy.html`, which describes the data
  handling accurately as of the date at its top.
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
   the build ships with reports and suggestions switched off. Without the
   last, Settings has no "Send feedback" button, since a button that goes
   nowhere is worse than none. Each profile in `eas.json` names the
   environment it loads,
   and the development client bakes the Android map key in at build time, so
   the README's dev-build workflow needs the `development` set as well.
3. Confirm the privacy policy is live: open
   https://nmswainston.github.io/three-little-circles/privacy.html in a
   browser and expect the page, not a 404. GitHub Pages must be serving the
   `docs/` folder from `main`.
4. Run `npm run check` on `main`.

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
  or a service we use, so location is "not collected": it is read on the
  device to place you on the map and is never sent. Progress is "not
  collected" too. An iPhone backup carries it, but that backup goes to the
  guest's own iCloud or computer, where we cannot read it. What the app does
  send, all of it for app functionality and none of it for tracking:
  - Contact Info, Name: only if the person types one and ticks the credit
    box on a suggestion.
  - User Content, Photos and Other User Content: the suggestion itself
    (park, land, attraction, title, where to look, difficulty, location
    type, and the attached photo), and a "Still there?" report (the entry
    and a seen or missing answer). A report is something the person chooses
    to send, so it counts as content rather than Product Interaction, the
    Usage Data type for taps and scrolling an app records on its own.
  - Identifiers: the random install id sent with each suggestion (Device
    ID), and the anonymous session id the server issues for "Still there?"
    reports (User ID).

  Answer "linked to the user" for all three. A suggestion row holds the
  install id, the text, the photo path, and sometimes a real name together,
  and Apple's question is whether the data can be tied to a person, not
  whether it usually is. The app version and platform sent alongside are not
  a data type Apple asks about.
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
finds and saved on your phone. There is no account and no sign-in required.
If you use more than one phone, Settings has an optional Sync that uses an
email code, no password.

This build covers 762 entries, 643 Hidden Mickeys and 119 other hidden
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
- Sync, under Settings. Enter your email, type the six digit code, and your
  finds and badges follow you to your other phones. Try it on two: mark a find
  on one, open the app on the other, and see whether it arrives. Take a mark
  off and check that goes across too. Tell me if the code email is slow, lands
  in spam, or the six digits are hard to enter. "Delete my account" in the
  same screen should remove it, and your finds should stay on the phone.
- Backup, under Settings. It exports your progress as a block of text. Send it to
  yourself, then import it back. An iPhone backup carries your progress as well
  from this build on, but this is still the way to move it by hand, or to an
  Android phone, so I would like to know it survives a round trip. And if you
  restore this iPhone from a backup or set up a new one from it, tell me
  whether your finds came with you.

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
Only Apple sees this. It exists to answer the two questions a reviewer will
have before they ask them.*

No account or login is required. Every feature is available immediately on
launch, with no demo credentials needed.

There is one optional account feature, Sync (Settings, Sync across devices). It
signs in with a six digit code emailed to any address, with no password, and
nothing in the app depends on it. To try it, enter an email you can read and
type the code. Account deletion is in the same screen (Delete my account and
synced data), which removes the email and the synced copy.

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

Location is requested only when the user taps the locate button on the Map tab,
is used while the app is open, and is never transmitted. Photo and camera access
is requested only if the user chooses to attach an image to a find they are
suggesting.

---

## The other required fields

| Field | Value |
| --- | --- |
| Feedback email | the address you want tester replies sent to; the same one as `EXPO_PUBLIC_FEEDBACK_EMAIL` keeps it simple |
| Privacy policy URL | https://nmswainston.github.io/three-little-circles/privacy.html |
| Marketing URL | optional, your GitHub repo works |
| Beta App Review contact | your name, email, and phone |

Screenshots are not needed for TestFlight. They are only required for a full
App Store submission.
