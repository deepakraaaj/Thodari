# Who sees who, location always on, and "I reached" alerts

Status: waiting for approval.

## Why

People can't tell who is tracking who, invites lose their code during install, and the app says
"together" when it isn't true. Found by running the app as Deepak (sends the link), Ravi (travels to
him) and Kumar (joins with location denied) against a local relay on 2026-12-24.

| # | Seen or read | Cause |
|---|---|---|
| 1 | 6 km apart, status bar says "You and Ravi are together" (seen) | My own position is missing from the group list, which counts as "riding alone, so together" |
| 2 | 1.1 km apart, both phones say "together" (seen) | Meetups borrow the road-trip limits, where under 1.4 km is "together" |
| 3 | Kumar joins with location denied: told "All 3 of you together", invisible to the others (seen) | Tracking gives up silently |
| 4 | Ravi ends the ride, Deepak still sees "together" (seen, checked after 4 s) | Leaving isn't sent; the pin only goes grey after 5 minutes |
| 5 | Deepak pauses sharing, Ravi sees no change (seen) | Pausing isn't sent |
| 6 | Pasting the whole invite message gives "NOMORE" as the code (seen) | The first 6 letters are used |
| 7 | Code lost when the friend installs from the link (read in code) | A first launch from the installer carries no link |
| 8 | Location switched off mid-ride: friends keep seeing the old pin as live (read in code) | The heartbeat resends the last position with a new time |
| 9 | A meetup ends with "Road trip complete" (seen) | Same borrowed ride type |

## Goals

- Every screen tells the truth about who sees who, and how far apart they are.
- Nobody is in a ride without sharing their location, unless they pause it, and then others are told.
- A friend who installs from the link lands on Join with the code filled in.
- I pick a place; when I reach it, my friends and I are told, with a voice.

Not in this work: one-way tracking, alerts to people outside the ride, iPhone.
Must not happen: the app claiming something about a friend that it doesn't know.

## Approaches

- **Sharing:** always two-way (picked) or chosen for each ride. Two-way is how it already works and is
  easier to understand.
- **Who hears "I reached":** friends only, friends and me (picked), or only me. Hearing it myself
  confirms that it was sent.
- **Code after install:** copy the link on the invite page and read it on first launch (picked); build a
  separate APK for each invite (fragile signing); Play Store referrer (we don't ship there).
- **Location on:** block the ride until it's on (picked), or show a warning banner (easy to ignore).

## Design

### 1. True status
- No position of my own: "Finding your location", never "together".
- Meetups say "together" only within 60 m, the limit "You've met" already uses. Otherwise they show the distance.
- Meetups end with "You met Ravi", not "Road trip complete".

### 2. Who sees who
- "Track a friend" becomes "Meet a friend".
- Join screen: "You and Deepak will see each other on the map until one of you ends the ride."
  The button reads "Join and share my location".
- The riders sheet is titled "Who sees who", with one line per friend: "You both see each other",
  "Paused sharing", "Location is off", "Left the ride" or "No signal, last seen 6 min ago".
- Under that: "Your phone rings when Ravi is 500 m away" and "Ravi's phone rings when you are 500 m away".

### 3. Location must be on
- Full screen before the map, with one button. It continues by itself once location is on.
  - Permission not given: "Turn on location to join" opens the Android prompt, or the app's settings page
    if Android no longer shows the prompt.
  - Phone location off: opens Android's "Turn on location?" dialog.
  - "Leave ride" is the only other way out.
- It applies to everyone, including the person who sends the link: location is asked for before the link is made.
- Meet a friend: the map opens only when both locations are on. Until then the one who is ready sees
  "Waiting for Ravi to turn on location".
- Group ride: each person is blocked only by their own location, so one person can't hold up the group.
- Switched off mid-ride: the same screen returns, plus a notification if the app is in the background.
  Friends see "Kumar's location is off" and the old pin goes grey.
- The popup: Android's own "Turn on location?" dialog opens by itself, without a tap first. If they say no,
  the full screen stays and its button opens the dialog again.
- App in the background: a heads-up notification with sound and vibration, "Turn on location. Ravi can't see
  you". Tapping it opens the dialog. It repeats every 2 minutes, at most 3 times, until location is on.
- The friend who is waiting gets a "Remind Ravi" button, which sends the same alert to Ravi's phone (at most
  once a minute). It goes through the relay, so it comes with step 4 of the order below.
- None of this can reach a phone where Thodari isn't running. The waiting friend then gets "Send link again".
- Android doesn't let an app switch location on by itself. Blocking the ride is the strongest option.

### 4. Invite survives the install
- "Get the app for Android" copies the invite link, then starts the download.
- On first launch only, the app looks for a Thodari link in the clipboard (native read). If there is one, the
  first screen says "Deepak invited you", and Join opens with the code filled in after the name.
- Otherwise the first screen has "Got an invite? Paste it".
- Pasting accepts the link, the whole message or the code.

### 5. "Where are we going?" (replaced "Tell friends when I reach…" on 2026-12-24)
- One place for the whole ride. Anyone can pick, change or remove it; the others hear who changed it.
- A card on the map lists how far each person still has. Reached means within 100 m, once per person.
- Friends hear "Ravi reached Guindy. You have 1200 metres to go"; at the last arrival, "Everyone has reached Guindy".
- Someone already there when it's picked counts as reached, without an announcement.
- No signal: sent when back online. The relay keeps arrivals for 30 minutes and the place for 12 hours.
- "Ask Ravi to turn on location" shows the popup on Ravi's phone. If Thodari isn't running there, the button
  says so and offers to send a message instead.
- The voice is spoken by Android itself, so it works with the phone locked. Close-friend alerts use it too.

### Relay
- It passes on a state (sharing, paused, location off, left), the alert distances set for a friend, and
  "reached" events. Older app versions ignore these, so existing rides keep working.
- The relay is deployed before the new APK.

## Risks

- Friends on 0.1.9 or older won't get "reached" alerts and won't show paused or left.
- If something else is copied between tapping the link and opening the app, the code isn't found. "Paste it" covers this.
- Voice on a locked phone and the clipboard step must be tested on a real phone. A browser can't prove them.

## Order

1. True status. 2. Location must be on. 3. Invite after install. 4. Relay states and "Who sees who".
5. "I reached" with voice. Each step is tested on its own.
