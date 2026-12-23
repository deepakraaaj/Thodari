import { useEffect } from 'react';
import { Icon, type IconName } from './ui/Icon';
import { Brand, Mascot } from './ui/kit';

const SHOW_MS = 2400;

// Every line here has to stay true: see syncPace.ts (battery) and the relay (who sees what)
const FACTS: { icon: IconName; title: string; body: string }[] = [
  { icon: 'zap', title: 'Easy on your battery', body: "Sends less when you're not moving" },
  { icon: 'lock', title: 'Private and secure', body: 'Encrypted, with no account needed' },
  { icon: 'bell', title: 'Works in your pocket', body: 'Alerts reach you with the phone locked' },
];

/** Opening screen: why Thodari can be trusted, in three short lines. A tap skips it. */
export function Loading({ onDone }: { onDone: () => void }) {
  useEffect(() => {
    const t = setTimeout(onDone, SHOW_MS);
    return () => clearTimeout(t);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <button className="ld" onClick={onDone} aria-label="Skip">
      <Mascot size={96} className="gt-bob" />
      <span className="ld-brand"><Brand /></span>
      <span className="ld-facts">
        {FACTS.map((f, i) => (
          <span key={f.title} className="ld-fact gt-rise" style={{ animationDelay: `${0.15 + i * 0.35}s` }}>
            <span className="gt-tile-icon ld-icon"><Icon name={f.icon} size={24} weight="fill" /></span>
            <span>
              <span className="gt-tile-title ld-line">{f.title}</span>
              <span className="gt-tile-desc ld-line">{f.body}</span>
            </span>
          </span>
        ))}
      </span>
      <span className="ld-bar"><i /></span>
      <style>{`
        .ld { width: 100%; height: 100%; display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 24px; }
        .ld-brand { margin-top: 10px; }
        .ld-facts { display: flex; flex-direction: column; gap: 18px; margin: 40px 0 44px; }
        .ld-fact { display: flex; align-items: center; gap: 14px; text-align: left; }
        .ld-icon { background: var(--gt-em-soft); }
        .ld-line { display: block; }
        .ld-bar { width: 120px; height: 6px; border-radius: 99px; background: var(--gt-line); overflow: hidden; }
        .ld-bar i { display: block; height: 100%; border-radius: 99px; background: var(--gt-em); animation: ld-fill ${SHOW_MS}ms linear both; }
        @keyframes ld-fill { from { width: 0; } to { width: 100%; } }
      `}</style>
    </button>
  );
}
