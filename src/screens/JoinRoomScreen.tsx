import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { useAppStore } from '../stores/appStore';
import { getRoom, ROOM_CODE_RE, type RoomMeta } from '../services/relayClient';
import { getContextDefaults } from '../utils/contextDefaults';
import { Icon } from '../components/ui/Icon';
import { TopBar } from '../components/ui/kit';
import { rideKind } from '../utils/meetup';

const clean = (v: string) => v.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);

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
  const [room, setRoom] = useState<RoomMeta | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!user) navigate('/welcome', { replace: true });
  }, [user, navigate]);

  // Look the ride up as soon as all six characters are in
  useEffect(() => {
    if (code.length < 6) { setState('typing'); setRoom(null); return; }
    if (!ROOM_CODE_RE.test(code)) { fail("That's not a valid code. Codes never use 0, O, 1, I or L."); return; }
    let cancelled = false;
    setState('looking');
    getRoom(code)
      .then((r) => {
        if (cancelled) return;
        if (!r) fail('No ride with that code. It may have ended.');
        else { setRoom(r); setState('found'); inputRef.current?.blur(); }
      })
      .catch(() => !cancelled && fail("Couldn't reach the server. Check your internet."));
    return () => { cancelled = true; };
  }, [code]);

  function fail(msg: string) {
    setError(msg);
    setState('error');
  }

  const join = () => {
    if (!room || !user) return;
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
          {state === 'typing' && (
            <button className="jr-paste" onClick={async () => {
              try { setCode(clean(await navigator.clipboard.readText())); } catch { inputRef.current?.focus(); }
            }}>
              <Icon name="copy" size={16} /> Paste code
            </button>
          )}
        </div>

        {state === 'found' && room && activity && (
          <div className="jr-found gt-card gt-pop">
            <span className="gt-tile-icon" style={{ background: 'var(--gt-em-soft)' }}><Icon name={activity.icon} size={26} weight="duotone" /></span>
            <div style={{ flex: 1, textAlign: 'left', minWidth: 0 }}>
              <div style={{ fontWeight: 900, fontSize: 17, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{room.name}</div>
              <div className="gt-sub" style={{ fontSize: 13.5 }}>{activity.label} · code {room.code}</div>
            </div>
            <Icon name="check-circle" size={26} weight="fill" color="var(--gt-em)" />
          </div>
        )}
      </div>

      <button className="gt-btn gt-btn--primary" disabled={state !== 'found'} onClick={join}>
        Join and open map <Icon name="arrow-right" size={20} />
      </button>

      <style>{`
        .jr-boxes { position: relative; display: flex; gap: 8px; margin-top: 30px; cursor: text; }
        .jr-box { width: 46px; height: 60px; border-radius: 14px; background: #fff; display: flex; align-items: center; justify-content: center;
          font-size: 28px; font-weight: 900; box-shadow: inset 0 0 0 2px var(--gt-line), 0 4px 0 var(--gt-line); transition: box-shadow .15s, transform .15s var(--gt-spring); }
        .jr-box--filled { transform: translateY(-2px); }
        .jr-box--cursor { box-shadow: inset 0 0 0 2.5px var(--gt-em), 0 4px 0 var(--gt-em); }
        .jr-box--found { background: var(--gt-em-soft); color: var(--gt-em-d); box-shadow: inset 0 0 0 2px var(--gt-em), 0 4px 0 var(--gt-em); }
        .jr-box--error { color: var(--gt-warn-d); box-shadow: inset 0 0 0 2px var(--gt-warn), 0 4px 0 var(--gt-warn); }
        .jr-input { position: absolute; inset: 0; opacity: 0; font-size: 16px; caret-color: transparent; width: 100%; }
        .jr-status { min-height: 48px; margin-top: 16px; display: flex; align-items: center; justify-content: center; gap: 10px; font-weight: 800; color: var(--gt-mute); padding: 0 10px; }
        .jr-paste { display: flex; align-items: center; gap: 6px; padding: 10px 16px; border-radius: 99px; color: var(--gt-em-d); font-weight: 900; background: var(--gt-em-soft); }
        .jr-paste:active { transform: scale(.96); }
        .jr-found { display: flex; align-items: center; gap: 14px; padding: 14px 16px; width: 100%; margin-top: 8px; }
      `}</style>
    </div>
  );
}
