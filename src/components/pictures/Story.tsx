import { useEffect, useRef, useState } from 'react';
import { storyAt } from '../../utils/story';
import { Brand } from '../ui/kit';
import { ArtDefs, Bus, Moon, Notice, PersonPin, StopPin, Tag, Town } from './art';

const DAY_ROAD = 'M-20 276 C50 270 66 226 118 222 S196 248 230 206 S262 156 400 154';
const NIGHT_ROAD = 'M-20 262 C70 262 90 196 170 200 S260 226 400 168';
/** A moment late in each scene, when the alert is up: the picture shown with reduced motion. */
const STILL = 0.85;

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const ease = (v: number) => { const c = clamp(v); return c * c * (3 - 2 * c); };
const wobble = (t: number) => Math.sin(t * 30);

/** Finds points along a road, as a share (0 to 1) of its length. */
function along(d: string) {
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', d);
  const length = path.getTotalLength();
  return { length, at: (share: number) => { const { x, y } = path.getPointAtLength(length * share); return { x, y }; } };
}
const day = along(DAY_ROAD);
const night = along(NIGHT_ROAD);

function FriendScene({ t }: { t: number }) {
  const go = ease(t / 0.62);
  const from = 0.12 + 0.54 * go;
  const asha = day.at(from);
  const you = day.at(0.84);
  const m = Math.round((2000 - 1800 * go) / 100) * 100;
  const near = ease((t - 0.6) / 0.08);
  return (
    <>
      <Town road={DAY_ROAD} />
      <path d={DAY_ROAD} stroke="#0FA56E" strokeWidth="7" strokeLinecap="round" fill="none"
        strokeDasharray={`0 ${day.length * from} ${day.length * (0.84 - from)} ${day.length}`} />
      <circle cx={you.x} cy={you.y} r={36 + 7 * wobble(t)} fill="#0FA56E" opacity={0.2 * near} />
      <PersonPin {...you} s={1.12} who="you" />
      <PersonPin {...asha} s={1.12} who="asha" />
      <Tag x={you.x} y={you.y + 22} w={42} text="You" />
      <Tag x={asha.x} y={asha.y + 22} w={102} text={`Asha · ${m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`}`} />
      <Notice show={near} title="Asha is close" body="200 m away, on the way to you" color="#0FA56E" icon="bell" tilt={12 * wobble(t)} />
    </>
  );
}

function GroupScene({ t }: { t: number }) {
  const go = ease(t / 0.75);
  const lead = 0.4 + 0.45 * go;
  const you = day.at(lead);
  const asha = day.at(lead - 0.16);
  const ravi = day.at(0.14 + 0.15 * go);
  const late = ease((t - 0.5) / 0.08);
  const behind = late > 0.5;
  return (
    <>
      <Town road={DAY_ROAD} />
      <circle cx={ravi.x} cy={ravi.y} r={36 + 7 * wobble(t)} fill="#F0563A" opacity={0.24 * late} />
      <PersonPin {...ravi} s={1.12} who="ravi" color={behind ? '#F0563A' : undefined} />
      <PersonPin {...you} s={1.12} who="you" />
      <PersonPin {...asha} s={1.12} who="asha" />
      <Tag x={you.x} y={you.y + 22} w={42} text="You" />
      <Tag x={asha.x} y={asha.y + 22} w={52} text="Asha" />
      <Tag x={ravi.x} y={ravi.y + 22} w={behind ? 94 : 48} text={behind ? 'Ravi · 600 m' : 'Ravi'} alert={behind} />
      <Notice show={late} title="Ravi is falling behind" body="600 m behind the group" color="#F0563A" icon="bell" tilt={12 * wobble(t)} />
    </>
  );
}

function BusScene({ t }: { t: number }) {
  const bus = night.at(0.1 + 0.46 * ease(t / 0.7));
  const stop = night.at(0.82);
  const ring = ease((t - 0.58) / 0.08);
  return (
    <>
      <Town road={NIGHT_ROAD} night />
      <Moon x={56} y={44} s={1.2} opacity={1 - ring} />
      <circle cx={stop.x} cy={stop.y} r={76 + 3 * wobble(t) * ring} fill="#FFC24B" opacity=".2" />
      <circle cx={stop.x} cy={stop.y} r="76" fill="none" stroke="#FFC24B" strokeWidth="2" strokeDasharray="6 6" />
      <StopPin {...stop} s={1.12} />
      <Tag x={stop.x - 10} y={stop.y + 22} w={78} text="Your stop" />
      <Bus x={bus.x} y={bus.y + 6} s={0.92} />
      {ring < 0.5 && [0, 1, 2].map((i) => (
        <text key={i} x={bus.x - 8 + i * 13} y={bus.y - 40 - i * 12 - 4 * Math.sin(t * 20 + i)} fontWeight="700" fontSize={14 + i * 4} fill="#fff" opacity={0.65 + i * 0.15}>z</text>
      ))}
      <Notice show={ring} title="Wake up, your stop is near" body="1 km to go" color="#D98A12" icon="alarm" tilt={12 * wobble(t)} />
    </>
  );
}

const SCENES = [
  { Scene: FriendScene, name: 'Track a friend', caption: "Watch a friend come to you. Your phone rings when they're close." },
  { Scene: GroupScene, name: 'Group ride', caption: 'Ride as a group. Get an alert if anyone falls behind.' },
  { Scene: BusScene, name: 'Wake-up alarm', caption: 'Sleep on the bus. An alarm wakes you before your stop.' },
];

/**
 * The first screen's explanation: a map that acts out what Thodari does, scene after scene.
 * Someone opening an invite link sees only the friend scene, and is told why they are here.
 */
export function Story({ invited }: { invited: boolean }) {
  const count = invited ? 1 : SCENES.length;
  const still = useRef(window.matchMedia('(prefers-reduced-motion: reduce)').matches).current;
  // A new object on every tap, so tapping the current dot plays its scene again
  const [from, setFrom] = useState({ scene: 0 });
  const [now, setNow] = useState({ scene: 0, t: still ? STILL : 0 });

  useEffect(() => {
    if (still) { setNow({ scene: from.scene, t: STILL }); return; }
    const start = performance.now();
    let frame = requestAnimationFrame(function draw(time) {
      setNow(storyAt(from.scene, Math.max(0, time - start), count));
      frame = requestAnimationFrame(draw);
    });
    return () => cancelAnimationFrame(frame);
  }, [from, count, still]);

  const { Scene, caption } = SCENES[now.scene];

  return (
    <div className="story">
      <ArtDefs />
      <div className="story-map" aria-hidden="true"><svg viewBox="0 0 360 336"><Scene t={now.t} /></svg></div>
      <div className="story-brand"><Brand /></div>
      <h1 className="gt-h1 gt-center">{invited ? 'Your friend invited you' : 'See your friends live on a map'}</h1>
      <p className="story-caption">{invited ? 'Add your name to see each other live on a map.' : caption}</p>
      {!invited && (
        <div className="story-dots">
          {SCENES.map((s, i) => (
            <button key={s.name} type="button" className={i === now.scene ? 'on' : ''} aria-label={`Show: ${s.name}`} aria-pressed={i === now.scene}
              onClick={() => setFrom({ scene: i })}><i /></button>
          ))}
        </div>
      )}
      <style>{`
        .story { flex-shrink: 0; margin: calc(-16px - var(--safe-top)) -20px 0; }
        .story-map { position: relative; overflow: hidden; background: #E6EFDD; height: calc(var(--safe-top) + min(min(100vw, 520px) * .933, 44vh)); }
        .story-map svg { position: absolute; left: 0; top: var(--safe-top); width: 100%; overflow: visible; font-family: var(--gt-font); }
        .story-brand { position: relative; width: fit-content; margin: -23px auto 14px; padding: 8px 18px 8px 12px; border-radius: 99px; background: var(--gt-bg); }
        .story h1 { padding: 0 20px; text-wrap: balance; }
        .story-caption { min-height: 46px; margin-top: 8px; padding: 0 24px; text-align: center; font-size: 15.5px; line-height: 1.45; color: var(--gt-ink-2); text-wrap: balance; }
        .story-dots { display: flex; justify-content: center; }
        .story-dots button { padding: 16px 6px; }
        .story-dots i { display: block; width: 8px; height: 8px; border-radius: 99px; background: #C6D1CB; transition: width .3s, background .3s; }
        .story-dots .on i { width: 26px; background: var(--gt-em); }
      `}</style>
    </div>
  );
}
