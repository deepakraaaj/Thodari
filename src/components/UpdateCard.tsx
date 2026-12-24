import { useEffect, useState } from 'react';
import { WHATS_NEW, checkNow, findUpdate, installUpdate, justUpdated, markSeen, myVersion, whatsNewIn } from '../services/appUpdate';
import { Icon } from './ui/Icon';
import { Sheet } from './ui/kit';

const News = ({ items }: { items: string[] }) => (
  <ul style={{ margin: '8px 0 0', paddingLeft: 18, listStyle: 'disc', textAlign: 'left', fontWeight: 500, fontSize: 13.5, lineHeight: 1.5, color: 'var(--gt-ink-2)' }}>
    {items.map((i) => <li key={i}>{i}</li>)}
  </ul>
);

/** Once after an update. */
export function WhatsNew() {
  const [open, setOpen] = useState(justUpdated);
  if (!open) return null;
  const close = () => { markSeen(); setOpen(false); };
  return (
    <Sheet label="What's new" onClose={close}>
      <div className="gt-h2">What's new in Thodari</div>
      <News items={WHATS_NEW} />
      <button className="gt-btn gt-btn--primary" style={{ marginTop: 20 }} onClick={close}>OK</button>
    </Sheet>
  );
}

/** "New version ready", on the home screen only: installing closes the app. */
export function UpdateCard() {
  const [version, setVersion] = useState<string | null>(null);
  const [percent, setPercent] = useState<number | null>(null); // null: not downloading
  const [failed, setFailed] = useState(false);
  const [news, setNews] = useState<string[]>([]);
  useEffect(() => { if (version) whatsNewIn(version).then(setNews); }, [version]);

  useEffect(() => {
    const look = () => { if (document.visibilityState === 'visible') findUpdate().then(setVersion); };
    look();
    document.addEventListener('visibilitychange', look);
    return () => document.removeEventListener('visibilitychange', look);
  }, []);

  if (!version) return null;
  const update = async () => {
    setFailed(false);
    setPercent(0);
    await installUpdate(version, setPercent).catch(() => setFailed(true));
    setPercent(null);
  };
  return (
    <button className="gt-tile" style={{ width: '100%', marginBottom: 14 }} onClick={update} disabled={percent !== null}>
      <span className="gt-tile-icon" style={{ background: 'var(--gt-em-soft)', color: 'var(--gt-em-d)' }}>
        {percent !== null ? <span className="gt-spinner" /> : <Icon name="bell" size={24} weight="fill" />}
      </span>
      <span style={{ flex: 1 }} aria-live="polite">
        <span className="gt-tile-title" style={{ display: 'block' }}>{percent !== null ? (percent < 100 ? `Downloading ${percent}%` : 'Installing…') : 'New version ready'}</span>
        <span className="gt-tile-desc" style={{ display: 'block' }}>
          {failed ? "Couldn't download. Check your internet and tap again." : percent !== null ? 'Thodari closes for a moment. Then open it again.' : 'Tap to update. Your name and places stay.'}
        </span>
        {news.length > 0 && <News items={news} />}
        {percent !== null && (
          <span style={{ display: 'block', height: 6, marginTop: 8, borderRadius: 3, background: 'var(--gt-line)', overflow: 'hidden' }}>
            <span style={{ display: 'block', height: '100%', width: `${percent}%`, background: 'var(--gt-em)' }} />
          </span>
        )}
      </span>
    </button>
  );
}

/** In the profile: which version this is, and a button to look for a newer one. */
export function AppVersion({ alarmOn }: { alarmOn: boolean }) {
  const [mine, setMine] = useState<string | null>(null);
  const [state, setState] = useState<'idle' | 'checking' | 'newest' | 'found' | 'offline'>('idle');
  useEffect(() => { myVersion().then(setMine, () => {}); }, []);
  if (!mine) return null;
  const check = () => {
    setState('checking');
    checkNow().then((v) => setState(v ? 'found' : 'newest'), () => setState('offline'));
  };
  return (
    <div style={{ width: '100%', textAlign: 'center' }} aria-live="polite">
      <p className="gt-sub">Thodari version <b>{mine}</b></p>
      <details>
        <summary style={{ padding: 10, fontWeight: 700, fontSize: 14, color: 'var(--gt-em-d)' }}>What's new</summary>
        <News items={WHATS_NEW} />
      </details>
      {state === 'found' && !alarmOn ? <div style={{ marginTop: 10, textAlign: 'left' }}><UpdateCard /></div>
        : state === 'found' ? <p className="gt-sub">A new version is ready. Update after your wake-up alarm.</p>
        : state === 'newest' ? <p className="gt-sub">You have the newest version.</p>
        : (
          <button onClick={check} disabled={state === 'checking'} style={{ minHeight: 44, padding: '8px 16px', fontWeight: 700, color: 'var(--gt-em-d)' }}>
            {state === 'checking' ? 'Checking…' : state === 'offline' ? "Couldn't check. Try again" : 'Check for updates'}
          </button>
        )}
    </div>
  );
}
