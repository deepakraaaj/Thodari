import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppStore } from '../stores/appStore';
import { createRoom, ROOM_CODE_ALPHABET } from '../services/relayClient';
import { getContextDefaults } from '../utils/contextDefaults';
import { formatDistance } from '../utils/math';
import { shareInvite } from '../utils/invite';
import type { GroupContext } from '../types';
import { Icon } from '../components/ui/Icon';
import { ACTIVITIES, ACTIVITY_ORDER, Mascot, TopBar } from '../components/ui/kit';

function generateRoomCode(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (b) => ROOM_CODE_ALPHABET[b % ROOM_CODE_ALPHABET.length]).join('');
}

export function CreateRoomScreen() {
  const navigate = useNavigate();
  const user = useAppStore((s) => s.user);
  const defaultContext = useAppStore((s) => s.defaultContext);
  const setActiveRoom = useAppStore((s) => s.setActiveRoom);
  const addRoomToList = useAppStore((s) => s.addRoomToList);

  const [context, setContext] = useState<GroupContext>(defaultContext);
  const [roomName, setRoomName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [code, setCode] = useState('');
  const [copied, setCopied] = useState(false);

  if (!user) return null;

  const first = user.display_name.split(' ')[0];
  const fallbackName = `${first}'s ${ACTIVITIES[context].noun}`;
  const alertAt = getContextDefaults(context).separationThresholdMeters;

  const handleCreate = async () => {
    setError('');
    setLoading(true);
    try {
      const name = roomName.trim() || fallbackName;
      // Codes are random; on the rare clash the relay says 409 and we retry.
      let room = null;
      for (let tries = 0; tries < 5 && !room; tries++) {
        room = await createRoom(generateRoomCode(), name, context, user.id);
      }
      if (!room) throw new Error('busy');

      setActiveRoom({
        id: room.code, code: room.code, name: room.name, context,
        organizer_id: user.id, settings: getContextDefaults(context), myRole: 'organizer',
      });
      addRoomToList({
        id: room.code, code: room.code, name: room.name, context,
        myRole: 'organizer', last_seen_at: new Date().toISOString(), is_active: true,
      });
      setCode(room.code);
    } catch {
      setError("Couldn't create the ride. Check your internet and try again.");
    } finally {
      setLoading(false);
    }
  };

  const share = async () => {
    if (await shareInvite(code)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  const copy = async (text = code) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch { /* clipboard blocked: the code is on screen anyway */ }
  };

  if (code) {
    return (
      <div className="screen">
        <TopBar onBack={() => navigate('/', { replace: true })} title="Invite your group" />
        <div className="screen-fill" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
          <Mascot size={88} mood="cheer" className="gt-pop" />
          <h1 className="gt-h1" style={{ marginTop: 12 }}>Your ride is ready</h1>
          <p className="gt-sub" style={{ marginTop: 6 }}>Everyone enters this code to join.</p>

          <button className="cr-code gt-pop" onClick={() => copy()} aria-label={`Ride code ${code}. Tap to copy.`}>
            {code.split('').map((ch, i) => <span key={i} style={{ animationDelay: `${0.1 + i * 0.05}s` }} className="gt-pop">{ch}</span>)}
          </button>
          <div className="cr-copied" aria-live="polite">
            {copied ? <><Icon name="check" size={16} /> Copied</> : <><Icon name="copy" size={16} /> Tap the code to copy</>}
          </div>

          <div className="cr-fact">
            <Icon name="bell" size={20} weight="duotone" color="var(--gt-em-d)" />
            <span>You'll get an alert if anyone is more than <b>{formatDistance(alertAt)}</b> from the nearest rider.</span>
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <button className="gt-btn gt-btn--secondary" onClick={share}><Icon name="share-2" size={20} /> Send invite</button>
          <button className="gt-btn gt-btn--primary" onClick={() => navigate('/active-ride', { replace: true })}>Start riding <Icon name="arrow-right" size={20} /></button>
        </div>
        <style>{`
          .cr-code { display: flex; gap: 8px; margin-top: 28px; }
          .cr-code span { width: 46px; height: 60px; border-radius: 14px; background: #fff; display: flex; align-items: center; justify-content: center;
            font-size: 30px; font-weight: 900; color: var(--gt-ink); box-shadow: inset 0 0 0 2px var(--gt-line), 0 4px 0 var(--gt-line); }
          .cr-copied { display: flex; align-items: center; gap: 6px; margin-top: 14px; font-weight: 800; font-size: 13.5px; color: var(--gt-em-d); min-height: 20px; }
          .cr-fact { display: flex; gap: 12px; align-items: flex-start; text-align: left; margin-top: 28px; padding: 14px 16px; border-radius: var(--gt-r);
            background: var(--gt-em-soft); font-weight: 700; font-size: 14px; color: var(--gt-ink-2); }
          .cr-fact svg { flex-shrink: 0; }
        `}</style>
      </div>
    );
  }

  return (
    <div className="screen">
      <TopBar title="New ride" />
      <div className="screen-fill gt-rise">
        <div className="gt-label" style={{ margin: '12px 0 10px' }}>What kind of ride?</div>
        <div className="cr-acts">
          {ACTIVITY_ORDER.map((ctx) => {
            const a = ACTIVITIES[ctx];
            const on = ctx === context;
            return (
              <button key={ctx} className={`cr-act ${on ? 'cr-act--on' : ''}`} onClick={() => setContext(ctx)} aria-pressed={on}>
                <Icon name={a.icon} size={28} weight={on ? 'fill' : 'duotone'} />
                <span>{a.label}</span>
              </button>
            );
          })}
        </div>

        <div className="gt-label" style={{ margin: '26px 0 10px' }}>Name (optional)</div>
        <input
          className="gt-input"
          placeholder={fallbackName}
          value={roomName}
          onChange={(e) => setRoomName(e.target.value.slice(0, 40))}
          enterKeyHint="done"
          onKeyDown={(e) => e.key === 'Enter' && handleCreate()}
        />
        <p className="gt-sub" style={{ fontSize: 13.5, marginTop: 10 }}>
          Alerts when anyone is {formatDistance(alertAt)} from the group. Tuned for a {ACTIVITIES[context].label.toLowerCase()}.
        </p>
        {error && <p className="gt-error" style={{ marginTop: 14 }}>{error}</p>}
      </div>
      <button className="gt-btn gt-btn--primary" onClick={handleCreate} disabled={loading}>
        {loading ? <span className="gt-spinner" /> : 'Create ride'}
      </button>
      <style>{`
        .cr-acts { display: grid; grid-template-columns: repeat(auto-fill, minmax(100px, 1fr)); gap: 10px; }
        .cr-act { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 8px; padding: 14px 6px; min-height: 92px;
          background: #fff; border-radius: var(--gt-r); color: var(--gt-ink-2); font-weight: 800; font-size: 13px; line-height: 1.15; text-align: center;
          box-shadow: inset 0 0 0 2px var(--gt-line), 0 4px 0 var(--gt-line); transition: transform .09s, box-shadow .15s, background .15s, color .15s; }
        .cr-act svg { color: var(--gt-em-d); }
        .cr-act:active { transform: translateY(3px); box-shadow: inset 0 0 0 2px var(--gt-line); }
        .cr-act--on { background: var(--gt-em-soft); color: var(--gt-em-d); box-shadow: inset 0 0 0 2px var(--gt-em), 0 4px 0 var(--gt-em); }
        .cr-act--on:active { box-shadow: inset 0 0 0 2px var(--gt-em); }
      `}</style>
    </div>
  );
}
