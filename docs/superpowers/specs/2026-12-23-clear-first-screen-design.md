# Clear first screen — design

Date: 2026-12-23 · Status: approved

## Why

People open Thodari and can't tell what it is for. The first screen shows a mascot, a slogan and
the meaning of the name, but never says "see your friends live on a map". Home then asks "What do
you want to do?" before anyone knows what the app does.

**Success:** someone who has never heard of Thodari can say what it does after a few seconds on
the first screen, and reaches Home with one name field and one tap.

## Approaches considered

- **A. Say it and show it on one screen (chosen).** Picture, plain sentence, name, Start.
  Refined after feedback to explain more with pictures: the picture acts out all three jobs.
- B. Swipeable three-scene tour. Explains everything, but many people skip tours and it keeps
  four steps.
- C. No welcome screen; ask for a name on the first action. Fastest, but Home must do all the
  explaining.

## Design

### Welcome: four steps become one

Top to bottom:

1. Thodari wordmark.
2. A large drawn map that plays three short scenes by itself, about 5 seconds each, in a loop.
   Each ends with the alert the app would give:
   - A friend's pin comes along the road, distance counting down: "Asha is close!"
   - Three riders together, one drops back and turns red: "Ravi is falling behind"
   - Night, a bus nears a stop with a ring around it: "Wake up! Stop is near"

   Dots below switch scenes by tap; nobody has to swipe or wait to continue. Drawn in SVG, so it
   works offline. With reduced motion on, scenes are still pictures switched by the dots.
3. Heading: **See your friends live on a map**
4. A line that changes with the scene: "Watch a friend come to you. Your phone rings when they're
   close." / "Ride as a group. Get an alert if anyone falls behind." / "Sleep on the bus. An alarm
   wakes you before your stop."
5. Name field, placeholder "Your name". It does not open the keyboard by itself, because the
   keyboard would cover the explanation.
6. **Start** button, enabled from 2 letters, as today.
7. Privacy line with lock icon: "Only people in your ride see you, and only while it's on."

On small screens, or with the keyboard open, the page scrolls so the name field and Start stay
reachable.

**Opened from an invite link** (`?join=CODE`): heading "Your friend invited you", line "Add your
name to see each other live on a map", button "Continue". It then goes to the join screen with the
code filled in, as today.

**Removed:** the slogan screen, the travel-type step and the "how it works" step.

### Home: says what the app does

Simplified on request: the first version had a picture and a description on every action, which
was too much to take in.

- One heading: **Find your friends on the map**. No greeting.
- **Track a friend** is the big button, with a picture of a friend on the way.
- **Start a group ride** and **Join with a code** are plain rows below it, each an icon and a title.
- **Wake me near my stop** and the saved-place chips sit under their own label, **Travelling
  alone?**, with a picture of a night bus and a stop.
- When a wake-up alarm is on, its tile shows at the top of the actions, because it is running now.
- The "No rides yet" box goes. Recent rides appear once there are some: only
  the latest, with **See all** to show the rest and the delete buttons.

### How it works (added on request)

A play button (labelled How it works for screen readers) beside the profile picture on Home opens the same moving scenes. The
map fills the whole screen, with the words and **Got it** on a card at the bottom.

Scenes change by swiping anywhere, tapping the dots, or by themselves. The people are Deepak
(marked "you"), Deepu and Gopu. On the first screen the map grows to fill any spare height.

### Start a group ride

The travel-type question used to set the default ride type. This screen now remembers the last
type used instead. It starts on Bike ride, as the app does today.

### Opening screen (added on request while building)

- On a fresh start, about 2.4 seconds: mascot, wordmark and three lines appearing one by one.
  A tap skips it.
  - Easy on your battery: "Sends less when you're not moving"
  - Private and secure: "Encrypted, with no account needed"
  - Works in your pocket: "Alerts reach you with the phone locked"
- Never shown with a ride or wake-up alarm running, or when opened from an invite link.
- Only true claims. The connection is encrypted, but not end to end, so it never says that.

### Font and pictures

- **Plus Jakarta Sans** replaces Nunito across the whole app, bundled so it works offline.
- Text gets lighter: headings 800, titles and buttons 700, small text 500 to 600. Buttons use
  normal capitals ("Start"), not all capitals. The grey for small text gets darker, so lighter
  letters stay readable.
- Pictures show people with drawn faces and name labels, a map with roads, buildings, trees and
  water, a detailed bus, and alerts that look like phone notifications. Bell and clock are from
  Phosphor, the app's icon set.
- Faces are only in these pictures. The real map keeps coloured initials.

## Non-goals

- The layout of the ride screen, ride settings and friend alert sheet (they only get the font). These are the next, separate step.
- New features, or changes to how location sharing works.
- Changes for people who already have a name saved, other than the new Home.

## Must not break

- Invite links for people with and without a name saved.
- Going straight back into a ride that was never ended.

## Left to the builder

Exact drawing of the map picture, spacing and animation timing, using existing colours and kit
components.

## Checks

- Type check, build and existing tests pass.
- On the phone: first launch, first launch from an invite link, Home with and without recent
  rides, saved places and an active alarm; keyboard open on the name field.
- First launch is tested without wiping the name and rides already on the phone, unless agreed.
