import { useNavigate } from 'react-router-dom';
import { allReached, placeLabel, placeLines } from '../../services/reach';
import { useAppStore } from '../../stores/appStore';
import { Icon } from '../ui/Icon';

const SHOWN = 4;

/** On the map: where we're all going and how far each of us still has. Tap to pick or change it. */
export function PlaceCard() {
  const navigate = useNavigate();
  const place = useAppStore((s) => (s.place?.roomId === s.activeRoom?.id ? s.place : null));
  const me = useAppStore((s) => s.user?.id ?? '');
  const myPosition = useAppStore((s) => s.myPosition);
  const members = useAppStore((s) => s.groupState?.members) ?? [];
  const people = useAppStore((s) => s.people);
  const pick = () => navigate('/destination?for=place');

  if (!place) {
    return <button className="ride-wake" onClick={pick}><Icon name="flag" size={16} weight="fill" /> Where are we going?</button>;
  }
  const lines = placeLines(place, me, myPosition, members);
  return (
    <button className="plc" onClick={pick} aria-label={`Going to ${placeLabel(place)}. Tap to change`}>
      <span className="plc-head"><Icon name="flag" size={16} weight="fill" /> <span>{allReached(place, people, members) ? 'Everyone has reached' : 'Going to'} {placeLabel(place)}</span></span>
      {lines.slice(0, SHOWN).map((l) => (
        <span key={l.id} className="plc-line"><span>{l.name}</span><b className={l.text === 'Reached' ? 'plc-ok' : ''}>{l.text}</b></span>
      ))}
      {lines.length > SHOWN && <span className="plc-line"><span>{lines.length - SHOWN} more</span></span>}
      <style>{`
        .plc { pointer-events: auto; width: min(100%, 290px); display: flex; flex-direction: column; gap: 3px; padding: 11px 15px; border-radius: 18px; background: #fff;
          text-align: left; font-size: 13.5px; box-shadow: 0 6px 18px rgba(17,32,26,.2); }
        .plc-head { display: flex; align-items: center; gap: 7px; font-weight: 700; font-size: 14.5px; margin-bottom: 2px; }
        .plc-head span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .plc-head svg { color: var(--gt-em); flex-shrink: 0; }
        .plc-line { display: flex; justify-content: space-between; gap: 12px; color: var(--gt-mute); font-weight: 500; }
        .plc-line b { color: var(--gt-ink); font-weight: 700; }
        .plc-line b.plc-ok { color: var(--gt-em-d); }
      `}</style>
    </button>
  );
}
