import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppStore } from '../stores/appStore';
import { askLocation } from '../services/locationGate';
import { useStartRide } from '../hooks/useStartRide';
import { getContextDefaults } from '../utils/contextDefaults';
import { formatDistance } from '../utils/math';
import { shareInvite } from '../utils/invite';
import type { GroupContext } from '../types';
import { Icon } from '../components/ui/Icon';
import { RideCode } from '../components/ui/RideCode';
import { ACTIVITIES, ACTIVITY_ORDER, Mascot, TopBar } from '../components/ui/kit';

export function CreateRoomScreen() {
  const navigate = useNavigate();
  const user = useAppStore((s) => s.user);
  const defaultContext = useAppStore((s) => s.defaultContext);
  const setDefaultContext = useAppStore((s) => s.setDefaultContext);

  const [context, setContext] = useState<GroupContext>(defaultContext);
  const [roomName, setRoomName] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [code, setCode] = useState('');
  const { here, start } = useStartRide();

  if (!user) return null;

  const first = user.display_name.split(' ')[0];
  const fallbackName = `${first}'s ${ACTIVITIES[context].noun}`;
  const alertAt = getContextDefaults(context).separationThresholdMeters;

  const handleCreate = async () => {
    if (loading) return;
    setError('');
    setLoading(true);
    if (!(await askLocation(true).catch(() => false))) {
      setError('Turn on location first, so your group can see you.');
      setLoading(false);
      return;
    }
    if (!here()) return;
    try {
      const made = await start(roomName.trim() || fallbackName, context);
      if (!made) return; // went back meanwhile
      setCode(made);
      setDefaultContext(context); // offered first next time
    } catch {
      setError("Couldn't create the ride. Check your internet and try again.");
    } finally {
      setLoading(false);
    }
  };

  if (code) {
    return (
      <div className="screen">
        <TopBar onBack={() => navigate('/active-ride', { replace: true })} title="Invite your group" />
        <div className="screen-fill" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
          <Mascot size={88} mood="cheer" className="gt-pop" />
          <h1 className="gt-h1" style={{ marginTop: 12 }}>Your ride is ready</h1>
          <p className="gt-sub" style={{ marginTop: 6 }}>Everyone enters this code to join.</p>

          <RideCode code={code} />

          <div className="cr-fact">
            <Icon name="bell" size={20} weight="duotone" color="var(--gt-em-d)" />
            <span>You'll get an alert if anyone is more than <b>{formatDistance(alertAt)}</b> from the nearest rider.</span>
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <button className="gt-btn gt-btn--secondary" onClick={() => shareInvite(code)}><Icon name="share-2" size={20} /> Send link to group</button>
          <button className="gt-btn gt-btn--primary" onClick={() => navigate('/active-ride', { replace: true })}><Icon name="map" size={20} /> Open map</button>
        </div>
        <style>{`
          .cr-fact { display: flex; gap: 12px; align-items: flex-start; text-align: left; margin-top: 28px; padding: 14px 16px; border-radius: var(--gt-r);
            background: var(--gt-em-soft); font-weight: 500; font-size: 14px; color: var(--gt-ink-2); }
          .cr-fact svg { flex-shrink: 0; }
        `}</style>
      </div>
    );
  }

  return (
    <div className="screen">
      <TopBar title="Start a group ride" />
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
          background: #fff; border-radius: var(--gt-r); color: var(--gt-ink-2); font-weight: 600; font-size: 13px; line-height: 1.15; text-align: center;
          box-shadow: inset 0 0 0 2px var(--gt-line), 0 4px 0 var(--gt-line); transition: transform .09s, box-shadow .15s, background .15s, color .15s; }
        .cr-act svg { color: var(--gt-em-d); }
        .cr-act:active { transform: translateY(3px); box-shadow: inset 0 0 0 2px var(--gt-line); }
        .cr-act--on { background: var(--gt-em-soft); color: var(--gt-em-d); box-shadow: inset 0 0 0 2px var(--gt-em), 0 4px 0 var(--gt-em); }
        .cr-act--on:active { box-shadow: inset 0 0 0 2px var(--gt-em); }
      `}</style>
    </div>
  );
}
