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
import { PlaceCard } from '../components/ride/PlaceCard';
import { RideSettingsSheet } from '../components/ride/RideSettingsSheet';
import { FriendAlertSheet } from '../components/ride/FriendAlertSheet';
import { Icon } from '../components/ui/Icon';
import { AvatarStack } from '../components/ui/kit';
import { haversineMeters, formatDistance } from '../utils/math';
import { endRide, etaOf } from '../services/meetup';
import { endTalk, talkTo, unlockToMap, useLockedTalk } from '../services/lockedTalk';
import { shareInvite } from '../utils/invite';
import { canAsk, describeRide } from '../utils/rideStatus';
import { RemindButton } from '../components/ride/RideGate';
import type { MemberLocation } from '../types';

export function ActiveRideScreen() {
  const navigate = useNavigate();
  const activeRoom = useAppStore((s) => s.activeRoom);
  const user = useAppStore((s) => s.user);
  const myPosition = useAppStore((s) => s.myPosition);
  const isPaused = useAppStore((s) => s.isPaused);
  const destination = useAppStore((s) => s.destination);
  const friendWatch = useAppStore((s) => s.friendWatch);
  const people = useAppStore((s) => s.people);
  const meetPoint = useAppStore((s) => s.meetPoint);
  const [params, setParams] = useSearchParams();
  const { members } = useGroupState();
  const { stop, pause5Min, resume } = useRideLocation();
  useRideStats();
  const lockedTalk = useLockedTalk((s) => s.on);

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
  const friends = people.filter((p) => p.id !== user.id);
  const status = describeRide({
    others, people: friends, me: myPosition, paused: isPaused, meAway: mine?.status === 'separated',
    eta: (m) => (meetPoint ? '' : etaText(m)),
  });
  // Friends I can't see right now: a button to ask each where they are
  const unseen = [
    ...others.map((m) => ({ id: m.userId, name: m.displayName, m: m as MemberLocation | undefined })),
    ...friends.filter((p) => !others.some((m) => m.userId === p.id)).map((p) => ({ id: p.id, name: p.name, m: undefined })),
  ].filter(({ id, m }) => canAsk(friends.find((p) => p.id === id), m));

  const end = async () => {
    setSheet(null);
    await endRide();
    await stop();
    navigate('/post-ride', { replace: true });
  };

  const faces = [
    { name: user.display_name, color: user.avatar_color },
    ...others.map((m) => ({ name: m.displayName, color: m.status === 'offline' ? '#B5BFBA' : m.avatarColor })),
  ];

  return (
    <div className={`ride ${lockedTalk ? 'ride--locked' : ''}`}>
      {lockedTalk && (
        <div className="ride-cover">
          <h1 className="gt-h1">Talk to {talkTo(people, user.id) ?? 'your group'}</h1>
          <p className="gt-sub" style={{ marginTop: 8 }}>Hold the button and speak. Let go to send.</p>
          <div className="ride-cover-actions">
            <button className="gt-btn gt-btn--secondary" onClick={unlockToMap}>Unlock and open the map</button>
            <button className="gt-btn gt-btn--ghost" onClick={endTalk}>Done</button>
          </div>
        </div>
      )}
      <div className="ride-map">
        <ErrorBoundary fallback={<div className="ride-map-fallback">Map unavailable. Tracking and alerts still work.</div>}>
          <MapView recenterSignal={recenter} onFollowChange={setFollowing} onMemberTap={() => setSheet('riders')} onStopTap={(i) => navigate(`/stops?i=${i}`)} topInset={topInset} />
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
        <PlaceCard />
        {unseen.slice(0, 2).map((p) => <RemindButton key={p.id} id={p.id} name={first({ displayName: p.name })} className="ride-wake" />)}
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
            const st = friends.find((p) => p.id === m.userId)?.st;
            if (st === 'paused' || st === 'nogps') return null; // the status bar says so; this distance is old
            const staleMin = Math.floor((Date.now() - m.timestamp) / 60000);
            const apart = target && haversineMeters(m.lat, m.lng, target.lat, target.lng);
            const text = staleMin >= 2 ? `last seen ${staleMin} min ago`
              : apart !== null && apart < BESIDE_M ? (meetPoint ? 'at the meeting point' : 'with you')
              : apart !== null ? `${formatDistance(apart)} to ${meetPoint ? `meeting point${etaText(m)}` : 'you'}` : 'on the way';
            return (
              <button key={m.userId} className="ride-wake" onClick={() => setSheet('friends')}>
                <Icon name="bell" size={16} weight="fill" /> {first(m)} · {text}
              </button>
            );
          })}
      </div>

      <div className="ride-dock">
        <button className="ride-riders" onClick={() => setSheet('riders')} aria-label="See all riders">
          <AvatarStack people={faces} size={30} max={3} />
          <span className="ride-riders-count">{faces.length}</span>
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

      {!lockedTalk && sheet === 'riders' && <RiderSheet onClose={() => setSheet(null)} />}
      {!lockedTalk && sheet === 'settings' && (
        <RideSettingsSheet onClose={() => setSheet(null)} onPause={pause5Min} onResume={resume} onEnd={end} onFriends={() => setSheet('friends')} />
      )}
      {!lockedTalk && sheet === 'friends' && <FriendAlertSheet onClose={() => setSheet(null)} />}

      <style>{`
        .ride { position: relative; height: 100%; overflow: hidden; background: #EEF1EC; }
        .ride-cover { position: absolute; inset: 0; z-index: 20; background: var(--gt-bg, #FAFAF7); text-align: center; padding: calc(var(--safe-top) + 72px) 22px 0; }
        .ride-cover-actions { display: flex; flex-direction: column; gap: 10px; margin-top: 32px; }
        .ride--locked .ride-dock { z-index: 21; bottom: calc(var(--safe-bottom) + 90px); }
        .ride--locked .ride-riders, .ride--locked .ride-recenter { visibility: hidden; }
        .ride-map { position: absolute; inset: 0; z-index: 0; }
        .ride-map-fallback { height: 100%; display: flex; align-items: center; justify-content: center; padding: 40px; text-align: center; font-weight: 600; color: var(--gt-mute); }
        .ride-top { position: absolute; z-index: 10; top: calc(var(--safe-top) + 12px); left: 14px; right: 14px; display: flex; gap: 10px; align-items: center; }
        .ride-status { flex: 1; min-width: 0; min-height: 46px; display: flex; align-items: center; gap: 10px; padding: 5px 16px; border-radius: 23px; background: #fff;
          box-shadow: 0 6px 18px rgba(17, 32, 26, .16); font-weight: 700; font-size: 14.5px; line-height: 1.3; text-align: left; transition: transform .1s; }
        .ride-status:active { transform: scale(.98); }
        .ride-status-dot { width: 10px; height: 10px; border-radius: 50%; flex-shrink: 0; background: var(--gt-em); box-shadow: 0 0 0 4px var(--gt-em-soft); }
        .ride-status--slow .ride-status-dot { background: var(--gt-sun); box-shadow: 0 0 0 4px var(--gt-sun-soft); }
        .ride-status--warn { background: var(--gt-warn); color: #fff; }
        .ride-status--warn .ride-status-dot { background: #fff; box-shadow: 0 0 0 4px rgba(255,255,255,.3); animation: gt-pulse-dot 1.2s ease-in-out infinite; }
        .ride-status--idle .ride-status-dot { background: var(--gt-faint); box-shadow: 0 0 0 4px var(--gt-line); }
        .ride-status-text { flex: 1; min-width: 0; overflow: hidden; overflow-wrap: anywhere; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; }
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
        .ride-wake { pointer-events: auto; max-width: 100%; min-height: 44px; overflow-wrap: anywhere; text-align: left; line-height: 1.3; display: inline-flex; align-items: center; gap: 6px;
          padding: 6px 16px; border-radius: 22px; background: var(--gt-ink); color: #fff; font-weight: 700; font-size: 13.5px; box-shadow: 0 6px 18px rgba(17,32,26,.22); }
        .ride-wake--cta { padding: 12px 18px; font-size: 15px; }
        .ride-wake svg { color: var(--gt-sun); flex-shrink: 0; }
        .ride .ptt-label { background: rgba(255,255,255,.92); padding: 3px 10px; border-radius: 99px; }
      `}</style>
    </div>
  );
}

const BESIDE_M = 20; // GPS can't measure less: they're here
const etaText = (m: MemberLocation) => { const min = etaOf(m); return min ? ` · about ${min} min` : ''; };
const first = (m: { displayName: string }) => m.displayName.split(' ')[0];
