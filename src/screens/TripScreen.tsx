import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppStore } from '../stores/appStore';
import { startTracking, stopTracking } from '../services/geoSync';
import { MapView } from '../components/map/MapView';
import { ErrorBoundary } from '../components/ErrorBoundary';
import { Icon } from '../components/ui/Icon';
import { getContextDefaults } from '../utils/contextDefaults';
import { haversineMeters, formatDistance, etaMinutes } from '../utils/math';

/** Solo "wake me near my stop" trip: no group, nothing sent anywhere, works offline. */
export function TripScreen() {
  const navigate = useNavigate();
  const destination = useAppStore((s) => s.destination);
  const myPosition = useAppStore((s) => s.myPosition);
  const setMyPosition = useAppStore((s) => s.setMyPosition);
  const setDestination = useAppStore((s) => s.setDestination);
  const [following, setFollowing] = useState(true);
  const [recenter, setRecenter] = useState(0);
  const [online, setOnline] = useState(navigator.onLine);

  useEffect(() => {
    if (!destination) navigate('/', { replace: true });
  }, [destination, navigate]);

  useEffect(() => {
    startTracking({
      roomId: null,
      settings: getContextDefaults('family'),
      privacy: 'full',
      onPositionUpdate: setMyPosition,
      onSyncFired: () => {},
    });
    return () => { stopTracking(); };
  }, [setMyPosition]);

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
  const eta = left !== null && speed > 2 ? etaMinutes(Math.max(0, left - destination.alertM), speed) : null;

  const cancel = () => {
    setDestination(null);
    navigate('/', { replace: true });
  };

  return (
    <div className="trip">
      <div className="trip-map">
        <ErrorBoundary fallback={<div className="trip-map-fallback">Map unavailable. The alarm still works.</div>}>
          <MapView frameDestination recenterSignal={recenter} onFollowChange={setFollowing} topInset={230} />
        </ErrorBoundary>
      </div>

      <div className="trip-card gt-pop">
        <div className="trip-card-head">
          <span className="trip-badge"><Icon name="alarm" size={16} weight="fill" /> Wake-up alarm</span>
          <span className={`trip-net ${online ? '' : 'trip-net--off'}`}>{online ? 'Online' : 'Offline, still working'}</span>
        </div>
        <div className="trip-left">
          {left === null ? <span className="trip-finding">Finding you<span className="gt-spinner" /></span> : (
            <><span className="trip-left-num">{formatDistance(left)}</span><span className="trip-left-unit">to go</span></>
          )}
        </div>
        <div className="trip-to">{destination.name ?? 'Your pinned stop'}</div>
        {destination.startM !== null && destination.startM <= destination.alertM && (
          <div className="trip-inside">You're already within {formatDistance(destination.alertM)}, so it won't ring this trip.</div>
        )}
        <div className="trip-bar"><div className="trip-bar-fill" style={{ width: `${Math.round(progress * 100)}%` }} /></div>
        <div className="trip-meta">
          <span><Icon name="bell" size={15} weight="fill" /> Rings {formatDistance(destination.alertM)} before</span>
          {eta !== null && <span>About {eta < 60 ? `${Math.max(1, Math.round(eta))} min` : `${Math.floor(eta / 60)} h ${Math.round(eta % 60)} min`} to the alarm</span>}
        </div>
      </div>

      <div className="trip-dock">
        <button className="gt-btn gt-btn--secondary trip-change" onClick={() => navigate('/destination')}>
          <Icon name="map-pin" size={18} /> Change
        </button>
        <button className="gt-btn gt-btn--ghost trip-cancel" onClick={cancel}>Cancel alarm</button>
        <button className={`gt-icon-btn gt-icon-btn--float ${following ? 'trip-follow--on' : ''}`} onClick={() => setRecenter((n) => n + 1)} aria-label="Show me and my stop">
          <Icon name="crosshair" size={22} weight={following ? 'bold' : 'fill'} />
        </button>
      </div>

      <style>{`
        .trip { position: relative; height: 100%; overflow: hidden; background: #EEF1EC; }
        .trip-map { position: absolute; inset: 0; z-index: 0; }
        .trip-map-fallback { height: 100%; display: flex; align-items: center; justify-content: center; padding: 40px; text-align: center; font-weight: 800; color: var(--gt-mute); }
        .trip-card { position: absolute; z-index: 10; top: calc(var(--safe-top) + 12px); left: 14px; right: 14px; background: #fff; border-radius: 24px;
          padding: 16px 18px 18px; box-shadow: 0 10px 28px rgba(17,32,26,.18); }
        .trip-card-head { display: flex; justify-content: space-between; align-items: center; }
        .trip-badge { display: inline-flex; align-items: center; gap: 6px; font-weight: 900; font-size: 12px; letter-spacing: .06em; text-transform: uppercase; color: var(--gt-em-d); }
        .trip-net { font-size: 12px; font-weight: 800; color: var(--gt-mute); }
        .trip-net--off { color: var(--gt-sun-d); }
        .trip-left { display: flex; align-items: baseline; gap: 8px; margin-top: 6px; min-height: 58px; }
        .trip-left-num { font-size: 52px; font-weight: 900; letter-spacing: -0.03em; line-height: 1; }
        .trip-left-unit { font-size: 18px; font-weight: 800; color: var(--gt-mute); }
        .trip-finding { display: inline-flex; align-items: center; gap: 10px; font-size: 22px; font-weight: 900; color: var(--gt-mute); }
        .trip-to { font-weight: 800; font-size: 15px; color: var(--gt-ink-2); margin-top: 4px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .trip-inside { margin-top: 8px; padding: 8px 12px; border-radius: 12px; background: var(--gt-sun-soft); color: var(--gt-sun-d); font-weight: 800; font-size: 13px; }
        .trip-bar { height: 10px; border-radius: 99px; background: var(--gt-line); margin-top: 14px; overflow: hidden; }
        .trip-bar-fill { height: 100%; border-radius: 99px; background: var(--gt-em); transition: width .6s var(--gt-ease); }
        .trip-meta { display: flex; flex-wrap: wrap; justify-content: space-between; gap: 6px 12px; margin-top: 10px; font-size: 13px; font-weight: 800; color: var(--gt-mute); }
        .trip-meta span { display: inline-flex; align-items: center; gap: 5px; }
        .trip-dock { position: absolute; z-index: 10; left: 14px; right: 14px; bottom: calc(var(--safe-bottom) + 14px); display: flex; gap: 10px; align-items: center; }
        .trip-change { flex: 1; }
        .trip-cancel { flex: 1; background: #fff; color: var(--gt-warn-d); box-shadow: 0 6px 18px rgba(17,32,26,.16); }
        .trip-follow--on { color: var(--gt-mute); }
      `}</style>
    </div>
  );
}
