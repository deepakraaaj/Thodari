import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppStore } from '../../stores/appStore';
import { startFriendWatch } from '../../services/friendWatch';
import { triggerHaptic } from '../../services/hapticFeedback';
import { Icon } from '../ui/Icon';
import { Avatar, Sheet } from '../ui/kit';

const DEFAULT_KM = ['5', '2', '0.5'];
const TONE_LABEL = ['1 chime', '2 chimes', 'Alarm'];

/** "Alert me as friends get close": who, where we meet, and at which distances to ring. */
export function FriendAlertSheet({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const user = useAppStore((s) => s.user);
  const members = useAppStore((s) => s.groupState?.members ?? []);
  const watch = useAppStore((s) => s.friendWatch);
  const setFriendWatch = useAppStore((s) => s.setFriendWatch);
  const meetPoint = useAppStore((s) => s.meetPoint);
  const setMeetPoint = useAppStore((s) => s.setMeetPoint);
  const savedPlaces = useAppStore((s) => s.savedPlaces);

  const others = members.filter((m) => m.userId !== user?.id);
  const [picked, setPicked] = useState<Set<string>>(() => new Set(watch?.friendIds ?? others.map((m) => m.userId)));
  const [km, setKm] = useState<string[]>(() =>
    watch ? watch.breakpointsM.map((m) => String(m / 1000)) : DEFAULT_KM);

  const meters = km.map((k) => Math.round(parseFloat(k) * 1000));
  const valid = meters.every((m) => m >= 100 && m <= 100000) && meters.every((m, i) => i === 0 || m < meters[i - 1]);
  const ready = picked.size > 0 && valid;

  const toggle = (id: string) =>
    setPicked((p) => { const n = new Set(p); n.has(id) ? n.delete(id) : n.add(id); return n; });
  const setRow = (i: number, v: string) =>
    setKm((k) => k.map((x, j) => (j === i ? v.replace(/[^0-9.]/g, '').slice(0, 5) : x)));
  const three = km.length === 3;
  const toneOf = (i: number) => (i === km.length - 1 ? TONE_LABEL[2] : TONE_LABEL[i]);

  const start = () => {
    if (!ready) return;
    startFriendWatch([...picked], meters);
    triggerHaptic('confirmed');
    onClose();
  };

  return (
    <Sheet label="Friend alerts" onClose={onClose}>
      <div className="gt-h2" style={{ marginBottom: 4 }}>Alert me as friends get close</div>
      <p className="gt-sub" style={{ fontSize: 13, marginBottom: 16 }}>A different sound at each distance, even with your phone locked.</p>

      <div className="gt-label" style={{ marginBottom: 8 }}>Friends</div>
      {others.length === 0 ? (
        <p className="gt-sub" style={{ fontSize: 13, marginBottom: 16 }}>No one has joined the ride yet. Invite them first.</p>
      ) : (
        <div className="fa-chips" style={{ marginBottom: 16 }}>
          {others.map((m) => (
            <button key={m.userId} className={`fa-chip ${picked.has(m.userId) ? 'fa-chip--on' : ''}`} onClick={() => toggle(m.userId)} aria-pressed={picked.has(m.userId)}>
              <Avatar name={m.displayName} color={m.avatarColor} size={22} /> {m.displayName.split(' ')[0]}
            </button>
          ))}
        </div>
      )}

      <div className="gt-label" style={{ marginBottom: 8 }}>Meet at</div>
      <div className="fa-chips" style={{ marginBottom: 16 }}>
        <button className={`fa-chip ${!meetPoint ? 'fa-chip--on' : ''}`} onClick={() => setMeetPoint(null)}>
          <Icon name="crosshair" size={16} /> Where I am
        </button>
        {savedPlaces.map((p) => {
          const on = !!meetPoint && meetPoint.lat === p.lat && meetPoint.lng === p.lng;
          return (
            <button key={p.id} className={`fa-chip ${on ? 'fa-chip--on' : ''}`} onClick={() => setMeetPoint({ lat: p.lat, lng: p.lng, name: p.label })}>
              <Icon name="bookmark" size={15} weight="fill" /> {p.label}
            </button>
          );
        })}
        {meetPoint && !savedPlaces.some((p) => p.lat === meetPoint.lat && p.lng === meetPoint.lng) && (
          <span className="fa-chip fa-chip--on"><Icon name="map-pin" size={15} weight="fill" /> {meetPoint.name ?? 'Pinned spot'}</span>
        )}
        <button className="fa-chip" onClick={() => navigate('/destination?for=meet')}>
          <Icon name="map-pin" size={16} /> Pin on map
        </button>
      </div>

      <div className="gt-label" style={{ marginBottom: 8 }}>Alert when they're this close</div>
      {km.map((k, i) => (
        <div key={i} className="fa-row">
          <label className="fa-km">
            <input inputMode="decimal" value={k} onChange={(e) => setRow(i, e.target.value)} aria-label={`Alert ${i + 1} distance in km`} />
            <span>km</span>
          </label>
          <span className="fa-tone"><Icon name={i === km.length - 1 ? 'alarm' : 'bell'} size={16} weight="fill" /> {toneOf(i)}</span>
        </div>
      ))}
      <button className="fa-count" onClick={() => setKm(three ? [km[0], km[2]] : [km[0], String(Math.round(((parseFloat(km[0]) + parseFloat(km[1])) / 2) * 10) / 10), km[1]])}>
        {three ? 'Use 2 alerts' : 'Use 3 alerts'}
      </button>
      {!valid && <p className="fa-warn">Each distance must be smaller than the one above (0.1 to 100 km).</p>}

      <button className="gt-btn gt-btn--primary" style={{ marginTop: 14 }} onClick={start} disabled={!ready}>
        <Icon name="bell" size={20} /> {watch ? 'Update alerts' : 'Start alerts'}
      </button>
      {watch && (
        <button className="gt-btn gt-btn--ghost" style={{ marginTop: 6 }} onClick={() => { setFriendWatch(null); onClose(); }}>
          <Icon name="x" size={18} /> Turn off friend alerts
        </button>
      )}

      <style>{`
        .fa-chips { display: flex; flex-wrap: wrap; gap: 8px; }
        .fa-chip { display: inline-flex; align-items: center; gap: 6px; padding: 8px 13px; border-radius: 99px; font-weight: 900; font-size: 14px;
          background: #fff; color: var(--gt-ink); box-shadow: inset 0 0 0 2px var(--gt-line); }
        .fa-chip--on { background: var(--gt-em-soft); color: var(--gt-em-d); box-shadow: inset 0 0 0 2px var(--gt-em); }
        .fa-row { display: flex; align-items: center; gap: 12px; margin-bottom: 8px; }
        .fa-km { display: inline-flex; align-items: center; gap: 4px; height: 44px; padding: 0 14px; border-radius: 14px; font-weight: 900;
          box-shadow: inset 0 0 0 2px var(--gt-line); }
        .fa-km input { width: 56px; border: 0; background: transparent; font: inherit; font-size: 16px; color: var(--gt-ink); text-align: right; outline: none; }
        .fa-tone { display: inline-flex; align-items: center; gap: 6px; font-weight: 800; font-size: 14px; color: var(--gt-mute); }
        .fa-tone svg { color: var(--gt-sun-d); }
        .fa-count { margin-top: 2px; font-weight: 900; font-size: 13.5px; color: var(--gt-mute); padding: 4px 2px; }
        .fa-warn { font-size: 13px; font-weight: 700; color: var(--gt-warn-d); margin-top: 6px; }
      `}</style>
    </Sheet>
  );
}
