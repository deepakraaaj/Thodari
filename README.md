<p align="center">
  <img src="docs/icon.png" width="112" alt="Thodari app icon" />
</p>

<h1 align="center">Thodari</h1>

<p align="center"><b>No one gets left behind.</b><br/>
Thodari is Tamil for "follow along". See your whole group on one map, and know the moment someone drifts away.</p>

<p align="center">
  <a href="https://github.com/deepakraaaj/Thodari/releases/latest"><b>Download the Android app</b></a>
</p>

---

## What it does

Thodari is for groups on the move: bike rides, treks, road trips in more than one car, family outings, pilgrimages and tour groups.

- **Meet a friend.** Tap once, send the link, and you both see each other on one map, with a rough arrival time. Your phone rings when they're close, and sharing stops by itself a few minutes after you've met.
- **Who sees who.** Sharing always goes both ways, and location must be on to be in a ride. The app shows who paused, who left, whose location is off, and whose phone will ring.
- **Where are we going?** Pick one place for everyone. The map shows how far each person still has, and all phones say out loud who has reached, and when everyone has.
- **One code, no sign-up.** Start a ride and share a 6-letter code. Friends enter it and appear on the map. No account and no phone number.
- **Alerts that say where.** When someone drifts too far from the nearest rider, everyone hears who it is, the street they are on, how far away they are and which direction. It works with the phone locked.
- **One tap to reach them.** "Navigate to Asha" opens directions to where they are standing right now.
- **Hold to talk.** Your voice reaches the whole group about a second after you let go.
- **Invite by link.** Share a link on WhatsApp. Friends with Thodari land straight in the ride; friends without it get a page to download the app.
- **Wake me near my stop.** Pin any place and pick when to ring (500 m to 10 km, or your own). A loud alarm goes off before you arrive, over the lock screen, with no mobile data needed. Slide to stop. Save regular stops like Home or Office to start with one tap. Made for night buses and trains, alone or in a group ride.
- **Alert me as friends get close.** Waiting for someone to come to you? Pick them, a meeting point (where you are, a saved place or a pin) and 2 or 3 distances. Thodari's own three-note call, then the call with an answer, then a full alarm over the lock screen when it's time to leave. Until they've met up with the group they show as "on the way", never "separated".
- **Works in your pocket.** Location keeps sharing with the screen off, and the app saves battery when the group is calm.
- **Comes back after a restart.** If the phone closes the app mid-ride, opening it puts you straight back in the ride.

Alert distances are tuned to the kind of trip:

| Trip | Alert when someone is further than |
|---|---|
| Family outing | 100 m |
| Tour group | 150 m |
| Trek or hike | 200 m |
| Pilgrimage | 300 m |
| Bike ride | 500 m |
| Road trip | 2 km |

## Install (Android)

1. Open the [latest release](https://github.com/deepakraaaj/Thodari/releases/latest) on your phone and download the `.apk`.
2. Open it. Android will ask you to allow installs from your browser or files app. Allow it once.
3. Open Thodari, enter your name, and start or join a ride.

When you start your first ride, Thodari asks for location, notifications and permission to keep running in the background. All three are needed for alerts to arrive with the phone locked.

The app is a preview build that you install yourself. It is not on the Play Store yet.

## Privacy

- Your location is shared only with people who have your ride code, and only while a ride is on. Ending the ride stops sharing at once.
- There are no accounts. Your name and colour stay on your phone and are sent along with your position.
- Positions and voice notes live on the relay only briefly. Riders are forgotten after 12 hours of silence, and voice notes after 30 minutes.

## How it works

```
 phone ◀──live link──▶ Cloudflare Worker ──▶ one Durable Object per ride
                                            (passes positions and voice
                                             straight on, remembers only the
                                             latest position of each rider)
```

- **App:** React, TypeScript and Vite, packaged for Android and iOS with Capacitor.
- **Map:** Leaflet with OpenStreetMap tiles.
- **Background location:** `@capacitor-community/background-geolocation`, plus a small native plugin that asks for the right permissions in-app and posts lock-screen alerts.
- **Relay:** a Cloudflare Worker with one Durable Object per ride, on the free plan. Phones keep one live connection that passes positions and voice straight to the others; the relay sleeps between messages. If the connection drops, they fall back to small requests until it's back.
- **Accuracy:** noisy GPS fixes are filtered and smoothed on the phone. Separation is measured to the *nearest* other rider, so a long line of riders doesn't cause false alerts.

## Run it yourself

Requires Node 18+, and for Android builds the Android SDK and JDK 17.

```bash
git clone https://github.com/deepakraaaj/Thodari.git
cd Thodari
npm install
```

**1. Relay** (free Cloudflare account):

```bash
cd relay && npm install
npm run dev                             # local relay on http://127.0.0.1:8787
npx wrangler login && npm run deploy    # or deploy; prints your workers.dev URL
```

**2. App.** Create `.env` in the project root (see `.env.example`):

```env
VITE_RELAY_URL=https://<your-relay>.workers.dev
```

```bash
npm run dev          # web version on http://localhost:5173
```

**3. Android APK:**

```bash
npm run build && npx cap sync android
cd android && JAVA_HOME=/path/to/jdk-17 ./gradlew assembleDebug
# APK: android/app/build/outputs/apk/debug/app-debug.apk
```

More detail on phone builds is in [RUN.md](RUN.md).

## Roadmap

- Own map tiles and place names on the same Cloudflare account, for heavy use
- Night map for evening rides, and an option to keep the screen on when the phone is on a handlebar mount
- Play Store release
- iOS build and TestFlight
