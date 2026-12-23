import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAppStore } from '../stores/appStore';
import { useLocation as useRideLocation } from '../hooks/useLocation';
import { useGroupState } from '../hooks/useGroupState';
import { useRideStats } from '../hooks/useRideStats';
import { MapView } from '../components/map/MapView';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { SeparationAlert } from '../components/awareness/SeparationAlert';
import { PushToTalk } from '../components/communication/PushToTalk';
import { RiderSheet } from '../components/ride/RiderSheet';
import { RideSettingsSheet } from '../components/ride/RideSettingsSheet';
import { FriendAlertSheet } from '../components/ride/FriendAlertSheet';
import { Icon } from '../components/ui/Icon';
import { AvatarStack } from '../components/ui/kit';
import { haversineMeters, formatDistance } from '../utils/math';
import { endRide, etaOf } from '../services/meetup';
import { shareInvite } from '../utils/invite';
import type { MemberLocation } from '../types';

type Tone = 'ok' | 'slow' | 'warn' | 'idle';

export function ActiveRideScreen() {
  const navigate = useNavigate();
  const activeRoom = useAppStore((s) => s.activeRoom);
  const user = useAppStore((s) => s.user);
  const myPosition = useAppStore((s) => s.myPosition);
  const isPaused = useAppStore((s) => s.isPaused);
  const destination = useAppStore((s) => s.destination);
  const friendWatch = useAppStore((s) => s.friendWatch);
  const meetPoint = useAppStore((s) => s.meetPoint);
  const [params, setParams] = useSearchParams();
  const { members } = useGroupState();
  const { stop, pause5Min, resume } = useRideLocation();
  useRideStats();

  // ?sheet=friends: back from pinning the meeting point on the map
  const [sheet, setSheet] = useState<'riders' | 'settings' | 'friends' | null>(params.get('sheet') === 'friends' ? 'friends' : null);
  useEffect(() => { if (params.has('sheet')) setParams({}, { replace: true }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const [following, setFollowing] = useState(true);
  const [recenter, setRecenter] = useState(0);
  // How far down the status chip + alert card reach, so the map keeps riders visible below them
  const alertRef = useRef<HTMLDivElement>(null);
  const [topInset, setTopInset] = useState(0);
  useEffect(() => {
    const el = alertRef.current;
    if (!el) return;
    const measure = () => setTopInset(Math.round(el.getBoundingClientRect().bottom));
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    return () => ro.disconnect();
  }, [activeRoom]);

  useEffect(() => {
    if (!activeRoom) navigate('/', { replace: true });
  }, [activeRoom, navigate]);

  if (!activeRoom || !user) return null;

  const others = members.filter((m) => m.userId !== user.id);
  const mine = members.find((m) => m.userId === user.id);
  const status = describe(others, myPosition, isPaused, mine?.status === 'separated', !meetPoint);

  const end = async () => {
    setSheet(null);
    await endRide();
    await stop();
    navigate('/post-ride', { replace: true });
  };

  const people = [
    { name: user.display_name, color: user.avatar_color },
    ...others.map((m) => ({ name: m.displayName, color: m.status === 'offline' ? '#B5BFBA' : m.avatarColor })),
  ];

  return (
    <div className="ride">
      <div className="ride-map">
        <ErrorBoundary fallback={<div className="ride-map-fallback">Map unavailable. Tracking and alerts still work.</div>}>
          <MapView recenterSignal={recenter} onFollowChange={setFollowing} onMemberTap={() => setSheet('riders')} topInset={topInset} />
        </ErrorBoundary>
      </div>

      <div className="ride-top">
        <button
          className={`ride-status ride-status--${status.tone}`}
          onClick={() => (status.tone === 'idle' && others.length === 0 ? shareInvite(activeRoom.code) : setSheet('riders'))}
        >
          <span className="ride-status-dot" />
          <span className="ride-status-text">{status.text}</span>
          {status.action && <span className="ride-status-action">{status.action}</span>}
        </button>
        <button className="gt-icon-btn gt-icon-btn--float" onClick={() => setSheet('settings')} aria-label="Ride settings">
          <Icon name="settings" size={22} />
        </button>
      </div>

      <div className="ride-alert" ref={alertRef}>
        <SeparationAlert />
      </div>

      <div className="ride-chips">
        {destination && !destination.rang && (
          <button className="ride-wake" onClick={() => setSheet('settings')}>
            <Icon name="alarm" size={16} weight="fill" />
            {myPosition ? `${formatDistance(haversineMeters(myPosition.lat, myPosition.lng, destination.lat, destination.lng))} to your stop` : 'Wake-up alarm on'}
          </button>
        )}
        {!friendWatch && others.length > 0 && (
          <button className="ride-wake ride-wake--cta" onClick={() => setSheet('friends')}>
            <Icon name="bell" size={18} weight="fill" /> {others.length === 1 ? `Alert me when ${first(others[0])} is close` : 'Alert me when friends are close'}
          </button>
        )}
        {friendWatch && others
          .filter((m) => friendWatch.friendIds.includes(m.userId) && (friendWatch.fired[m.userId] ?? 0) < friendWatch.breakpoints.length)
          .map((m) => {
            const target = meetPoint ?? myPosition;
            const staleMin = Math.floor((Date.now() - m.timestamp) / 60000);
            const text = staleMin >= 2 ? `last seen ${staleMin} min ago`
              : target ? `${formatDistance(haversineMeters(m.lat, m.lng, target.lat, target.lng))} to ${meetPoint ? `meeting point${etaText(m)}` : 'you'}` : 'on the way';
            return (
              <button key={m.userId} className="ride-wake" onClick={() => setSheet('friends')}>
                <Icon name="bell" size={16} weight="fill" /> {first(m)} · {text}
              </button>
            );
          })}
      </div>

      <div className="ride-dock">
        <button className="ride-riders" onClick={() => setSheet('riders')} aria-label="See all riders">
          <AvatarStack people={people} size={30} max={3} />
          <span className="ride-riders-count">{people.length}</span>
        </button>
        <PushToTalk />
        <button
          className={`gt-icon-btn gt-icon-btn--float ride-recenter ${following ? 'ride-recenter--on' : ''}`}
          onClick={() => setRecenter((n) => n + 1)}
          aria-label="Show the whole group"
        >
          <Icon name="crosshair" size={22} weight={following ? 'bold' : 'fill'} />
        </button>
      </div>

      {sheet === 'riders' && <RiderSheet onClose={() => setSheet(null)} />}
      {sheet === 'settings' && (
        <RideSettingsSheet onClose={() => setSheet(null)} onPause={pause5Min} onResume={resume} onEnd={end} onFriends={() => setSheet('friends')} />
      )}
      {sheet === 'friends' && <FriendAlertSheet onClose={() => setSheet(null)} />}

      <style>{`
        .ride { position: relative; height: 100%; overflow: hidden; background: #EEF1EC; }
        .ride-map { position: absolute; inset: 0; z-index: 0; }
        .ride-map-fallback { height: 100%; display: flex; align-items: center; justify-content: center; padding: 40px; text-align: center; font-weight: 600; color: var(--gt-mute); }
        .ride-top { position: absolute; z-index: 10; top: calc(var(--safe-top) + 12px); left: 14px; right: 14px; display: flex; gap: 10px; align-items: center; }
        .ride-status { flex: 1; min-width: 0; min-height: 46px; display: flex; align-items: center; gap: 10px; padding: 0 16px; border-radius: 99px; background: #fff;
          box-shadow: 0 6px 18px rgba(17, 32, 26, .16); font-weight: 700; font-size: 14.5px; text-align: left; transition: transform .1s; }
        .ride-status:active { transform: scale(.98); }
        .ride-status-dot { width: 10px; height: 10px; border-radius: 50%; flex-shrink: 0; background: var(--gt-em); box-shadow: 0 0 0 4px var(--gt-em-soft); }
        .ride-status--slow .ride-status-dot { background: var(--gt-sun); box-shadow: 0 0 0 4px var(--gt-sun-soft); }
        .ride-status--warn { background: var(--gt-warn); color: #fff; }
        .ride-status--warn .ride-status-dot { background: #fff; box-shadow: 0 0 0 4px rgba(255,255,255,.3); animation: gt-pulse-dot 1.2s ease-in-out infinite; }
        .ride-status--idle .ride-status-dot { background: var(--gt-faint); box-shadow: 0 0 0 4px var(--gt-line); }
        .ride-status-text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .ride-status-action { font-size: 12px; letter-spacing: .06em; text-transform: uppercase; color: var(--gt-em-d); white-space: nowrap; }
        @keyframes gt-pulse-dot { 50% { transform: scale(.7); } }
        .ride-alert { position: absolute; z-index: 9; top: calc(var(--safe-top) + 70px); left: 12px; right: 12px; display: flex; justify-content: center; pointer-events: none; }
        .ride-dock { position: absolute; z-index: 10; left: 14px; right: 14px; bottom: calc(var(--safe-bottom) + 14px);
          display: grid; grid-template-columns: 1fr auto 1fr; align-items: end; }
        .ride-riders { justify-self: start; display: flex; align-items: center; gap: 8px; padding: 6px 14px 6px 6px; border-radius: 99px; background: #fff;
          box-shadow: 0 6px 18px rgba(17, 32, 26, .16); margin-bottom: 22px; transition: transform .1s; }
        .ride-riders:active { transform: scale(.95); }
        .ride-riders-count { font-weight: 700; font-size: 15px; }
        .ride-recenter { justify-self: end; margin-bottom: 22px; }
        .ride-recenter--on { color: var(--gt-mute); }
        .ride-chips { position: absolute; z-index: 10; left: 14px; right: 14px; bottom: calc(var(--safe-bottom) + 132px); display: flex; flex-direction: column; align-items: center; gap: 8px; pointer-events: none; }
        .ride-wake { pointer-events: auto; max-width: 100%; overflow: hidden; text-overflow: ellipsis; display: inline-flex; align-items: center; gap: 6px;
          padding: 8px 14px; border-radius: 99px; background: var(--gt-ink); color: #fff; font-weight: 700; font-size: 13.5px; white-space: nowrap; box-shadow: 0 6px 18px rgba(17,32,26,.22); }
        .ride-wake--cta { padding: 12px 18px; font-size: 15px; }
        .ride-wake svg { color: var(--gt-sun); }
        .ride .ptt-label { background: rgba(255,255,255,.92); padding: 3px 10px; border-radius: 99px; }
      `}</style>
    </div>
  );
}

function describe(others: MemberLocation[], me: { lat: number; lng: number } | null, paused: boolean, meAway: boolean, toMe: boolean): { tone: Tone; text: string; action?: string } {
  if (paused) return { tone: 'idle', text: 'Sharing paused for 5 min' };
  if (others.length === 0) return { tone: 'idle', text: 'Waiting for your group', action: 'Invite' };

  const away = (m: MemberLocation) => (me ? ` is ${formatDistance(haversineMeters(me.lat, me.lng, m.lat, m.lng))} away` : ' got separated');
  const separated = others.filter((m) => m.status === 'separated');
  if (separated.length === 1) return { tone: 'warn', text: `${first(separated[0])}${away(separated[0])}` };
  if (meAway && others.filter((m) => m.status === 'together').length >= 2) return { tone: 'warn', text: "You're away from the group" };
  if (separated.length > 1) return { tone: 'warn', text: `${separated.length} riders are away from the group` };

  const slow = others.filter((m) => m.status === 'slow');
  if (slow.length === 1) return { tone: 'slow', text: `${first(slow[0])} is falling behind` };
  if (slow.length > 1) return { tone: 'slow', text: `${slow.length} riders are falling behind` };

  const coming = others.filter((m) => m.status === 'coming');
  if (coming.length === 1) return { tone: 'ok', text: `${first(coming[0])} is ${me ? `${formatDistance(haversineMeters(me.lat, me.lng, coming[0].lat, coming[0].lng))} away${toMe ? etaText(coming[0]) : ''}` : 'on the way'}` };
  if (coming.length > 1) return { tone: 'ok', text: `${coming.length} riders on the way` };

  const live = others.filter((m) => m.status !== 'offline');
  if (live.length === 0) return { tone: 'idle', text: 'Your group has no signal right now' };
  return { tone: 'ok', text: live.length === 1 ? `You and ${first(live[0])} are together` : `All ${live.length + 1} of you together` };
}

const etaText = (m: MemberLocation) => { const min = etaOf(m); return min ? ` · about ${min} min` : ''; };
const first = (m: MemberLocation) => m.displayName.split(' ')[0];
