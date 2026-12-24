import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { formatDistance } from '../../utils/math';
import { useAppStore } from '../../stores/appStore';
import { choosePlace, placeLabel } from '../../services/reach';
import { triggerHaptic } from '../../services/hapticFeedback';
import { Icon, type IconName } from '../ui/Icon';
import { ConfirmSheet, Sheet } from '../ui/kit';
import { TonePicker } from '../ui/TonePicker';
import type { AlertPreference } from '../../types';

const MODES: { mode: AlertPreference; label: string; desc: string; icon: IconName }[] = [
  { mode: 'haptic', label: 'Vibrate', desc: 'Buzz plus a sound', icon: 'vibrate' },
  { mode: 'voice', label: 'Speak', desc: 'Reads alerts aloud', icon: 'volume' },
  { mode: 'silent', label: 'Silent', desc: 'Card only, in the app', icon: 'silence' },
];

interface Props {
  onClose: () => void;
  onPause: () => void;
  onResume: () => void;
  onEnd: () => void;
  onFriends: () => void;
}

export function RideSettingsSheet({ onClose, onPause, onResume, onEnd, onFriends }: Props) {
  const alertPreference = useAppStore((s) => s.alertPreference);
  const setAlertPreference = useAppStore((s) => s.setAlertPreference);
  const isPaused = useAppStore((s) => s.isPaused);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [confirmAlarm, setConfirmAlarm] = useState(false);
  const destination = useAppStore((s) => s.destination);
  const setDestination = useAppStore((s) => s.setDestination);
  const navigate = useNavigate();
  const friendWatch = useAppStore((s) => s.friendWatch);
  const meetPoint = useAppStore((s) => s.meetPoint);
  const roomId = useAppStore((s) => s.activeRoom?.id);
  const place = useAppStore((s) => (s.place?.roomId === roomId ? s.place : null));
  const [removing, setRemoving] = useState(false);
  const [removeFailed, setRemoveFailed] = useState(false);

  const pick = (mode: AlertPreference) => {
    setAlertPreference(mode);
    triggerHaptic('confirmed');
  };

  if (confirmEnd) {
    return (
      <Sheet label="End ride" onClose={onClose}>
        <div style={{ textAlign: 'center', padding: '6px 4px 18px' }}>
          <div className="gt-h2">End the ride for you?</div>
          <p className="gt-sub" style={{ marginTop: 8 }}>Your friends stop seeing you, and you stop seeing them. They're told you left.</p>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <button className="gt-btn gt-btn--warn" onClick={onEnd}>End ride</button>
          <button className="gt-btn gt-btn--ghost" onClick={() => setConfirmEnd(false)}>Keep riding</button>
        </div>
      </Sheet>
    );
  }

  if (confirmAlarm && destination) {
    return (
      <ConfirmSheet title="Turn off the alarm?" text={`It won't wake you near ${destination.name ?? 'your stop'}.`} yes="Turn it off" no="Keep it on"
        onYes={() => { setDestination(null); setConfirmAlarm(false); }} onNo={() => setConfirmAlarm(false)} />
    );
  }

  return (
    <Sheet label="Ride settings" onClose={onClose}>
      <div className="gt-label" style={{ marginBottom: 10 }}>When someone falls behind</div>
      <div className="st-modes">
        {MODES.map((m) => (
          <button key={m.mode} className={`st-mode ${alertPreference === m.mode ? 'st-mode--on' : ''}`} onClick={() => pick(m.mode)} aria-pressed={alertPreference === m.mode}>
            <Icon name={m.icon} size={26} weight={alertPreference === m.mode ? 'fill' : 'duotone'} />
            <span className="st-mode-label">{m.label}</span>
            <span className="st-mode-desc">{m.desc}</span>
          </button>
        ))}
      </div>
      <p className="gt-sub" style={{ fontSize: 13, margin: '10px 2px 22px' }}>With your phone locked you get a notification instead, on Silent too. It uses your phone's own sound and buzz.</p>

      <TonePicker />
      <div style={{ height: 22 }} />

      <button className="gt-tile" onClick={() => { isPaused ? onResume() : onPause(); onClose(); }}>
        <span className="gt-tile-icon"><Icon name={isPaused ? 'broadcast' : 'timer'} size={24} weight="duotone" /></span>
        <span style={{ flex: 1 }}>
          <span className="gt-tile-title" style={{ display: 'block' }}>{isPaused ? 'Resume sharing now' : 'Pause sharing for 5 min'}</span>
          <span className="gt-tile-desc" style={{ display: 'block' }}>{isPaused ? 'Your group sees a frozen pin right now' : 'For a quick private stop'}</span>
        </span>
        <Icon name="chevron-right" size={18} color="#B9C3BE" />
      </button>

      <button className="gt-tile" style={{ marginTop: 10 }} onClick={() => navigate('/destination?from=ride')}>
        <span className="gt-tile-icon" style={{ background: 'var(--gt-sun-soft)', color: 'var(--gt-sun-d)' }}><Icon name="alarm" size={24} weight="duotone" /></span>
        <span style={{ flex: 1 }}>
          <span className="gt-tile-title" style={{ display: 'block' }}>{destination ? 'Change wake-up stop' : 'Wake me near my stop'}</span>
          <span className="gt-tile-desc" style={{ display: 'block' }}>
            {destination ? `Rings ${formatDistance(destination.alertM)} before ${destination.name ?? 'your stop'}` : 'An alarm before you arrive. Works offline.'}
          </span>
        </span>
        <Icon name="chevron-right" size={18} color="#B9C3BE" />
      </button>
      {destination && (
        <button className="gt-btn gt-btn--ghost" style={{ marginTop: 6 }} onClick={() => setConfirmAlarm(true)}>
          <Icon name="x" size={18} /> Remove wake-up alarm
        </button>
      )}

      <button className="gt-tile" style={{ marginTop: 10 }} onClick={onFriends}>
        <span className="gt-tile-icon"><Icon name="bell" size={24} weight="duotone" /></span>
        <span style={{ flex: 1 }}>
          <span className="gt-tile-title" style={{ display: 'block' }}>{friendWatch ? 'Friend alerts on' : 'Alert me as friends get close'}</span>
          <span className="gt-tile-desc" style={{ display: 'block' }}>
            {friendWatch ? `${friendWatch.breakpoints.length} alerts on the way to ${meetPoint?.name ?? 'you'}` : 'A different sound at each distance'}
          </span>
        </span>
        <Icon name="chevron-right" size={18} color="#B9C3BE" />
      </button>

      <button className="gt-tile" style={{ marginTop: 10 }} onClick={() => navigate('/destination?for=place')}>
        <span className="gt-tile-icon"><Icon name="flag" size={24} weight="duotone" /></span>
        <span style={{ flex: 1 }}>
          <span className="gt-tile-title" style={{ display: 'block' }}>{place ? 'Change where we\u2019re going' : 'Where are we going?'}</span>
          <span className="gt-tile-desc" style={{ display: 'block' }}>{place ? placeLabel(place) : 'One place for everyone. All phones say who has reached'}</span>
        </span>
        <Icon name="chevron-right" size={18} color="#B9C3BE" />
      </button>
      {place && (
        <button className="gt-btn gt-btn--ghost" style={{ marginTop: 6 }} disabled={removing}
          onClick={async () => { setRemoving(true); setRemoveFailed(!(await choosePlace(null))); setRemoving(false); }}>
          <Icon name="x" size={18} /> {removeFailed ? 'No internet. Try again' : 'Remove the place for everyone'}
        </button>
      )}

      <button className="gt-btn gt-btn--ghost" style={{ marginTop: 18, color: 'var(--gt-warn-d)' }} onClick={() => setConfirmEnd(true)}>
        <Icon name="flag" size={20} /> End ride
      </button>

      <style>{`
        .st-modes { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
        .st-mode { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 14px 6px 12px; background: #fff; border-radius: var(--gt-r);
          color: var(--gt-em-d); box-shadow: inset 0 0 0 2px var(--gt-line), 0 4px 0 var(--gt-line); transition: transform .09s, box-shadow .15s, background .15s; }
        .st-mode:active { transform: translateY(3px); box-shadow: inset 0 0 0 2px var(--gt-line); }
        .st-mode--on { background: var(--gt-em-soft); box-shadow: inset 0 0 0 2px var(--gt-em), 0 4px 0 var(--gt-em); }
        .st-mode-label { font-weight: 700; font-size: 14.5px; color: var(--gt-ink); margin-top: 4px; }
        .st-mode-desc { font-weight: 500; font-size: 11.5px; color: var(--gt-mute); line-height: 1.2; text-align: center; }
      `}</style>
    </Sheet>
  );
}
