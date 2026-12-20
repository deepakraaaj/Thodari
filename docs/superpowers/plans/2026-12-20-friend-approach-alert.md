# Friend Approach Alert Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Inside a ride, ring 2–3 escalating alerts (single chime → double chime → full alarm) as each watched friend gets within set distances of a meeting point.

**Architecture:** A pure function decides which breakpoint a friend just crossed; a small service runs it on every member list the relay returns (`useGroupRealtime` → `onMembers`) and calls native sound. Chimes are a new Android plugin method using `ToneGenerator` at alarm volume plus a silent-channel notification; the final alarm reuses `ArrivalAlarm` and the existing `WakeOverlay`, which gains a "friend" variant. Setup is a new ride sheet; the meeting point is "where I am", a saved place, or pinned via the existing `DestinationScreen` in a new `?for=meet` mode.

**Tech Stack:** React 18 + TypeScript, Zustand (persisted), Capacitor 6, Android Java plugin, Leaflet. Tests: Vitest (added in Task 1).

**Spec:** `docs/superpowers/specs/2026-12-20-friend-approach-alert-design.md`

## Global Constraints

- Default breakpoints: 5 km / 2 km / 500 m (`[5000, 2000, 500]`), editable, 2 or 3 of them, stored descending.
- Ignore friend fixes with accuracy worse than 150 m (reuse the 150 m rule from `src/services/arrival.ts`).
- Each breakpoint fires once per friend, on entering; a friend already inside a breakpoint when first seen does not fire it.
- Tones: first breakpoint = single chime; middle (only with 3) = double chime; last = full alarm via `ArrivalAlarm`. All at alarm volume. No new sound files.
- Multiple friends share one meeting point and one breakpoint list; every alert names the friend.
- Final alarm stop button / notification action reads **"Leaving now"**.
- Notification text form: `"{name} is {formatDistance(bp)} from {meetName ?? 'you'}"`.
- Chip: `"{name} · {formatDistance(d)} to meeting point"`; `"{name} · last seen {n} min ago"` when their fix is older than 2 min.
- No commit attribution lines (no Co-Authored-By).

## Review Focus

1. Friend jumps past two breakpoints between updates (relay gap, e.g. 6 km → 400 m): only the innermost should sound (the alarm), not a chime then alarm. → Task 1 test `skips to innermost`.
2. Friend drifts back out of a breakpoint and in again (GPS jitter at the edge): must not re-fire. → Task 1 test `does not re-fire after leaving and re-entering`.
3. Meeting point = "where I am" but I have no fix yet: no alert, no crash. → Task 2 test `skips when meeting point is me and I have no position`.
4. A pending wake-up alarm (`destination` set, not rung) must survive stopping a friend alarm. → Task 4 step on `awake()`.
5. Changing friends/breakpoints/meeting point while active must reset fired state, or old progress suppresses new alerts. → Task 2 test `startFriendWatch resets fired`.

---

### Task 1: Breakpoint logic + test setup

**Files:**
- Modify: `package.json` (add devDependency `vitest`, script `"test": "vitest run"`)
- Create: `src/services/friendWatch.ts`
- Test: `src/services/friendWatch.test.ts`

**Interfaces:**
- Produces:
  ```ts
  export type FriendTone = 'chime1' | 'chime2' | 'alarm';
  /** breakpointsM descending. prevFired undefined = friend not seen yet. */
  export function stepFriend(distanceM: number, breakpointsM: number[], prevFired: number | undefined):
    { fired: number; tone: FriendTone | null; breakpointM: number | null };
  export function toneFor(index: number, count: number): FriendTone; // last → 'alarm', 0 → 'chime1', else 'chime2'
  ```

