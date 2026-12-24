import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { registerPlugin } from '@capacitor/core';
import { useAppStore } from '../stores/appStore';
import { MapView } from '../components/map/MapView';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { Icon } from '../components/ui/Icon';
import { ConfirmSheet } from '../components/ui/kit';
import { turnOnLocation } from '../services/geoSync';
import { locationIsOff } from '../services/locationGate';
import { RidePermissions } from '../services/ridePermissions';
import { lastFix } from '../utils/lastFix';
import { haversineMeters, formatDistance, etaMinutes } from '../utils/math';

const AppSettings = registerPlugin<{ openSettings(): Promise<void> }>('BackgroundGeolocation');

/** Solo "wake me near my stop" trip: no group, nothing sent anywhere, works offline. */
export function TripScreen() {
  const navigate = useNavigate();
  const destination = useAppStore((s) => s.destination);
  const myPosition = useAppStore((s) => s.myPosition);
  const setDestination = useAppStore((s) => s.setDestination);
  const [following, setFollowing] = useState(true);
  const [recenter, setRecenter] = useState(0);
  const [online, setOnline] = useState(navigator.onLine);
  const off = useAppStore((s) => locationIsOff(s.locationState));
  const [confirming, setConfirming] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [blocked, setBlocked] = useState<'notifications' | 'fullScreen' | null>(null); // keeps the alarm off the lock screen

  // The position's age grows even when nothing else changes
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 15_000);
    return () => clearInterval(t);
  }, []);

  const checkReady = () => RidePermissions.alarmReadiness()
    .then((r) => (!r.notificationsAllowed ? 'notifications' as const : !r.fullScreenAllowed ? 'fullScreen' as const : null))
    .catch(() => null) // can't tell: say nothing
    .then((b) => { setBlocked(b); return b; });
  useEffect(() => { checkReady(); }, [now]); // the popups that change it don't always hide the page
  useEffect(() => {
    const onShow = () => { if (document.visibilityState === 'visible') checkReady(); };
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, []);

  const allow = async () => {
    if (blocked === 'fullScreen') { RidePermissions.openFullScreenSetting().catch(() => {}); return; }
    await RidePermissions.ensureNotifications().catch(() => {});
    // Android asks only so many times, and not for a switched-off channel: then it's in the settings
    if (await checkReady() === 'notifications') AppSettings.openSettings().catch(() => {});
  };

  useEffect(() => {
    if (!destination) navigate('/', { replace: true });
  }, [destination, navigate]);

  useEffect(() => {
    const up = () => setOnline(navigator.onLine);
    window.addEventListener('online', up);
    window.addEventListener('offline', up);
    return () => { window.removeEventListener('online', up); window.removeEventListener('offline', up); };
  }, []);

  if (!destination) return null;

  const left = myPosition ? haversineMeters(myPosition.lat, myPosition.lng, destination.lat, destination.lng) : null;
  const span = destination.startM !== null ? Math.max(1, destination.startM - destination.alertM) : null;
  const progress = left !== null && span ? Math.min(1, Math.max(0, (destination.startM! - left) / span)) : 0;
  const speed = myPosition?.speed ?? 0;
  const old = myPosition ? lastFix(myPosition.timestamp, now) : null;
  const eta = left !== null && !old && speed > 2 ? etaMinutes(Math.max(0, left - destination.alertM), speed) : null;

  const cancel = () => {
    setDestination(null);
    navigate('/', { replace: true });
  };

  return (
    <div className="trip">
      <div className="trip-map">
        <ErrorBoundary fallback={<div className="trip-map-fallback">Map unavailable.{off ? '' : ' The alarm still works.'}</div>}>
          <MapView frameDestination recenterSignal={recenter} onFollowChange={setFollowing} topInset={230} />
        </ErrorBoundary>
      </div>

      <div className="trip-card gt-pop">
        <div className="trip-card-head">
          <button className="trip-home" onClick={() => navigate('/')} aria-label="Home"><Icon name="arrow-left" size={20} /></button>
          <span className="trip-badge"><Icon name="alarm" size={16} weight="fill" /> Wake-up alarm</span>
          <span className={`trip-net ${online ? '' : 'trip-net--off'}`}>{online ? 'Online' : off ? 'Offline' : 'Offline, still working'}</span>
        </div>
        {off ? (
          <div className="trip-off" role="alert">
            <div className="trip-off-title">Location is off. The alarm can't ring</div>
            <button className="gt-btn gt-btn--primary" onClick={() => turnOnLocation(true)}><Icon name="map-pin" size={20} /> Turn on location</button>
          </div>
        ) : <div className="trip-left">
          {left === null ? <span className="trip-finding">Finding you<span className="gt-spinner" /></span> : (
            <><span className="trip-left-num">{formatDistance(left)}</span><span className="trip-left-unit">to go</span></>
          )}
        </div>}
        <div className="trip-to">{destination.name ?? 'Your pinned stop'}</div>
        {!off && destination.startM !== null && destination.startM <= destination.alertM && (
          <div className="trip-inside">You're already within {formatDistance(destination.alertM)}. It rings only if you leave and come back.</div>
        )}
        {!off && <><div className="trip-bar"><div className="trip-bar-fill" style={{ width: `${Math.round(progress * 100)}%` }} /></div>
        <div className="trip-meta">
          <span><Icon name="bell" size={15} weight="fill" /> {left === null ? 'Can ring once we find you' : `Rings ${formatDistance(destination.alertM)} before`}</span>
          {old && <span className="trip-old">{old}</span>}
          {eta !== null && <span>About {eta < 60 ? `${Math.max(1, Math.round(eta))} min` : `${Math.floor(eta / 60)} h ${Math.round(eta % 60)} min`} to the alarm</span>}
        </div></>}
        {!off && blocked && !(destination.startM !== null && destination.startM <= destination.alertM) && (
          <div className="trip-ready">
            <span>The alarm will ring, but the screen may stay dark</span>
            <button onClick={allow}>Allow</button>
          </div>
        )}
      </div>

      <div className="trip-dock">
        <button className="gt-btn gt-btn--secondary trip-change" onClick={() => navigate('/destination')}>
          <Icon name="map-pin" size={18} /> Change
        </button>
        <button className="gt-btn gt-btn--ghost trip-cancel" onClick={() => setConfirming(true)}>Cancel alarm</button>
        <button className={`gt-icon-btn gt-icon-btn--float ${following ? 'trip-follow--on' : ''}`} onClick={() => setRecenter((n) => n + 1)} aria-label="Show me and my stop">
          <Icon name="crosshair" size={22} weight={following ? 'bold' : 'fill'} />
        </button>
      </div>

      {confirming && (
        <ConfirmSheet title="Turn off the alarm?" text={`It won't wake you near ${destination.name ?? 'your stop'}.`}
          yes="Turn it off" no="Keep it on" onYes={cancel} onNo={() => setConfirming(false)} />
      )}

      <style>{`
        .trip { position: relative; height: 100%; overflow: hidden; background: #EEF1EC; }
        .trip-map { position: absolute; inset: 0; z-index: 0; }
        .trip-home { display: inline-flex; align-items: center; justify-content: center; width: 44px; height: 44px; margin: -10px 0 -10px -12px; color: var(--gt-ink); }
        .trip-map-fallback { height: 100%; display: flex; align-items: center; justify-content: center; padding: 40px; text-align: center; font-weight: 600; color: var(--gt-mute); }
        .trip-card { position: absolute; z-index: 10; top: calc(var(--safe-top) + 12px); left: 14px; right: 14px; background: #fff; border-radius: 24px;
          padding: 16px 18px 18px; box-shadow: 0 10px 28px rgba(17,32,26,.18); }
        .trip-card-head { display: flex; justify-content: space-between; align-items: center; }
        .trip-badge { display: inline-flex; align-items: center; gap: 6px; font-weight: 700; font-size: 12px; letter-spacing: .06em; text-transform: uppercase; color: var(--gt-em-d); }
        .trip-net { font-size: 12px; font-weight: 600; color: var(--gt-mute); }
        .trip-net--off, .trip-old { color: #8A5A00; }
        .trip-ready { display: flex; align-items: center; gap: 10px; margin-top: 8px; font-size: 13px; font-weight: 600; line-height: 1.35; color: var(--gt-ink-2); }
        .trip-ready span { flex: 1; }
        .trip-ready button { min-width: 44px; min-height: 44px; padding: 0 16px; border-radius: 99px; background: var(--gt-em-soft); color: var(--gt-em-d); font-weight: 700; }
        .trip-off { margin-top: 12px; }
        .trip-off-title { font-size: 18px; font-weight: 700; line-height: 1.3; color: var(--gt-warn-d); margin-bottom: 12px; }
        .trip-left { display: flex; align-items: baseline; gap: 8px; margin-top: 6px; min-height: 58px; }
        .trip-left-num { font-size: 52px; font-weight: 700; letter-spacing: -0.03em; line-height: 1; }
        .trip-left-unit { font-size: 18px; font-weight: 600; color: var(--gt-mute); }
        .trip-finding { display: inline-flex; align-items: center; gap: 10px; font-size: 22px; font-weight: 700; color: var(--gt-mute); }
        .trip-to { font-weight: 600; font-size: 15px; color: var(--gt-ink-2); margin-top: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .trip-inside { margin-top: 8px; padding: 8px 12px; border-radius: 12px; background: var(--gt-sun-soft); color: #8A5A00; font-weight: 600; font-size: 13px; }
        .trip-bar { height: 10px; border-radius: 99px; background: var(--gt-line); margin-top: 14px; overflow: hidden; }
        .trip-bar-fill { height: 100%; border-radius: 99px; background: var(--gt-em); transition: width .6s var(--gt-ease); }
        .trip-meta { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px 12px; margin-top: 10px; font-size: 13px; font-weight: 600; color: var(--gt-mute); }
        .trip-meta span { display: inline-flex; align-items: center; gap: 5px; }
        .trip-dock { position: absolute; z-index: 10; left: 14px; right: 14px; bottom: calc(var(--safe-bottom) + 14px); display: flex; gap: 10px; align-items: center; }
        .trip-change { flex: 1; }
        .trip-cancel { flex: 1; background: #fff; color: var(--gt-warn-d); box-shadow: 0 6px 18px rgba(17,32,26,.16); }
        .trip-follow--on { color: var(--gt-mute); }
      `}</style>
    </div>
  );
}
