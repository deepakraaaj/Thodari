/**
 * "Meet a friend" on autopilot, run on every member list (so it works with the phone locked):
 * arms the alerts when the friend joins, estimates their arrival, and stops sharing once we've met.
 */
import { Capacitor } from '@capacitor/core';
import { haversineMeters } from '../utils/math';
import { isMeetup } from '../utils/meetup';
import { useAppStore, type MeetPoint } from '../stores/appStore';
import type { MemberLocation } from '../types';
import { stopAlarm } from './arrival';
import { DEFAULT_BREAKPOINTS, startFriendWatch } from './friendWatch';
import { stopTracking } from './geoSync';
import { sendLeft } from './locationBroadcast';
import { addSample, etaMinutes, newMet, stepMet, TOGETHER_M, type Met, type Sample } from './meetupLogic';
import { RidePermissions } from './ridePermissions';
import { rideTotals } from './rideTotals';

const MET_NOTIFICATION_ID = 7304;
const SAMPLE_EVERY_MS = 5_000;
const FRESH_MS = 2 * 60_000;

let _room = '';
let _samples = new Map<string, Sample[]>();
let _measuredTo: MeetPoint | null = null;
let _met: Met = newMet;
let _friend: { friend: string; met: boolean } | undefined; // for the summary, even if they leave first

export function checkMeetup(members: MemberLocation[]): void {
  const { activeRoom, user, myPosition, meetPoint, friendWatch, alertsArmedFor } = useAppStore.getState();
  if (!activeRoom || !user) return;
  if (_room !== activeRoom.id) { _room = activeRoom.id; _samples = new Map(); _met = newMet; _friend = undefined; }
  const others = members.filter((m) => m.userId !== user.id);
  const now = Date.now();

  // Arrival estimates, for any ride
  if (_measuredTo !== meetPoint) { _measuredTo = meetPoint; _samples = new Map(); }
  const target = meetPoint ?? myPosition;
  for (const m of others) {
    const samples = _samples.get(m.userId) ?? [];
    if (!target || (samples.length && now - samples[samples.length - 1].at < SAMPLE_EVERY_MS)) continue;
    _samples.set(m.userId, addSample(samples, { at: now, m: haversineMeters(m.lat, m.lng, target.lat, target.lng) }));
  }

  if (!isMeetup(activeRoom.name)) return;
  if (others.length === 0) endIfTheyLeft(activeRoom.code, user.id);
  if (others.length !== 1) return;
  const friend = others[0];

  // The one who started it is waiting: arm the alerts once (turning them off stays off).
  // The friend is the one travelling; an alarm on their phone would only distract them.
  if (activeRoom.myRole === 'organizer' && alertsArmedFor !== activeRoom.id) {
    useAppStore.setState({ alertsArmedFor: activeRoom.id });
    if (!friendWatch) {
      useAppStore.setState({ meetPoint: null }); // a place left over from an earlier ride
      startFriendWatch([friend.userId], DEFAULT_BREAKPOINTS, activeRoom.id);
    }
  }

  const apart = myPosition && friend.status !== 'offline'
    ? haversineMeters(friend.lat, friend.lng, myPosition.lat, myPosition.lng) : null;
  const wasMet = _friend?.met || (apart !== null && apart <= TOGETHER_M);
  _friend = { friend: friend.displayName.split(' ')[0], met: wasMet };
  const { met, event } = stepMet(_met, apart, now);
  _met = met;
  const name = friend.displayName.split(' ')[0];
  const showing = met.askedAt !== null ? name : null;
  if (useAppStore.getState().metFriend !== showing) useAppStore.setState({ metFriend: showing });
  if (event === 'ask') notify(`You've met ${name}!`, 'Location sharing stops in 5 minutes. Open Thodari to keep it on.');
  if (event === 'end') {
    endRide();
    useAppStore.getState().resetRideState();
    notify('Location sharing stopped', `You've met ${name}, so Thodari switched itself off.`);
  }
}

/** One friend, and they ended it: so do I, as promised on joining. Losing signal isn't ending it. */
function endIfTheyLeft(code: string, myId: string): void {
  const { people, rideStats, friendWatch } = useAppStore.getState();
  const friends = people.filter((p) => p.id !== myId);
  if (friends.length !== 1 || friends[0].st !== 'left') return;
  // Left before I (re)joined: they may be coming back too
  if (!_friend && !(rideStats?.code === code && friends[0].ts > rideStats.startedAt)) return;
  if (friendWatch?.ringing) return; // let the alarm be heard; checked again within half a minute
  const name = friends[0].name.split(' ')[0];
  endRide();
  useAppStore.getState().resetRideState();
  if (Capacitor.getPlatform() === 'android') {
    RidePermissions.notifyAlert({ id: MET_NOTIFICATION_ID, title: `${name} stopped sharing`, body: 'So your location sharing has stopped too.' }).catch(() => {});
  }
}

/** Minutes until they reach the meeting point (or me), or null when there's no good guess. */
export function etaOf(m: MemberLocation): number | null {
  return Date.now() - m.timestamp > FRESH_MS ? null : etaMinutes(_samples.get(m.userId) ?? []);
}

/** "You've met" dismissed: ask again only if they part and meet again. */
export function keepSharing(): void {
  _met = newMet;
  useAppStore.setState({ metFriend: null });
}

/** Saves the summary and stops sharing. The caller decides which screen comes next. */
export function endRide(): Promise<void> {
  const { activeRoom, friendWatch, setLastRide } = useAppStore.getState();
  if (activeRoom) setLastRide({ name: activeRoom.name, context: activeRoom.context, ...rideTotals(), meetup: isMeetup(activeRoom.name) && _room === activeRoom.id ? _friend : undefined });
  if (friendWatch?.ringing) stopAlarm();
  _room = '';
  sendLeft();
  useAppStore.setState({ metFriend: null });
  return stopTracking();
}

function notify(title: string, body: string): void {
  if (document.visibilityState === 'hidden' && Capacitor.getPlatform() === 'android') {
    RidePermissions.notifyAlert({ id: MET_NOTIFICATION_ID, title, body, tone: 'met', style: useAppStore.getState().toneStyle }).catch(() => {});
  }
}
