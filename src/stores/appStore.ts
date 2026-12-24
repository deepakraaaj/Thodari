import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type {
  AppUser,
  ActiveRoom,
  RoomListItem,
  GroupState,
  RawPosition,
  ActiveTrip,
  PrivacyMode,
  AlertPreference,
  GroupPin,
  GroupMessage,
  RideSetup,
  GroupContext,
} from '../types';
import type { Person, SharedPlace, SyncUser } from '../services/relayClient';
import type { LatLng } from '../services/roadRoute';

/** What the post-ride screen shows: measured on this phone during the ride. */
export interface RideStats {
  code: string;
  startedAt: number;
  distanceM: number;
  maxRiders: number;
  alerts: number;
  separated: boolean; // so a restart mid-separation doesn't count it twice
  lastLat: number | null;
  lastLng: number | null;
}

export interface RideSummary {
  name: string;
  context: GroupContext;
  startedAt: number;
  endedAt: number;
  distanceM: number;
  maxRiders: number;
  alerts: number;
  /** Meeting one friend: who, and whether we got together. */
  meetup?: { friend: string; met: boolean };
}

/** "Wake me near my stop": a pinned place and how early to ring. Works offline once set. */
export interface Destination {
  lat: number;
  lng: number;
  name: string | null;   // looked up once while online; null offline
  alertM: number;        // ring when this close
  startM: number | null; // distance when the trip started, for the progress bar
  rang: boolean;
}

/** A regular stop (Home, Office…) for one-tap wake-up alarms. */
export interface SavedPlace {
  id: string;
  label: string;
  lat: number;
  lng: number;
  alertM: number;
}

/** Where I'm meeting watched friends. null in the store = my live position. */
export interface MeetPoint {
  lat: number;
  lng: number;
  name: string | null;
}

/** "Alert me as friends get close": who, at which distances, and what has rung so far. */
/** One friend alert: a distance from the meeting point, or a pinned place on their way. */
export interface Breakpoint {
  m: number;          // distance from the meeting point; with `at`, that stop's fence (0 = the default, see fenceOf)
  at?: MeetPoint;     // pinned place on their way
}

export interface FriendWatch {
  roomId: string;                    // the ride it was set in; dropped on joining another
  friendIds: string[];
  breakpoints: Breakpoint[];         // route order; the last one is the alarm
  fired: Record<string, number>;     // friendId → breakpoints already passed
  ringing: { name: string; text: string } | null; // final alarm showing
  line?: LatLng[];                   // the road through the stops, as drawn at setup
}

/** The friend alert sheet's unsaved choices; kept while pinning places on the map. */
export interface FriendDraft {
  friendIds: string[];
  meet: MeetPoint | null;            // null = where I am
  rows: { m: string; at?: MeetPoint }[];   // m = metres; with `at`, the stop's fence
  line?: LatLng[];                   // the road through the stops; missing = not known
}

/** Can this phone's position be known? denied = not allowed for the app, off = the phone's switch. */
export type LocationState = 'unknown' | 'on' | 'denied' | 'off';

/** Have I got to the ride's shared place, and do the others know? (services/reach.ts) */
export interface MyReach {
  placeId: string;
  state: 'set' | 'armed' | 'reached' | 'here' | 'told';
  cid: string;
}

/** "I've left", still to be told to a ride so friends stop seeing me there. */
export interface PendingLeft { roomId: string; user: SyncUser; at: number }

/** Which set of Thodari's own tones plays (tones/README.md). */
export type ToneStyle = 'game' | 'kuthu' | 'night';

interface AppState {
  // Auth
  user: AppUser | null;
  isAuthLoading: boolean;

  // Room
  activeRoom: ActiveRoom | null;
  roomList: RoomListItem[];

  // Room realtime state
  groupState: GroupState | null;
  people: Person[];                  // everyone who said whether they're sharing, me included

  // My tracking state
  myPosition: RawPosition | null;
  isTracking: boolean;
  isPaused: boolean;
  pausedUntil: number | null;        // sharing starts again by itself then, also after a restart
  pendingLeft: PendingLeft[];        // rides I left whose relay hasn't confirmed it
  voiceCursor: { roomId: string; at: number } | null; // clips and notes already received (relay clock)
  locationState: LocationState;
  place: (SharedPlace & { roomId: string }) | null; // where we're all going
  myReach: MyReach | null;

