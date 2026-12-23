import { Capacitor } from '@capacitor/core';
import { useAppStore, type ToneStyle } from '../../stores/appStore';
import { RidePermissions } from '../../services/ridePermissions';

const STYLES: { style: ToneStyle; label: string; desc: string }[] = [
  { style: 'game', label: 'Game', desc: 'Level up, you win' },
  { style: 'kuthu', label: 'Kuthu', desc: 'Folk drums' },
  { style: 'night', label: 'Night', desc: 'Flute and guitar' },
];

/** Which of Thodari's tone sets this phone plays. Tapping one plays it at alarm volume, like the real alert. */
export function TonePicker() {
  const toneStyle = useAppStore((s) => s.toneStyle);
  const pick = (style: ToneStyle) => {
    useAppStore.setState({ toneStyle: style });
    if (Capacitor.isNativePlatform()) RidePermissions.previewTone({ style }).catch(() => {});
  };
  return (
    <div style={{ width: '100%' }}>
      <div className="gt-label" style={{ marginBottom: 10 }}>Tone style</div>
      <div className="tp-row">
        {STYLES.map((t) => (
          <button key={t.style} className={`tp-tone ${toneStyle === t.style ? 'tp-tone--on' : ''}`} onClick={() => pick(t.style)} aria-pressed={toneStyle === t.style}>
            <span className="tp-label">{t.label}</span>
            <span className="tp-desc">{t.desc}</span>
          </button>
        ))}
      </div>
      <p className="gt-sub" style={{ fontSize: 13, margin: '10px 2px 0' }}>Tap to hear it. Uses your alarm volume.</p>
      <style>{`
        .tp-row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 10px; }
        .tp-tone { display: flex; flex-direction: column; align-items: center; gap: 4px; padding: 12px 6px; background: #fff; border-radius: var(--gt-r);
          box-shadow: inset 0 0 0 2px var(--gt-line), 0 4px 0 var(--gt-line); transition: transform .09s, box-shadow .15s, background .15s; }
        .tp-tone:active { transform: translateY(3px); box-shadow: inset 0 0 0 2px var(--gt-line); }
        .tp-tone--on { background: var(--gt-em-soft); box-shadow: inset 0 0 0 2px var(--gt-em), 0 4px 0 var(--gt-em); }
        .tp-label { font-weight: 900; font-size: 14.5px; color: var(--gt-ink); }
        .tp-desc { font-weight: 700; font-size: 11.5px; color: var(--gt-mute); line-height: 1.2; text-align: center; }
      `}</style>
    </div>
  );
}
