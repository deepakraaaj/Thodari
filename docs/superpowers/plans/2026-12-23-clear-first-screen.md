# Clear First Screen Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A newcomer understands Thodari from the first screen's moving pictures, and Home shows what each option does.

**Architecture:** Drawings are plain React SVG parts. A pure function maps elapsed time to scene and progress; one component draws it. Welcome and Home use those parts; the ride logic is untouched.

**Tech Stack:** React 18, TypeScript, Vite, Vitest, Capacitor 6 (Android)

**Spec:** docs/superpowers/specs/2026-12-23-clear-first-screen-design.md

## Global Constraints

- Works offline: font bundled, pictures in SVG, no image downloads.
- Reduced motion: still pictures, switched by the dots.
- Copy exactly as in the spec. No emoji in UI.
- Invite links and going back into an unfinished ride work as before.

## Review Focus

- Invite link opened before a name is saved: invited heading, then join screen with the code.
- Name of one letter or only spaces: Start stays disabled.
- Small screen or open keyboard: name field and Start can be reached.
- Long name on Home: heading area does not overflow.
- Long labels in the new font on ride screens and sheets: no cut-off text.

### Task 1: Font across the app

**Files:** Modify `package.json`, `src/main.tsx`, `src/styles/global.css`, every component with a font weight.

- [ ] Replace `@fontsource-variable/nunito` with `@fontsource-variable/plus-jakarta-sans`.
- [ ] Weights: 900 to 700, 800 to 600, 700 and 600 to 500; `.gt-h1`, `.gt-h2` 800. `.gt-btn` normal capitals. `--gt-mute` `#5F6F68`.
- [ ] `npx tsc --noEmit` passes.

### Task 2: Pictures

**Files:** Create `src/utils/story.ts`, `src/utils/story.test.ts`, `src/components/pictures/art.tsx`, `src/components/pictures/Story.tsx`, `src/components/pictures/HomePictures.tsx`.

**Produces:** `SCENE_MS = 5200`; `storyAt(first: number, elapsedMs: number, count: number): { scene: number; t: number }`; `<Story invited />`; `<TrackPicture/> <GroupPicture/> <CodePicture/> <WakePicture/>`; `<ArtDefs/>`.

- [ ] Test `storyAt`: starts at `first`, `t` runs 0 to 1, moves on after `SCENE_MS`, wraps to 0, stays on 0 when `count` is 1. See it fail, then implement.
- [ ] Draw the parts as in the approved mockup.

### Task 3: Screens

**Files:** Modify `src/screens/WelcomeScreen.tsx`, `src/screens/HomeScreen.tsx`, `src/screens/CreateRoomScreen.tsx`.

- [ ] Welcome: one form with `<Story>`, name, Start or Continue, privacy line.
- [ ] Home: new heading, picture cards, active alarm first, "Travelling alone?", no empty box.
- [ ] Create: `setDefaultContext(context)` once the ride is made.

### Task 4: Opening screen

**Files:** Create `src/components/Loading.tsx`. Modify `src/App.tsx`.

- [ ] `<Loading onDone />` in place of the routes, 2400 ms or a tap; skipped with a ride, a running alarm or an invite.

### Task 5: Check

- [ ] Type check, tests and build pass.
- [ ] Headless Chrome: every case in the spec's Checks and Review Focus.
- [ ] Build the APK, update the phone without clearing data, look at Home there.
