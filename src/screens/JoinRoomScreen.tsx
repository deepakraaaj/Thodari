import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAppStore } from '../stores/appStore';
import { getRoom, ROOM_CODE_RE, type RoomMeta } from '../services/relayClient';
import { getContextDefaults } from '../utils/contextDefaults';
import { Icon } from '../components/ui/Icon';
import { endRide } from '../services/meetup';
import { TopBar } from '../components/ui/kit';
import { isMeetup, rideKind } from '../utils/meetup';
import { parseInvite, readCopied } from '../utils/invite';

// Typing gives a code; pasting may give the link or the whole message
const clean = (v: string) => (v.length > 6 && parseInvite(v)) || v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);

export function JoinRoomScreen() {
  const navigate = useNavigate();
  const user = useAppStore((s) => s.user);
  const setActiveRoom = useAppStore((s) => s.setActiveRoom);
  const addRoomToList = useAppStore((s) => s.addRoomToList);
  const [searchParams] = useSearchParams();

  // Prefilled when opened from a "?join=CODE" invite link
  const [code, setCode] = useState(clean(searchParams.get('code') ?? ''));
  const [state, setState] = useState<'typing' | 'looking' | 'found' | 'error'>('typing');
  const [error, setError] = useState('');
  const [offline, setOffline] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [joining, setJoining] = useState(false);
  const riding = useAppStore((s) => s.activeRoom);
  const [room, setRoom] = useState<RoomMeta | null>(null);
  const [noCode, setNoCode] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!user) navigate('/welcome', { replace: true });
  }, [user, navigate]);

  // Look the ride up as soon as all six characters are in
  useEffect(() => {
    if (code.length < 6) { setState('typing'); setRoom(null); return; }
    if (!ROOM_CODE_RE.test(code)) { fail("That's not a valid code. Codes never use 0, O, 1, I or L."); return; }
    let cancelled = false;
    setOffline(false);
    setState('looking');
    getRoom(code)
      .then((r) => {
        if (cancelled) return;
        if (!r) fail('No ride with that code. It may have ended.');
        else { setRoom(r); setState('found'); inputRef.current?.blur(); }
      })
      .catch(() => {
        if (cancelled) return;
        setOffline(true);
        fail("Couldn't reach the server. Check your internet.");
      });
    return () => { cancelled = true; };
  }, [code, attempt]);

  function fail(msg: string) {
    setError(msg);
    setState('error');
  }

  const other = room && riding && riding.code !== room.code ? riding : null;

  const join = async () => {
    if (!room || !user || joining) return;
    if (other) { // one ride at a time: tell that group I left, and stop, before this one starts
      setJoining(true);
      await endRide();
      useAppStore.getState().resetRideState();
    }
    const myRole = room.organizerId === user.id ? 'organizer' : 'member';
    setActiveRoom({
      id: room.code, code: room.code, name: room.name, context: room.context,
      organizer_id: room.organizerId, settings: getContextDefaults(room.context), myRole,
    });
    addRoomToList({
      id: room.code, code: room.code, name: room.name, context: room.context,
      myRole, last_seen_at: new Date().toISOString(), is_active: true,
    });
    navigate('/active-ride', { replace: true });
  };

  const activity = room ? rideKind(room) : null;

  return (
    <div className="screen">
      <TopBar title="Join with a code" />
      <div className="screen-fill gt-rise" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
        <h1 className="gt-h1" style={{ marginTop: 18 }}>Enter the ride code</h1>
        <p className="gt-sub" style={{ marginTop: 6 }}>Your friend can find it on their screen. It has 6 characters.</p>

        <label className={`jr-boxes ${state === 'error' ? 'gt-shake' : ''}`} key={state === 'error' ? error : 'boxes'}>
          {Array.from({ length: 6 }, (_, i) => (
            <span
              key={i}
              className={`jr-box ${i === code.length && state === 'typing' ? 'jr-box--cursor' : ''} ${code[i] ? 'jr-box--filled' : ''} jr-box--${state}`}
            >
              {code[i] ?? ''}
            </span>
          ))}
          <input
            ref={inputRef}
            className="jr-input"
            value={code}
            onChange={(e) => setCode(clean(e.target.value))}
            autoFocus={!code}
            autoCapitalize="characters"
            autoCorrect="off"
            autoComplete="one-time-code"
            spellCheck={false}
            aria-label="Ride code"
          />
        </label>

        <div className="jr-status" aria-live="polite">
          {state === 'looking' && <><span className="gt-spinner" style={{ color: 'var(--gt-em)' }} /> Finding your ride…</>}
          {state === 'error' && <span className="gt-error">{error}</span>}
          {state === 'error' && offline && <button className="jr-paste" onClick={() => setAttempt((n) => n + 1)}>Try again</button>}
          {state === 'typing' && (
            <button className="jr-paste" onClick={async () => {
              const code = parseInvite(await readCopied() ?? '');
              if (code) setCode(code);
              else { setNoCode(true); inputRef.current?.focus(); }
            }}>
              <Icon name="copy" size={16} /> {noCode ? 'No code copied. Copy the invite, then tap here' : 'Paste invite'}
            </button>
          )}
        </div>

        {state === 'found' && room && activity && (
          <div className="jr-found gt-card gt-pop">
            <span className="gt-tile-icon" style={{ background: 'var(--gt-em-soft)' }}><Icon name={activity.icon} size={26} weight="duotone" /></span>
            <div style={{ flex: 1, textAlign: 'left', minWidth: 0 }}>
              <div style={{ fontWeight: 700, fontSize: 17, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{room.name}</div>
              <div className="gt-sub" style={{ fontSize: 13.5 }}>{activity.label} · code {room.code}</div>
            </div>
            <Icon name="check-circle" size={26} weight="fill" color="var(--gt-em)" />
          </div>
        )}
      </div>

      {state === 'found' && room && (
        <p className="gt-sub" style={{ textAlign: 'center', fontSize: 14, margin: '0 0 14px' }}>
          {isMeetup(room.name)
            ? `You and ${room.name.replace('Meet up with ', '')} will see each other on the map until one of you ends the ride.`
            : 'Everyone in this ride will see you on the map, and you will see them, until you end the ride.'}
        </p>
      )}
      {state === 'found' && other && (
        <p className="gt-error" style={{ textAlign: 'center', margin: '0 0 14px' }}>You're in "{other.name}" now. Joining this one ends that ride for you.</p>
      )}
      <button className="gt-btn gt-btn--primary" disabled={state !== 'found' || joining} onClick={join}>
        {other ? 'End that ride and join' : 'Join and share my location'} <Icon name="arrow-right" size={20} />
      </button>

      <style>{`
        .jr-boxes { position: relative; display: flex; gap: 8px; margin-top: 30px; cursor: text; }
        .jr-box { width: 46px; height: 60px; border-radius: 14px; background: #fff; display: flex; align-items: center; justify-content: center;
          font-size: 28px; font-weight: 700; box-shadow: inset 0 0 0 2px var(--gt-line), 0 4px 0 var(--gt-line); transition: box-shadow .15s, transform .15s var(--gt-spring); }
        .jr-box--filled { transform: translateY(-2px); }
        .jr-box--cursor { box-shadow: inset 0 0 0 2.5px var(--gt-em), 0 4px 0 var(--gt-em); }
        .jr-box--found { background: var(--gt-em-soft); color: var(--gt-em-d); box-shadow: inset 0 0 0 2px var(--gt-em), 0 4px 0 var(--gt-em); }
        .jr-box--error { color: var(--gt-warn-d); box-shadow: inset 0 0 0 2px var(--gt-warn), 0 4px 0 var(--gt-warn); }
        .jr-input { position: absolute; inset: 0; opacity: 0; font-size: 16px; caret-color: transparent; width: 100%; }
        .jr-status { flex-wrap: wrap; min-height: 48px; margin-top: 16px; display: flex; align-items: center; justify-content: center; gap: 10px; font-weight: 600; color: var(--gt-mute); padding: 0 10px; }
        .jr-paste { display: flex; align-items: center; gap: 6px; min-height: 44px; padding: 10px 16px; border-radius: 99px; color: var(--gt-em-d); font-weight: 700; background: var(--gt-em-soft); }
        .jr-paste:active { transform: scale(.96); }
        .jr-found { display: flex; align-items: center; gap: 14px; padding: 14px 16px; width: 100%; margin-top: 8px; }
      `}</style>
    </div>
  );
}