  // Ride setup
  rideSetup: RideSetup;

  // Wake-up alarm (solo trip or inside a ride)
  destination: Destination | null;
  savedPlaces: SavedPlace[];

  // Friend approach alert (inside a ride)
  meetPoint: MeetPoint | null;
  friendWatch: FriendWatch | null;
  friendDraft: FriendDraft | null;   // not persisted
  alertsArmedFor: string | null;     // "Meet a friend" ride whose alerts were switched on for me
  metFriend: string | null;          // asking "You've met …! Stop sharing?" (not persisted)

  // Trip
  activeTrip: ActiveTrip | null;

  // Pins & messages
  pins: GroupPin[];
  messages: GroupMessage[];

  // UI flags
  isAlertsMuted: boolean;
  alertPreference: AlertPreference;
  toneStyle: ToneStyle;
  // The activity picked at onboarding; preselected when creating a ride
  defaultContext: GroupContext;
  lastRide: RideSummary | null;
  /** Running stats for the active ride; saved so an app restart does not lose them */
  rideStats: RideStats | null;

  // Actions — auth
  setUser: (user: AppUser | null) => void;
  setAuthLoading: (v: boolean) => void;

  // Actions — rooms
  setActiveRoom: (room: ActiveRoom | null) => void;
  setRoomList: (list: RoomListItem[]) => void;
  addRoomToList: (item: RoomListItem) => void;

  // Actions — realtime state
  setGroupState: (state: GroupState) => void;

  // Actions — tracking
  setMyPosition: (pos: RawPosition) => void;
  setIsTracking: (v: boolean) => void;
  setIsPaused: (v: boolean) => void;

  // Actions — ride setup
  setRideSetup: (setup: Partial<RideSetup>) => void;
  setPrivacyMode: (mode: PrivacyMode) => void;

  // Actions — friend approach alert
  setMeetPoint: (p: MeetPoint | null) => void;
  setFriendWatch: (w: FriendWatch | null) => void;
  setFriendDraft: (d: FriendDraft | null) => void;

  // Actions — trip
  setActiveTrip: (trip: ActiveTrip | null) => void;

  // Actions — pins & messages
  setPins: (pins: GroupPin[]) => void;
  addPin: (pin: GroupPin) => void;
  setMessages: (msgs: GroupMessage[]) => void;
  addMessage: (msg: GroupMessage) => void;

  // Actions — UI
  setAlertsMuted: (v: boolean) => void;
  setAlertPreference: (pref: AlertPreference) => void;
  setDefaultContext: (ctx: GroupContext) => void;
  setLastRide: (ride: RideSummary | null) => void;
  setRideStats: (stats: RideStats | null) => void;
  setDestination: (d: Destination | null) => void;
  savePlace: (p: SavedPlace) => void;
  removePlace: (id: string) => void;

  // Reset on leave
  resetRideState: () => void;
}

const DEFAULT_RIDE_SETUP: RideSetup = {
  privacyMode:     'full',
  alertPreference: 'haptic',
  destinationLat:  null,
  destinationLng:  null,
  destinationName: null,
};

/** Every position updates the store, but rarely anything that's saved: don't write the same text again. */
export function onlyChanges(storage: Storage): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  let saved: string | null = null;
  return {
    getItem: (key) => (saved = storage.getItem(key)),
    setItem: (key, text) => {
      if (text === saved) return;
      storage.setItem(key, text);
      saved = text;
    },
    removeItem: (key) => { storage.removeItem(key); saved = null; },
  };
}