- [ ] **Step 1: Install Vitest** — `npm i -D vitest@^2` and add `"test": "vitest run"` to scripts.
- [ ] **Step 2: Write failing tests** in `src/services/friendWatch.test.ts`:
  ```ts
  const B = [5000, 2000, 500];
  test('first sighting records what is already inside, no tone', () =>
    expect(stepFriend(1500, B, undefined)).toEqual({ fired: 2, tone: null, breakpointM: null }));
  test('first breakpoint chimes once', () =>
    expect(stepFriend(4900, B, 0)).toEqual({ fired: 1, tone: 'chime1', breakpointM: 5000 }));
  test('second of three is double chime', () =>
    expect(stepFriend(1999, B, 1)).toEqual({ fired: 2, tone: 'chime2', breakpointM: 2000 }));
  test('last is the alarm', () =>
    expect(stepFriend(450, B, 2)).toEqual({ fired: 3, tone: 'alarm', breakpointM: 500 }));
  test('two breakpoints: chime then alarm', () => {
    expect(stepFriend(1900, [2000, 500], 0).tone).toBe('chime1');
    expect(stepFriend(400, [2000, 500], 1).tone).toBe('alarm');
  });
  test('skips to innermost', () =>
    expect(stepFriend(400, B, 0)).toEqual({ fired: 3, tone: 'alarm', breakpointM: 500 }));
  test('does not re-fire after leaving and re-entering', () => {
    expect(stepFriend(5100, B, 1)).toEqual({ fired: 1, tone: null, breakpointM: null });
    expect(stepFriend(4900, B, 1).tone).toBeNull();
  });
  test('exactly on the line counts as inside', () =>
    expect(stepFriend(2000, B, 1).tone).toBe('chime2'));
  ```
- [ ] **Step 3: Run** `npm test` — Expected: FAIL, `stepFriend` not exported.
- [ ] **Step 4: Implement** `stepFriend` / `toneFor` in `src/services/friendWatch.ts`. `inside` = count of breakpoints with `distanceM <= bp`; `fired` never decreases (`max(prev, inside)`); tone only when `inside > prev`, for index `inside - 1`.
- [ ] **Step 5: Run** `npm test` — Expected: all PASS. Also `npx tsc --noEmit` passes.
- [ ] **Step 6: Commit** `git commit -m "Friend alert: breakpoint logic and tests"`

### Task 2: Store state + checking friends on every relay update

**Files:**
- Modify: `src/stores/appStore.ts` (types, state, actions, `partialize`)
- Modify: `src/services/friendWatch.ts` (add `checkFriends`, `startFriendWatch`)
- Modify: `src/services/ridePermissions.ts` (add `friendChime`, optional `action` on `startAlarm`)
- Modify: `src/services/arrival.ts` (`startAlarm(title, body, action?)` passes `action` through)
- Modify: `src/hooks/useGroupRealtime.ts` (call `checkFriends` after `setGroupState`)
- Test: `src/services/friendWatch.test.ts`

**Interfaces:**
- Consumes: `stepFriend`, `toneFor` (Task 1).
- Produces (store, in `appStore.ts`):
  ```ts
  export interface MeetPoint { lat: number; lng: number; name: string | null }
  export interface FriendWatch {
    friendIds: string[];
    breakpointsM: number[];            // descending, length 2–3
    fired: Record<string, number>;     // friendId → breakpoints already passed
    ringing: { name: string; breakpointM: number } | null; // final alarm showing
  }
  meetPoint: MeetPoint | null;         // null = my live position
  friendWatch: FriendWatch | null;
  setMeetPoint(p: MeetPoint | null): void;
  setFriendWatch(w: FriendWatch | null): void;
  ```
  Both persisted in `partialize`, like `destination`.
- Produces (service):
  ```ts
  export function startFriendWatch(friendIds: string[], breakpointsM: number[]): void; // sorts desc, fired = {}, ringing = null
  export function checkFriends(members: MemberLocation[]): void;
  ```
- Produces (plugin TS type): `friendChime(o: { level: 1 | 2; title: string; body: string; id: number }): Promise<void>`; `startAlarm(o: { title: string; body: string; action?: string })`.

