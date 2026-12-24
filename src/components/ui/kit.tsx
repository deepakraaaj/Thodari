import { useEffect, useRef, type ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon, type IconName } from './Icon';
import type { GroupContext } from '../../types';

/** Rider colours: saturated enough to read on a map, calm enough to look premium. */
export const RIDER_COLORS = ['#0FA56E', '#4C8DF6', '#F0A020', '#E5577A', '#8B5CF6', '#14A3B8', '#F0763A', '#5B6CF0'];

export function pickRiderColor(): string {
  return RIDER_COLORS[Math.floor(Math.random() * RIDER_COLORS.length)];
}

export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export const ACTIVITIES: Record<GroupContext, { label: string; noun: string; icon: IconName; hint: string }> = {
  biker:      { label: 'Bike ride',     noun: 'ride',   icon: 'motorcycle',  hint: 'Highways, ghats and city runs' },
  trekking:   { label: 'Trek or hike',  noun: 'trek',   icon: 'mountains',   hint: 'Trails where signal comes and goes' },
  convoy:     { label: 'Road trip',     noun: 'trip',   icon: 'car',         hint: 'Two or more cars together' },
  family:     { label: 'Family outing', noun: 'outing', icon: 'users-three', hint: 'Malls, fairs, busy places' },
  pilgrimage: { label: 'Pilgrimage',    noun: 'yatra',  icon: 'lotus',       hint: 'Big, slow-moving groups' },
  tour_guide: { label: 'Tour group',    noun: 'tour',   icon: 'backpack',    hint: 'One guide, many travellers' },
  delivery:   { label: 'Team on the move', noun: 'shift', icon: 'package',   hint: 'Field teams and deliveries' },
};

export const ACTIVITY_ORDER: GroupContext[] = ['biker', 'trekking', 'convoy', 'family', 'pilgrimage', 'tour_guide', 'delivery'];

export function Avatar({ name, color, size = 40 }: { name: string; color: string; size?: number }) {
  return (
    <div className="gt-av" style={{ width: size, height: size, background: color, fontSize: Math.round(size * 0.36) }}>
      {initials(name)}
    </div>
  );
}

export function AvatarStack({ people, size = 32, max = 4 }: { people: { name: string; color: string }[]; size?: number; max?: number }) {
  const shown = people.slice(0, max);
  const extra = people.length - shown.length;
  return (
    <div className="gt-avs">
      {shown.map((p, i) => <Avatar key={i} name={p.name} color={p.color} size={size} />)}
      {extra > 0 && (
        <div className="gt-av" style={{ width: size, height: size, background: '#E4E9E6', color: 'var(--gt-ink-2)', fontSize: Math.round(size * 0.34) }}>
          +{extra}
        </div>
      )}
    </div>
  );
}

/** The Thodari pin. Happy when everyone is together, worried when someone isn't. */
export function Mascot({ size = 96, mood = 'happy', className }: { size?: number; mood?: 'happy' | 'worried' | 'cheer' | 'sleep'; className?: string }) {
  const body = mood === 'worried' ? 'var(--gt-sun)' : 'var(--gt-em)';
  const shade = mood === 'worried' ? 'var(--gt-sun-d)' : 'var(--gt-em-d)';
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" className={className} aria-hidden="true">
      <ellipse cx="50" cy="94" rx="18" ry="3.5" fill="#11201A" opacity=".08" />
      <path d="M50 6C30 6 17 21 17 39c0 25 33 50 33 50s33-25 33-50C83 21 70 6 50 6z" fill={body} />
      <path d="M50 6C30 6 17 21 17 39c0 6 2 12 5 18C26 30 42 14 66 11 61 8 56 6 50 6z" fill="#fff" opacity=".16" />
      {mood === 'cheer' ? (
        <>
          <path d="M33 40 Q39 32 45 40" stroke="var(--gt-ink)" strokeWidth="4" fill="none" strokeLinecap="round" />
          <path d="M55 40 Q61 32 67 40" stroke="var(--gt-ink)" strokeWidth="4" fill="none" strokeLinecap="round" />
          <path d="M40 52 Q50 64 60 52 Z" fill="var(--gt-ink)" />
        </>
      ) : mood === 'sleep' ? (
        <>
          <path d="M33 38 Q39 44 45 38" stroke="var(--gt-ink)" strokeWidth="3.5" fill="none" strokeLinecap="round" />
          <path d="M55 38 Q61 44 67 38" stroke="var(--gt-ink)" strokeWidth="3.5" fill="none" strokeLinecap="round" />
          <circle cx="50" cy="55" r="3.5" fill={shade} />
        </>
      ) : (
        <>
          <circle cx="39" cy="38" r="8.5" fill="#fff" />
          <circle cx="61" cy="38" r="8.5" fill="#fff" />
          <circle cx="40.5" cy={mood === 'worried' ? 41 : 40} r="4" fill="var(--gt-ink)" />
          <circle cx="62.5" cy={mood === 'worried' ? 41 : 40} r="4" fill="var(--gt-ink)" />
          <circle cx="42" cy="38.5" r="1.3" fill="#fff" />
          <circle cx="64" cy="38.5" r="1.3" fill="#fff" />
          {mood === 'worried' ? (
            <path d="M43 58 Q50 53 57 58" stroke={shade} strokeWidth="3.5" fill="none" strokeLinecap="round" />
          ) : (
            <path d="M42 54 Q50 60 58 54" stroke={shade} strokeWidth="3.5" fill="none" strokeLinecap="round" />
          )}
        </>
      )}
      <circle cx="31" cy="50" r="4" fill="#FF9B7A" opacity=".5" />
      <circle cx="69" cy="50" r="4" fill="#FF9B7A" opacity=".5" />
    </svg>
  );
}

