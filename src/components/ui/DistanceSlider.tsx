import type { CSSProperties } from 'react';
import { STOPS, stopOf } from '../../services/friendWatch';

/** Pick a distance by sliding from `near` out to far. `onSlide` gets a position in STOPS. */
export function DistanceSlider({ m, near, label, onSlide }: { m: number; near: string; label: string; onSlide: (stop: number) => void }) {
  const at = stopOf(m);
  return (
    <div className="ds">
      <span>{near}</span>
      <input type="range" min={0} max={STOPS.length - 1} step={1} value={at}
        style={{ '--at': `${(at / (STOPS.length - 1)) * 100}%` } as CSSProperties}
        onChange={(e) => onSlide(Number(e.target.value))} aria-label={label} aria-valuetext={`${m} metres`} />
      <span>Far</span>
      <style>{`
        .ds { display: flex; align-items: center; gap: 10px; font-weight: 700; font-size: 12.5px; color: var(--gt-mute); }
        .ds input { flex: 1; min-width: 0; height: 44px; margin: 0; background: transparent; appearance: none; -webkit-appearance: none; touch-action: pan-y; }
        .ds input::-webkit-slider-runnable-track { height: 8px; border-radius: 99px;
          background: linear-gradient(to right, var(--gt-em) var(--at), #DDE3DE var(--at)); }
        .ds input::-webkit-slider-thumb { -webkit-appearance: none; width: 30px; height: 30px; margin-top: -11px; border-radius: 50%;
          background: var(--gt-em); border: 4px solid #fff; box-shadow: 0 2px 8px rgba(17, 32, 26, 0.3); }
      `}</style>
    </div>
  );
}
