import { Building, Bus, Moon, PersonPin, Road, Stars, StopPin, Tag, Tree } from './art';

/* One small picture per Home action. They need <ArtDefs /> on the same screen. */

const LAND = '#E6EFDD';

export function TrackPicture() {
  return (
    <svg viewBox="0 0 324 144" aria-hidden="true">
      <rect width="324" height="144" fill={LAND} />
      <path d="M210-10C214 26 268 44 340 36V-10z" fill="url(#art-water)" />
      <Road d="M140-10V154" w={8} />
      <Road d="M-10 122C70 126 118 82 178 92S262 106 340 80" w={16} />
      <path d="M66 116C112 106 132 86 178 92S226 101 256 100" stroke="#0FA56E" strokeWidth="5.5" strokeLinecap="round" fill="none" />
      <Building x={158} y={30} w={34} h={28} />
      <Building x={200} y={120} w={40} h={30} color="#FBE9DA" />
      <Tree x={24} y={72} /><Tree x={112} y={60} s={0.9} /><Tree x={122} y={140} s={0.9} /><Tree x={300} y={140} />
      <PersonPin x={66} y={116} s={1.05} who="asha" />
      <PersonPin x={256} y={100} s={1.05} who="you" />
      <Tag x={150} y={74} w={50} text="2 km" />
    </svg>
  );
}

export function GroupPicture() {
  return (
    <svg viewBox="0 0 156 96" aria-hidden="true">
      <rect width="156" height="96" fill={LAND} />
      <Road d="M-5 84C50 84 100 72 165 74" w={14} />
      <Tree x={58} y={54} s={0.85} />
      <PersonPin x={26} y={83} s={0.86} who="ravi" color="#F0563A" />
      <PersonPin x={92} y={77} s={0.86} who="asha" />
      <PersonPin x={132} y={75} s={0.86} who="you" />
    </svg>
  );
}

export function CodePicture() {
  return (
    <svg viewBox="0 0 156 96" aria-hidden="true">
      <rect width="156" height="96" fill="#D9F2E6" />
      <rect x="12" y="23" width="132" height="54" rx="14" fill="#0B7D53" opacity=".16" />
      <rect x="12" y="19" width="132" height="54" rx="14" fill="#fff" />
      {[...'K7MPXR'].map((c, i) => (
        <g key={c}>
          <rect x={19 + i * 20} y="30" width="17" height="32" rx="5" fill="#E7F6EF" />
          <text x={27.5 + i * 20} y="51.5" textAnchor="middle" fontWeight="800" fontSize="14.5" fill="#0B7D53">{c}</text>
        </g>
      ))}
    </svg>
  );
}

export function WakePicture() {
  return (
    <svg viewBox="0 0 126 96" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <rect width="126" height="96" fill="#1B3644" />
      <Moon x={26} y={22} s={0.65} />
      <Stars at={[[52, 14], [70, 28], [112, 12], [14, 44]]} />
      <Road d="M-5 80H131" w={15} night />
      <StopPin x={104} y={80} s={0.8} />
      <Bus x={42} y={82} s={0.8} />
    </svg>
  );
}
