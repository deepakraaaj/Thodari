import { useState } from 'react';
import { Icon } from './Icon';

/** The ride code in big letters; tap to copy. */
export function RideCode({ code, onCopied }: { code: string; onCopied?: () => void }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
      onCopied?.();
    } catch { /* clipboard blocked: the code is on screen anyway */ }
  };
  return (
    <>
      <button className="cr-code gt-pop" onClick={copy} aria-label={`Ride code ${code}. Tap to copy.`}>
        {code.split('').map((ch, i) => <span key={i} style={{ animationDelay: `${0.1 + i * 0.05}s` }} className="gt-pop">{ch}</span>)}
      </button>
      <div className="cr-copied" aria-live="polite">
        {copied ? <><Icon name="check" size={16} /> Copied</> : <><Icon name="copy" size={16} /> Tap the code to copy</>}
      </div>
      <style>{`
        .cr-code { display: flex; gap: 8px; margin-top: 28px; }
        .cr-code span { width: 46px; height: 60px; border-radius: 14px; background: #fff; display: flex; align-items: center; justify-content: center;
          font-size: 30px; font-weight: 700; color: var(--gt-ink); box-shadow: inset 0 0 0 2px var(--gt-line), 0 4px 0 var(--gt-line); }
        .cr-copied { display: flex; align-items: center; gap: 6px; margin-top: 14px; font-weight: 600; font-size: 13.5px; color: var(--gt-em-d); min-height: 20px; }
      `}</style>
    </>
  );
}