/**
 * Thodari mark: a bold lowercase "t" whose tail runs on like a road,
 * with a rider following at the end. "Thodari" is Tamil for "follow along".
 */
export function LogoMark({ size = 28, color = 'var(--gt-em, #0FA56E)' }: { size?: number; color?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      <path d="M42 22V60c0 12 7 18 19 18h3" stroke={color} strokeWidth="14" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M28 41h30" stroke={color} strokeWidth="14" strokeLinecap="round" />
      <circle cx="82" cy="78" r="8" fill={color} opacity=".5" />
    </svg>
  );
}

/** Wordmark used in headers. */
export function Brand() {
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <LogoMark size={28} />
      <span className="gt-wordmark" role="img" aria-label="thodari">thodar<span className="gt-wordmark-i">ı</span></span>
    </div>
  );
}

export function TopBar({ title, onBack, right }: { title?: string; onBack?: () => void; right?: ReactNode }) {
  const navigate = useNavigate();
  return (
    <div className="gt-topbar">
      <button className="gt-icon-btn" onClick={onBack ?? (() => (window.history.state?.idx > 0 ? navigate(-1) : navigate('/', { replace: true })))} aria-label="Back">
        <Icon name="arrow-left" size={20} />
      </button>
      <div className="gt-topbar-title">{title}</div>
      {right ?? <div className="gt-topbar-spacer" />}
    </div>
  );
}

export function Sheet({ onClose, children, label }: { onClose: () => void; children: ReactNode; label: string }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  // Screen readers start here, not on the page behind
  const sheet = useRef<HTMLDivElement>(null);
  useEffect(() => { sheet.current?.focus({ preventScroll: true }); }, [label]);
  return (
    <div className="gt-sheet-backdrop" onClick={onClose}>
      <div ref={sheet} className="gt-sheet" role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} style={{ outline: 'none' }} onClick={(e) => e.stopPropagation()}>
        <div className="gt-sheet-grip" />
        {children}
      </div>
    </div>
  );
}

/** "Are you sure?" before something that can't be undone. */
export function ConfirmSheet({ title, text, yes, no, onYes, onNo, busy }:
  { title: string; text: string; yes: string; no: string; onYes: () => void; onNo: () => void; busy?: boolean }) {
  return (
    <Sheet label={title} onClose={onNo}>
      <div style={{ textAlign: 'center', padding: '6px 4px 18px' }}>
        <div className="gt-h2">{title}</div>
        <p className="gt-sub" style={{ marginTop: 8 }}>{text}</p>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <button className="gt-btn gt-btn--warn" onClick={onYes} disabled={busy}>{yes}</button>
        <button className="gt-btn gt-btn--ghost" onClick={onNo}>{no}</button>
      </div>
    </Sheet>
  );
}