export const useAppStore = create<AppState>()(
  persist(
    (set) => ({
      user:               null,
      isAuthLoading:      true,
      activeRoom:         null,
      roomList:           [],
      groupState:         null,
      people:             [],
      locationState:      'unknown',
      place:              null,
      myReach:            null,
      myPosition:         null,
      isTracking:         false,
      isPaused:           false,
      pausedUntil:        null,
      pendingLeft:        [],
      voiceCursor:        null,
      rideSetup:          DEFAULT_RIDE_SETUP,
      activeTrip:         null,
      pins:               [],
      messages:           [],
      isAlertsMuted:      false,
      alertPreference:    'haptic',
      toneStyle:          'game',
      defaultContext:     'biker',
      lastRide:           null,
      rideStats:          null,
      destination:        null,
      savedPlaces:        [],
      meetPoint:          null,
      friendWatch:        null,
      friendDraft:        null,
      alertsArmedFor:     null,
      metFriend:          null,

      setUser:           (user) => set({ user }),
      setAuthLoading:    (v)    => set({ isAuthLoading: v }),

      // Friend alerts and a pause belong to the ride they were set in
      setActiveRoom:     (room) => set((s) => ({
        activeRoom: room,
        friendWatch: s.friendWatch && room && s.friendWatch.roomId !== room.id ? null : s.friendWatch,
        ...(room?.id !== s.activeRoom?.id && { isPaused: false, pausedUntil: null }),
      })),
      setRoomList:       (list) => set({ roomList: list }),
      addRoomToList:     (item) =>
        set((s) => ({
          roomList: [item, ...s.roomList.filter((r) => r.id !== item.id)].slice(0, 20),
        })),

      setGroupState: (state) => set({ groupState: state }),

      setMyPosition: (pos) => set({ myPosition: pos }),
      setIsTracking: (v)   => set({ isTracking: v }),
      setIsPaused:   (v)   => set({ isPaused: v }),

      setRideSetup: (setup) =>
        set((s) => ({ rideSetup: { ...s.rideSetup, ...setup } })),
      setPrivacyMode: (mode) =>
        set((s) => ({ rideSetup: { ...s.rideSetup, privacyMode: mode } })),

      setActiveTrip: (trip) => set({ activeTrip: trip }),

      setPins:    (pins) => set({ pins }),
      addPin:     (pin)  => set((s) => ({ pins: [pin, ...s.pins] })),
      setMessages: (msgs) => set({ messages: msgs }),
      addMessage:  (msg)  =>
        set((s) => ({ messages: [msg, ...s.messages].slice(0, 200) })),

      setAlertsMuted:      (v)    => set({ isAlertsMuted: v }),
      setAlertPreference:  (pref) => set({ alertPreference: pref }),
      setDefaultContext:   (ctx)  => set({ defaultContext: ctx }),
      setLastRide:         (ride) => set({ lastRide: ride }),
      setRideStats:        (stats) => set({ rideStats: stats }),
      setDestination:      (d)     => set({ destination: d }),
      savePlace:   (p)  => set((s) => ({ savedPlaces: [p, ...s.savedPlaces.filter((x) => x.label.toLowerCase() !== p.label.toLowerCase())].slice(0, 10) })),
      setMeetPoint:   (p) => set({ meetPoint: p }),
      setFriendWatch: (w) => set({ friendWatch: w }),
      setFriendDraft: (d) => set({ friendDraft: d }),
      removePlace: (id) => set((s) => ({ savedPlaces: s.savedPlaces.filter((x) => x.id !== id) })),

      resetRideState: () =>
        set({
          activeRoom:         null,
          groupState:         null,
          people:             [],
          place:              null,
          myReach:            null,
          myPosition:         null,
          isTracking:         false,
          isPaused:           false,
          pausedUntil:        null,
          voiceCursor:        null,
          rideStats:          null,
          activeTrip:         null,
          pins:               [],
          messages:           [],
          rideSetup:          DEFAULT_RIDE_SETUP,
          friendWatch:        null,
          friendDraft:        null,
          meetPoint:          null,
          metFriend:          null,
        }),
    }),
    {
      name: 'gt-storage',
      storage: createJSONStorage(() => onlyChanges(localStorage)),
      partialize: (state) => ({
        user: state.user,
        roomList: state.roomList,
        alertPreference: state.alertPreference,
        toneStyle: state.toneStyle,
        defaultContext: state.defaultContext,
        lastRide: state.lastRide,
        // Survive the OS killing the app mid-ride: reopening goes straight back in
        activeRoom: state.activeRoom,
        rideStats: state.rideStats,
        destination: state.destination,
        savedPlaces: state.savedPlaces,
        meetPoint: state.meetPoint,
        friendWatch: state.friendWatch,
        place: state.place,
        myReach: state.myReach,
        alertsArmedFor: state.alertsArmedFor,
        pausedUntil: state.pausedUntil,
        pendingLeft: state.pendingLeft,
        voiceCursor: state.voiceCursor,
      }),
    }
  )
);
