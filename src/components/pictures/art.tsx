import { memo, type ReactNode } from 'react';
import { Alarm, Bell } from '@phosphor-icons/react';

/* Drawn parts for the first screen's story and the Home pictures. All SVG, so they work offline. */

const INK = '#11201A';
const SHADE = '#0B2018';

/** Shared gradients and clips. Render once on any screen that uses the pictures. */
export function ArtDefs() {
  return (
    <svg width="0" height="0" style={{ position: 'absolute' }} aria-hidden="true">
      <defs>
        <clipPath id="art-face"><circle cy="-33" r="17" /></clipPath>
        <radialGradient id="art-shadow"><stop stopColor={SHADE} stopOpacity=".38" /><stop offset="1" stopColor={SHADE} stopOpacity="0" /></radialGradient>
        <linearGradient id="art-gloss" x2="0" y2="1"><stop stopColor="#fff" stopOpacity=".28" /><stop offset=".6" stopColor="#fff" stopOpacity="0" /></linearGradient>
        <linearGradient id="art-bus" x2="0" y2="1"><stop stopColor="#fff" /><stop offset="1" stopColor="#DCE6EA" /></linearGradient>
        <linearGradient id="art-window" x2="1" y2="1"><stop stopColor="#FFE9AE" /><stop offset="1" stopColor="#F7C65A" /></linearGradient>
        <linearGradient id="art-beam"><stop stopColor="#FFE9AE" stopOpacity=".75" /><stop offset="1" stopColor="#FFE9AE" stopOpacity="0" /></linearGradient>
        <linearGradient id="art-water" x2="0" y2="1"><stop stopColor="#A9D9EC" /><stop offset="1" stopColor="#C6E8F3" /></linearGradient>
      </defs>
    </svg>
  );
}

interface At { x: number; y: number; s?: number }
const place = ({ x, y, s = 1 }: At) => `translate(${x} ${y}) scale(${s})`;

/* ── People and pins ─────────────────────────────────── */

export type Who = 'deepu' | 'gopu' | 'you';

const PEOPLE: Record<Who, { color: string; bg: string; shirt: string; skin: string; back?: ReactNode; hair: ReactNode }> = {
  deepu: {
    color: '#3F7FF0', bg: '#DCE8FF', shirt: '#3F7FF0', skin: '#C98B62',
    back: <path d="M-10-36c0-8 4-12 10-12s10 4 10 12v15h-20z" fill="#2A1A17" />,
    hair: <><path d="M-8.3-33c-.6-8 3-12.2 8.3-12.2S8.9-41 8.3-33c-1.7-4-5-6-8.3-7.5C-3.3-39-6.6-37-8.3-33z" fill="#2A1A17" /><circle cy="-38" r=".9" fill="#D5304B" /></>,
  },
  gopu: {
    color: '#E8932A', bg: '#FFEBCF', shirt: '#8A4FD0', skin: '#A96F4A',
    hair: <>
      <path d="M-8.6-34c-1-8 3-12 8.6-12s9.6 4 8.6 12c-1-3-2-4.5-3.5-5.5-4 1.2-8 1-10.7 0-1.5 1-2.5 2.5-3 5.5z" fill="#1D1614" />
      <path d="M-7.4-30.5c.5 6 3.7 8.5 7.4 8.5s6.9-2.5 7.4-8.5c-1.5 2.5-4 3-7.4 3s-5.9-.5-7.4-3z" fill="#1D1614" />
    </>,
  },
  you: {
    color: '#0FA56E', bg: '#D5F3E5', shirt: '#0B7D53', skin: '#D7A07A',
    hair: <path d="M-8.7-33.5c-1.5-9 3-13 9-13 5.5 0 9.7 4 8.4 13-1-3.5-2-5-3.7-6.2-3 .8-8.5.4-10.5-1.3-1.2 2-2.6 4-3.2 7.5z" fill="#4A2C1D" />,
  },
};

const DROP = 'M0 0C-3-7-22-16-22-33a22 22 0 0 1 44 0C22-16 3-7 0 0z';

function Drop({ color, children, ...at }: At & { color: string; children: ReactNode }) {
  return (
    <g transform={place(at)}>
      <ellipse rx="15" ry="5" fill="url(#art-shadow)" />
      <path d={DROP} fill="#fff" stroke="#fff" strokeWidth="4" strokeLinejoin="round" />
      <path d={DROP} fill={color} />
      <path d={DROP} fill="url(#art-gloss)" />
      {children}
    </g>
  );
}

