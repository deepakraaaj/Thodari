# Who sees who: implementation plan

**Goal:** true status, location always on, invites that survive install, "who sees who", "I reached" with voice.
**Spec:** [2026-12-24-who-sees-who-design.md](../specs/2026-12-24-who-sees-who-design.md)
**Architecture:** the relay gains two message types that older apps ignore: `people` (who is in the ride and
their state) and `note` (reached, nudge). The app derives every status from positions plus `people`.
Built inline, in one session. Not committed, deployed or released without being asked.

## Constraints
- "Together" in a meetup means within 60 m (`TOGETHER_M`). "Reached" means within 100 m, accuracy 50 m or better.
- Location reminder: every 2 minutes, at most 3. "Remind" at most once a minute. Notes are kept for 30 minutes.
- Existing message shapes don't change, so 0.1.9 keeps working.

## Tasks
- [x] **Relay** (`relay/src/index.ts`): `st`, `rings` and `note` in messages; `people` and `notes` in snapshots;
  leaving deletes the position; the invite page copies the link before the download.
- [x] **1. True status** (`groupStateEngine.ts`, `utils/rideStatus.ts`, `PostRideScreen.tsx`)
  → tests: no position of mine is never "together"; meetup at 1.1 km is "coming"; paused, off and left have their own text.
- [x] **2. Location on** (`services/locationGate.ts`, `components/ride/LocationGate.tsx`, `geoSync.ts`, plugin `locationState`)
  → tests: reminder timing; an old position isn't resent while location is off.
- [x] **3. Invite after install** (`utils/invite.ts` `parseInvite`, `WelcomeScreen`, `JoinRoomScreen`, plugin `readClipboard`)
  → tests: link, whole message, bare code, unrelated text.
- [x] **4. Who sees who** (`RiderSheet.tsx`, `locationBroadcast.ts`, `liveLink.ts`) → tests: ring lines, `people` and `note` delivery.
- [x] **5. "I reached"** (`services/reach.ts`, `Speaker.java`, `DestinationScreen`, `RideSettingsSheet`)
  → tests: rings once, not when set while already there, retried until the relay confirms.
- [x] **End to end:** three simulated phones on a local relay; relay typecheck; web build; debug APK compiles.

## Review focus
- Location is turned on again: sharing resumes without restarting the app.
- No signal when reaching the place: told later, once.
- An old app in the ride (no `people` entry): shown from its position, never as "left".
- The ride is left while offline: friends fall back to "No signal".
- The app is reopened mid-ride: a "reached" already sent isn't sent again.
