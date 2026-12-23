import { Building, Bus, Moon, PersonPin, Road, Stars, StopPin, Tag, Tree } from './art';

/* The pictures on Home. They need <ArtDefs /> on the same screen. */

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
      <PersonPin x={66} y={116} s={1.05} who="deepu" />
      <PersonPin x={256} y={100} s={1.05} who="you" />
      <Tag x={150} y={74} w={50} text="2 km" />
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
