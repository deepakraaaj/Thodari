# Friend approach alert — design

Date: 2026-12-20 · Status: approved

## Why

A friend travels toward me (e.g. PTC Quarters → Perungudi). I wait, and start walking to a
meeting point (e.g. Perungudi bus stop) once they're close enough. I want 2–3 alerts on the way,
each with a different tone, so I know how close they are without watching the map.

## Approaches considered

- **A. Friend shares via a Thodari ride (chosen).** Thodari already receives each member's live
  position through the relay, so it can measure distance and ring at breakpoints.
- B. Google Find Hub's own arrival notification — one place, one stock notification, no
  breakpoints or custom tones. Not Thodari.
- C. Reading Find Hub via screen scraping or Google cookies — fragile, against Google's terms,
  exposes the user's Google login. Rejected.

## Design

- **Where:** inside a ride. Ride settings gets "Alert me as friends get close". Pick one or more
  friends (ride members), a meeting point (pinned anywhere on the map, or "where I am" = my live
  position), and 2–3 breakpoints (defaults 5 km / 2 km / 500 m, editable).
- **Check:** whenever a picked friend's position arrives, compute their distance to the meeting
  point. Each breakpoint fires once per friend, on entering it. Fixes worse than 150 m accuracy
  are ignored (same as the wake-up alarm). Friends who start already inside a breakpoint don't
  fire for that breakpoint.
- **Tones (all at alarm volume, built-in phone tones, no new sound files):**
  - Breakpoint 1: one soft chime + notification ("Ravi is 5 km from Perungudi bus stop").
  - Breakpoint 2: double chime + notification.
  - Last breakpoint: the existing full alarm — rings and vibrates over the lock screen until
    "Leaving now" is tapped.
  - With only 2 breakpoints: chime, then full alarm.
- **Multiple friends:** shared meeting point and breakpoints; each friend tracked and fired
  independently; every alert names the friend.
- **Ride map:** chip per watched friend: "Ravi · 3.2 km to meeting point", showing
  "last seen N min ago" when their updates go stale.

## Non-goals

Find Hub integration; time/ETA-based breakpoints; per-friend meeting points or breakpoints.

## Constraints

- Friend needs mobile data; no updates means no alerts (chip shows staleness).
- My phone must keep the ride running in the background (already true for separation alerts).
- Android is the target (GitHub APK); web falls back to vibration like the wake-up alarm.

## Left to the builder

Exact chime tones/patterns, settings sheet layout, where watch state lives in the store, and
whether the watch persists across app restarts (follow how `destination` does it).