const Face = memo(function Face({ who }: { who: Who }) {
  const p = PEOPLE[who];
  return (
    <>
      <circle cy="-33" r="18.5" fill="#fff" />
      <g clipPath="url(#art-face)">
        <circle cy="-33" r="17" fill={p.bg} />
        {p.back}
        <path d="M-15-12c0-7 6-9.5 15-9.5S15-19 15-12z" fill={p.shirt} />
        <path d="M-3.3-26h6.6v5.5a3.3 3 0 0 1-6.6 0z" fill={p.skin} />
        <path d="M-3.3-24.5q3.3 2.5 6.6 0v2q-3.3 2-6.6 0z" opacity=".14" />
        <ellipse cy="-33" rx="8" ry="9" fill={p.skin} />
        {p.hair}
        <circle cx="-3" cy="-33" r="1.15" fill="#1B1310" />
        <circle cx="3" cy="-33" r="1.15" fill="#1B1310" />
        <path d="M-2.7-28.7q2.7 2.3 5.4 0" stroke="#fff" strokeWidth="1.3" fill="none" strokeLinecap="round" />
      </g>
    </>
  );
});

export const PersonPin = memo(function PersonPin({ who, color, ...at }: At & { who: Who; color?: string }) {
  return <Drop {...at} color={color ?? PEOPLE[who].color}><Face who={who} /></Drop>;
});

export function StopPin(at: At) {
  return <Drop {...at} color="#F0A020"><Alarm x={-14} y={-47} size={28} weight="fill" color="#fff" /></Drop>;
}

/** Small label under a pin. `w` is its width, chosen to fit the text. */
export function Tag({ x, y, w, text, alert }: At & { w: number; text: string; alert?: boolean }) {
  return (
    <g transform={place({ x, y })}>
      <rect x={-w / 2} y="-11" width={w} height="25" rx="12.5" fill={SHADE} opacity=".12" />
      <rect x={-w / 2} y="-13" width={w} height="25" rx="12.5" fill={alert ? '#C13E26' : '#fff'} />
      <text y="4" textAnchor="middle" fontWeight="700" fontSize="12.5" fill={alert ? '#fff' : INK}>{text}</text>
    </g>
  );
}

/** An alert that looks like a phone notification, centred on 0,0. The icon rings by CSS (.art-ring). */
export const Notice = memo(function Notice({ title, body, color, icon }: { title: string; body: string; color: string; icon: 'bell' | 'alarm' }) {
  const I = icon === 'bell' ? Bell : Alarm;
  return (
    <>
      <rect x="-150" y="-24" width="300" height="60" rx="20" fill={SHADE} opacity=".14" />
      <rect x="-150" y="-28" width="300" height="60" rx="20" fill="#fff" />
      <rect x="-140" y="-18" width="40" height="40" rx="13" fill={color} />
      <g transform="translate(-120 2)"><g className="art-ring"><I x={-12.5} y={-12.5} size={25} weight="fill" color="#fff" /></g></g>
      <text x="-88" y="-2" fontWeight="700" fontSize="15.5" fill={INK}>{title}</text>
      <text x="-88" y="17" fontWeight="500" fontSize="12.5" fill="#5F6F68">{body}</text>
    </>
  );
});

/* ── Map ─────────────────────────────────────────────── */

export function Tree({ night, ...at }: At & { night?: boolean }) {
  return (
    <g transform={place(at)}>
      <ellipse cx="2" cy="1" rx="10" ry="3.5" fill={SHADE} opacity=".12" />
      <rect x="-1.5" y="-7" width="3" height="8" rx="1" fill={night ? '#3A3F3C' : '#9A7552'} />
      <circle cy="-14" r="9.5" fill={night ? '#23505A' : '#7DBD7C'} />
      <circle cx="-2.5" cy="-16.5" r="6" fill={night ? '#2C5F69' : '#9BD095'} />
    </g>
  );
}

export function Building({ x, y, w, h, night, color = '#F7F5EE' }: At & { w: number; h: number; night?: boolean; color?: string }) {
  return (
    <g transform={place({ x, y })}>
      <rect x="4" y="6" width={w} height={h} rx="6" fill={SHADE} opacity=".08" />
      <rect width={w} height={h} rx="6" fill={night ? '#2B4C5C' : '#D3D9CF'} />
      <rect y="-6" width={w} height={h} rx="6" fill={night ? '#35596A' : color} />
      {night
        ? Array.from({ length: Math.ceil((w - 14) / 12) }, (_, i) => <rect key={i} x={8 + i * 12} y="2" width="5" height="6" rx="1.5" fill="#FFD983" opacity={i % 3 === 1 ? 0.25 : 0.85} />)
        : <rect x="6" width={w - 12} height={h - 12} rx="4" fill={SHADE} opacity=".04" />}
    </g>
  );
}

export function Road({ d, w, night }: { d: string; w: number; night?: boolean }) {
  return (
    <>
      <path d={d} stroke={night ? '#122A36' : '#C5D2C6'} strokeWidth={w + 4} fill="none" />
      <path d={d} stroke={night ? '#466777' : '#fff'} strokeWidth={w} fill="none" />
    </>
  );
}