- [ ] **Step 1: Write failing tests** (mock `../stores/appStore` with a real store reset per test and mock `./ridePermissions` / `./arrival` via `vi.mock`; Capacitor is web in tests so assert on the `sound` seam below):
  - `startFriendWatch resets fired` — set `friendWatch.fired = { a: 2 }`, call `startFriendWatch(['a'], [500, 5000])`, expect `fired` `{}` and `breakpointsM` `[5000, 500]`.
  - `chimes and names the friend` — meet point set, friend `a` named "Ravi" seen at 6 km then 4.9 km → `sound` called once with `('chime1', 'Ravi is 5 km from Perungudi bus stop')`.
  - `ignores fixes worse than 150 m` — accuracy 200 at 4.9 km → no sound, fired unchanged.
  - `ignores members not watched` — member `b` not in `friendIds` → no sound.
  - `skips when meeting point is me and I have no position` — `meetPoint` null, `myPosition` null → no sound, no throw.
  - `alarm sets ringing` — crossing last breakpoint → `friendWatch.ringing` = `{ name: 'Ravi', breakpointM: 500 }` and `sound('alarm', …)`.
- [ ] **Step 2: Run** `npm test` — Expected: FAIL.
- [ ] **Step 3: Implement.** In `friendWatch.ts` export a replaceable seam `export const sound = { play(tone: FriendTone, body: string, friendId: string) {…} }` so tests can spy: native `'chime1'|'chime2'` → `RidePermissions.friendChime({ level, title: 'Thodari', body, id: 7400 + hash(friendId) % 100 })`; `'alarm'` → `startAlarm('Time to go', body, 'Leaving now')`; web fallback `navigator.vibrate` (`[200]`, `[200,150,200]`, alarm handled by `startAlarm`). `checkFriends` reads store, target = `meetPoint ?? myPosition`, distance via `haversineMeters`, writes back `fired` in one `setFriendWatch`. Body text per Global Constraints.
- [ ] **Step 4: Wire** `checkFriends(useAppStore.getState().groupState?.members ?? [])` right after `setGroupState(...)` in `useGroupRealtime`.
- [ ] **Step 5: Run** `npm test` and `npx tsc --noEmit` — Expected: PASS.
- [ ] **Step 6: Commit** `git commit -m "Friend alert: watch state and check on every relay update"`

### Task 3: Android chime + "Leaving now" action

**Files:**
- Modify: `android/app/src/main/java/com/thodari/app/RidePermissionsPlugin.java` (new `friendChime`; `startAlarm` reads `action`)
- Modify: `android/app/src/main/java/com/thodari/app/ArrivalAlarm.java` (`start(ctx, title, body, action)`; action label default `"I'm awake"`)

**Interfaces:**
- Consumes: the TS signatures from Task 2.
- Produces: `@PluginMethod friendChime(level, title, body, id)` — plays `ToneGenerator(AudioManager.STREAM_ALARM, 100)`: level 1 = `TONE_PROP_BEEP`, level 2 = `TONE_PROP_BEEP2`, release after 1 s; posts a notification on new channel `"friend_alerts"` ("Friend alerts", IMPORTANCE_HIGH, **sound off**, vibration on, lock-screen public) so the notification's own sound doesn't drown the chime.

- [ ] **Step 1: Implement** both Java changes.
- [ ] **Step 2: Build** `npm run build && npx cap sync android && (cd android && ./gradlew assembleDebug)` — Expected: `BUILD SUCCESSFUL`.
- [ ] **Step 3: Device check** (on a phone with the APK): from the WebView console run `Capacitor.Plugins.RidePermissions.friendChime({level:1,title:'Thodari',body:'test',id:7401})`, then `level:2` — two audibly different chimes, each with a notification, also with media volume at zero.
- [ ] **Step 4: Commit** `git commit -m "Friend alert: native chimes and Leaving now action"`

### Task 4: Full-screen "Time to go" for the final alarm

**Files:**
- Modify: `src/components/trip/WakeOverlay.tsx`

**Interfaces:**
- Consumes: `friendWatch.ringing`, `setFriendWatch`, `meetPoint` (Task 2).

- [ ] **Step 1: Implement.** `show = rang || nativeRinging || !!friendWatch?.ringing`. When showing for a friend (and `destination?.rang` is false): title "Time to go", sub `"{name} is {formatDistance(breakpointM)} from {meetPoint?.name ?? 'you'}"`, slider label "Slide — leaving now" (`SlideToStop` gets a `label` prop; default stays "Slide to stop"). Native-ringing polling runs when `destination || friendWatch`. `awake()`: `stopAlarm()`; clear `friendWatch.ringing`; call `setDestination(null)` **only if `destination?.rang`**; navigate as today.
- [ ] **Step 2: Verify** in `npm run dev` (web): from devtools set `useAppStore.setState({ friendWatch: { friendIds: [], breakpointsM: [5000,2000,500], fired: {}, ringing: { name: 'Ravi', breakpointM: 500 } } })` → overlay shows "Time to go / Ravi is 500 m from you"; sliding closes it; with a non-rung `destination` set beforehand, it is still set afterwards. (Expose store on `window` only in dev if needed, and remove before commit.)
- [ ] **Step 3: Commit** `git commit -m "Friend alert: Time to go screen"`

### Task 5: Setup sheet, meeting point picker, chips

**Files:**
- Create: `src/components/ride/FriendAlertSheet.tsx`
- Modify: `src/components/ride/RideSettingsSheet.tsx` (new tile "Alert me as friends get close" → `onFriends()` prop)
- Modify: `src/screens/ActiveRideScreen.tsx` (sheet `'friends'`, opens on `?sheet=friends`; chips; `endRide` clears `friendWatch`)
- Modify: `src/screens/DestinationScreen.tsx` (`?for=meet` mode)

**Interfaces:**
- Consumes: `startFriendWatch`, `setFriendWatch`, `meetPoint`, `setMeetPoint` (Task 2); `savedPlaces`; `Sheet`, `Icon` from `../ui`.
- Produces: `FriendAlertSheet({ onClose }: { onClose: () => void })`.

- [ ] **Step 1: FriendAlertSheet.** Sections:
  1. **Friends** — toggles for ride members other than me (`groupState.members`); defaults to `friendWatch.friendIds` or all others.
  2. **Meet at** — chips: "Where I am" (`setMeetPoint(null)`), each saved place, and "Pin on map" → `navigate('/destination?for=meet')`.
  3. **Alert at** — 3 rows editable via the same km input style as `DestinationScreen` (0.1–100 km), with a "Use 2 alerts" toggle that drops the middle one. Each row shows its tone: "1 chime", "2 chimes", "Alarm".
  4. Button "Start alerts" / "Update alerts" → `startFriendWatch(ids, bps)`, close. "Turn off" ghost button when active → `setFriendWatch(null)`.

  Disable Start when no friend is picked or breakpoints aren't strictly decreasing.
- [ ] **Step 2: DestinationScreen `?for=meet`.** Hint "Move the map to put the pin where you'll meet"; hide the ring-distance chips and the "inside" warning; button "Set meeting point" → `setMeetPoint({ lat, lng, name })` (name from saved place or `placeName`), reset `friendWatch.fired` to `{}` if active, `navigate('/active-ride?sheet=friends', { replace: true })`. Save-place flow unchanged.
- [ ] **Step 3: Chips in ActiveRideScreen.** Wrap existing `.ride-wake` and new friend chips in one bottom-centred column. One chip per watched friend found in `members`, text per Global Constraints; stale when `Date.now() - m.timestamp > 120000`. Tapping opens the friends sheet. Hidden for a friend whose last breakpoint has fired.
- [ ] **Step 4: Verify** `npx tsc --noEmit && npm test && npm run build` — all pass. Then two-device run (or web + phone): create ride, second device joins; set meeting point and breakpoints small enough to walk (e.g. 300 / 150 / 50 m); walk the second device in → chime, double chime, full-screen "Time to go" with phone locked; slide stops it; chip counts down meanwhile.
- [ ] **Step 5: Commit** `git commit -m "Friend alert: setup sheet, meeting point and distance chips"`

### Task 6: Version + README

**Files:** `package.json` (0.1.3), `android/app/build.gradle` (versionCode/versionName bump as last release did), `README.md` (one feature line).

- [ ] **Step 1:** Bump and document; `npm run build` passes.
- [ ] **Step 2: Commit** `git commit -m "Version 0.1.3: friend approach alerts"`