/** The story's town. The story happens in 360 x 336; the town carries on above and below to fill any screen. */
export const Town = memo(function Town({ road, night }: { road: string; night?: boolean }) {
  return (
    <>
      <rect y="-300" width="360" height="1200" fill={night ? '#1B3644' : '#E6EFDD'} />
      <path d="M236-300V-10C232 56 292 92 370 82V-300z" fill={night ? '#142B38' : 'url(#art-water)'} />
      <path d="M262 22q9-6 18 0t18 0M306 48q9-6 18 0t18 0" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" fill="none" opacity={night ? 0.12 : 0.7} />
      <rect x="-10" y="60" width="104" height="96" rx="22" fill={night ? '#21434F' : '#CFE6C3'} />
      <Road d="M112-300V900M-10 184H112M252 900V190M252 296H370M-10 420H370M112 560H370" w={9} night={night} />
      <Road d={road} w={20} night={night} />
      <path d={road} stroke={night ? '#7F9BA8' : '#D3DCD3'} strokeWidth="1.8" strokeDasharray="9 9" fill="none" />
      {[[20, 96, 1], [48, 84, 1.2], [76, 104, 0.95], [34, 136, 1.15], [70, 146, 0.9]].map(([x, y, s]) => <Tree key={x} x={x} y={y} s={s} night={night} />)}
      <Building x={132} y={104} w={44} h={38} night={night} />
      <Building x={186} y={120} w={34} h={32} night={night} color="#FBE9DA" />
      <Building x={136} y={276} w={46} h={38} night={night} color="#E4ECF6" />
      <Building x={194} y={264} w={38} h={50} night={night} />
      <Building x={278} y={232} w={46} h={40} night={night} color="#FBE9DA" />
      <Building x={20} y={298} w={50} h={30} night={night} />
      <Tree x={338} y={286} night={night} />
      <Tree x={270} y={330} s={1.1} night={night} />
      <Tree x={86} y={320} s={0.9} night={night} />
      <rect x="132" y="446" width="100" height="92" rx="20" fill={night ? '#21434F' : '#CFE6C3'} />
      {[[156, 486, 1.1], [184, 476, 0.9], [208, 496, 1.15], [172, 522, 0.95], [70, 372, 1], [96, 396, 0.85], [336, 392, 1], [24, 540, 1.1]].map(([x, y, s]) => <Tree key={x} x={x} y={y} s={s} night={night} />)}
      <Building x={18} y={352} w={38} h={46} night={night} color="#E4ECF6" />
      <Building x={136} y={352} w={52} h={42} night={night} color="#FBE9DA" />
      <Building x={278} y={330} w={42} h={40} night={night} />
      <Building x={20} y={452} w={60} h={40} night={night} color="#FBE9DA" />
      <Building x={276} y={454} w={56} h={56} night={night} color="#E4ECF6" />
      <Building x={136} y={592} w={60} h={44} night={night} />
      <Building x={278} y={594} w={48} h={48} night={night} color="#FBE9DA" />
      <Building x={24} y={604} w={54} h={44} night={night} />
      {night && <Stars at={[[30, 24], [90, 40], [150, 20], [200, 52], [310, 30], [60, -40], [170, -30], [290, -50], [40, -120], [210, -110]]} />}
    </>
  );
});

/* ── Night bus ───────────────────────────────────────── */

export function Stars({ at }: { at: number[][] }) {
  return <>{at.map(([x, y]) => <circle key={x} cx={x} cy={y} r="1.4" fill="#fff" opacity=".7" />)}</>;
}

export function Moon({ opacity, ...at }: At & { opacity?: number }) {
  return <path transform={place(at)} opacity={opacity} d="M4-14A14 14 0 1 0 14 6 12 12 0 0 1 4-14z" fill="#FFE7A8" />;
}

export const Bus = memo(function Bus(at: At) {
  return (
    <g transform={place(at)}>
      <ellipse cy="1" rx="42" ry="5" fill="url(#art-shadow)" />
      <path d="M36-13L92-24V6L36-7z" fill="url(#art-beam)" />
      <rect x="-38" y="-38" width="76" height="34" rx="8" fill="url(#art-bus)" />
      <path d="M-38-17H38V-10a6 6 0 0 1-6 6H-32a6 6 0 0 1-6-6z" fill="#0FA56E" />
      <path d="M-38-17H38v2.5H-38z" fill="#0B7D53" />
      <rect x="-33" y="-33" width="13" height="12" rx="2.5" fill="url(#art-window)" />
      <rect x="-17" y="-33" width="13" height="12" rx="2.5" fill="url(#art-window)" />
      <rect x="-1" y="-33" width="11" height="26" rx="2.5" fill="#24414F" />
      <path d="M4.5-33V-7" stroke="#5E7F8E" strokeWidth="1.2" />
      <rect x="13" y="-33" width="9" height="12" rx="2.5" fill="url(#art-window)" />
      <path d="M25-33h6a5 5 0 0 1 5 5v7H25z" fill="#8CC7DE" />
      <rect x="34" y="-13" width="4" height="5" rx="1.5" fill="#FFE9AE" />
      <rect x="-38" y="-13" width="3" height="5" rx="1" fill="#F0563A" />
      {[-21, 24].map((x) => <g key={x}><circle cx={x} cy="-4" r="7" fill="#17252B" /><circle cx={x} cy="-4" r="3" fill="#B9C7CC" /></g>)}
    </g>
  );
});
