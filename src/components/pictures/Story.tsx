import { memo, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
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

/** How the 360-wide picture sits on this screen: `u` is pixels per unit, `drop` moves the town down to mid-screen. */
interface Fit { u: number; drop: number }
interface SceneProps { t: number; fit: Fit }
type Box = [x: number, y: number, w: number, h: number];

/**
 * One moving thing on its own layer: moving it slides the finished drawing instead of drawing it
 * again, which is what keeps this smooth on a phone. `box` is the drawing's area around its 0,0.
 */
function Sprite({ fit: { u }, x, y, s = 1, opacity = 1, box, children }: { fit: Fit; x: number; y: number; s?: number; opacity?: number; box: Box; children: ReactNode }) {
  const [bx, by, w, h] = box;
  return (
    <svg className="story-layer" viewBox={box.join(' ')} style={{
      width: w * u, height: h * u, opacity, transformOrigin: `${-bx * u}px ${-by * u}px`,
      transform: `translate3d(${(x + bx) * u}px, ${(y + by) * u}px, 0) scale(${s})`,
    }}>{children}</svg>
  );
}

interface Spot { fit: Fit; x: number; y: number }
const Pin = ({ who, color, ...at }: Spot & { who: 'you' | 'deepu' | 'gopu'; color?: string }) =>
  <Sprite {...at} box={[-30, -66, 60, 74]}><PersonPin x={0} y={0} s={1.12} who={who} color={color} /></Sprite>;
/** A pin's name, kept inside the picture. */
const Label = ({ x, y, w, text, alert, fit }: Spot & { w: number; text: string; alert?: boolean }) =>
  <Sprite fit={fit} x={Math.max(6 + w / 2, Math.min(x, 354 - w / 2))} y={y + 22} box={[-w / 2 - 1, -14, w + 2, 30]}><Tag x={0} y={0} w={w} text={text} alert={alert} /></Sprite>;
const Halo = ({ color, opacity, t, ...at }: Spot & { color: string; opacity: number; t: number }) =>
  <Sprite {...at} s={1 + 0.17 * wobble(t)} opacity={opacity} box={[-44, -44, 88, 88]}><circle r="36" fill={color} /></Sprite>;
const Alert = ({ show, fit, ...n }: { show: number; fit: Fit; title: string; body: string; color: string; icon: 'bell' | 'alarm' }) =>
  <Sprite fit={fit} x={180} y={14 + 34 * show} opacity={show} box={[-152, -30, 304, 68]}><Notice {...n} /></Sprite>;

/** The map under a scene: drawn once, then only moved. */
const Ground = memo(function Ground({ road, dark, fit }: { road: string; dark?: boolean; fit: Fit }) {
  return (
    <svg className="story-layer" viewBox="0 -300 360 1200" style={{ width: 360 * fit.u, height: 1200 * fit.u, transform: `translate3d(0, ${(fit.drop - 300) * fit.u}px, 0)` }}>
      <Town road={road} night={dark} />
    </svg>
  );
});

const spots = (road: typeof day, fit: Fit) => (share: number): Spot => { const p = road.at(share); return { x: p.x, y: p.y + fit.drop, fit }; };

function FriendScene({ t, fit }: SceneProps) {
  const at = spots(day, fit);
  const go = ease(t / 0.62);
  const from = 0.12 + 0.54 * go;
  const deepu = at(from);
  const you = at(0.84);
  const m = Math.round((2000 - 1800 * go) / 100) * 100;
  const near = ease((t - 0.6) / 0.08);
  return (
    <>
      <Ground road={DAY_ROAD} fit={fit} />
      <Sprite fit={fit} x={0} y={fit.drop} box={[0, 140, 360, 140]}>
        <path d={DAY_ROAD} stroke="#0FA56E" strokeWidth="7" strokeLinecap="round" fill="none"
          strokeDasharray={`0 ${day.length * from} ${day.length * (0.84 - from)} ${day.length}`} />
      </Sprite>
      <Halo {...you} color="#0FA56E" opacity={0.2 * near} t={t} />
      <Pin {...you} who="you" />
      <Label {...you} w={98} text="Deepak (you)" />
      <Pin {...deepu} who="deepu" />
      <Label {...deepu} w={112} text={`Deepu · ${m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`}`} />
      <Alert show={near} fit={fit} title="Deepu is close" body="200 m away, on the way to you" color="#0FA56E" icon="bell" />
    </>
  );
}

function GroupScene({ t, fit }: SceneProps) {
  const at = spots(day, fit);
  const go = ease(t / 0.75);
  const lead = 0.5 + 0.35 * go;
  const you = at(lead);
  const deepu = at(lead - 0.2);
  const gopu = at(0.1 + 0.17 * go);
  const late = ease((t - 0.5) / 0.08);
  const behind = late > 0.5;
  return (
    <>
      <Ground road={DAY_ROAD} fit={fit} />
      <Halo {...gopu} color="#F0563A" opacity={0.24 * late} t={t} />
      <Pin {...gopu} who="gopu" color={behind ? '#F0563A' : undefined} />
      <Pin {...you} who="you" />
      <Label {...you} w={98} text="Deepak (you)" />
      <Pin {...deepu} who="deepu" />
      <Label {...deepu} w={60} text="Deepu" />
      <Label {...gopu} w={behind ? 102 : 56} text={behind ? 'Gopu · 600 m' : 'Gopu'} alert={behind} />
      <Alert show={late} fit={fit} title="Gopu is falling behind" body="600 m behind the group" color="#F0563A" icon="bell" />
    </>
  );
}

function BusScene({ t, fit }: SceneProps) {
  const at = spots(night, fit);
  const bus = at(0.1 + 0.46 * ease(t / 0.7));
  const stop = at(0.82);
  const ring = ease((t - 0.58) / 0.08);
  return (
    <>
      <Ground road={NIGHT_ROAD} dark fit={fit} />
      <Sprite fit={fit} x={56} y={44 + fit.drop} opacity={1 - ring} box={[-20, -20, 40, 40]}><Moon x={0} y={0} s={1.2} /></Sprite>
      <Sprite {...stop} box={[-78, -78, 156, 156]}>
        <circle r="76" fill="#FFC24B" opacity=".2" />
        <circle r="76" fill="none" stroke="#FFC24B" strokeWidth="2" strokeDasharray="6 6" />
        <StopPin x={0} y={0} s={1.12} />
      </Sprite>
      <Label {...stop} x={stop.x - 10} w={78} text="Your stop" />
      <Sprite {...bus} y={bus.y + 6} box={[-42, -40, 132, 48]}><Bus x={0} y={0} s={0.92} /></Sprite>
      <Sprite {...bus} y={bus.y - 40 - 4 * Math.sin(t * 20)} opacity={1 - ring} box={[-12, -46, 60, 50]}>
        {[0, 1, 2].map((i) => <text key={i} x={-8 + i * 13} y={-i * 12} fontWeight="700" fontSize={14 + i * 4} fill="#fff" opacity={0.65 + i * 0.15}>z</text>)}
      </Sprite>
      <Alert show={ring} fit={fit} title="Wake up, your stop is near" body="1 km to go" color="#D98A12" icon="alarm" />
    </>
  );
}

const SCENES = [
  { Scene: memo(FriendScene), sky: '#E6EFDD', name: 'Meet a friend', caption: "You both see each other on the map. Your phone rings when they're close." },
  { Scene: memo(GroupScene), sky: '#E6EFDD', name: 'Group ride', caption: 'Ride as a group. Get an alert if anyone falls behind.' },
  { Scene: memo(BusScene), sky: '#1B3644', name: 'Wake-up alarm', caption: 'Sleep on the bus. An alarm wakes you before your stop.' },
];

/** Where a scene waits: 0 on screen, -1 just left of it, 1 just right. The three go round in a ring. */
const slotOf = (i: number, current: number, count: number) => (count === 1 ? 0 : ((i - current + 1 + count) % count) - 1);

/**
 * The first screen's explanation: a map that acts out what Thodari does, scene after scene.
 * Someone opening an invite link sees only the friend scene, and is told why they are here.
 * `full`: the map fills the whole screen, with the words and `children` on a card at the bottom.
 */
export function Story({ invited = false, full = false, children }: { invited?: boolean; full?: boolean; children?: ReactNode }) {
  const count = invited ? 1 : SCENES.length;
  const still = useRef(window.matchMedia('(prefers-reduced-motion: reduce)').matches).current;
  // A new object on every choice, so choosing the current scene plays it again
  const [from, setFrom] = useState({ scene: 0 });
  const [now, setNow] = useState({ scene: 0, t: still ? STILL : 0 });
  const drag = useRef(0);        // how far the finger has pulled the pictures, in pixels
  const held = useRef(false);    // the story waits while a finger is pulling it

  useEffect(() => {
    if (still) { setNow({ scene: from.scene, t: STILL }); return; }
    let start = performance.now(), before = start;
    let frame = requestAnimationFrame(function draw(time) {
      if (held.current) start += time - before;
      else setNow(storyAt(from.scene, Math.max(0, time - start), count));
      before = time;
      frame = requestAnimationFrame(draw);
    });
    return () => cancelAnimationFrame(frame);
  }, [from, count, still]);

  // Fit the picture to the screen. When full, centre the action between the notification and the card.
  const map = useRef<HTMLDivElement>(null);
  const words = useRef<HTMLDivElement>(null);
  const [fit, setFit] = useState<Fit>({ u: Math.min(window.innerWidth, 520) / 360, drop: 0 });
  useLayoutEffect(() => {
    const measure = () => {
      const u = map.current!.clientWidth / 360;
      const top = parseFloat(getComputedStyle(map.current!).paddingTop);
      const drop = full ? Math.max(0, ((words.current!.offsetTop - top) / u - 300) / 2) : 0;
      setFit((f) => (f.u === u && f.drop === drop ? f : { u, drop }));
    };
    const ro = new ResizeObserver(measure);
    ro.observe(map.current!);
    ro.observe(words.current!);
    return () => ro.disconnect();
  }, [full]);

  // When the scene changes the pictures swap places: start from where they were and glide into place
  const track = useRef<HTMLDivElement>(null);
  const glide = (fromPx: number) => {
    drag.current = 0;
    track.current!.style.transform = '';
    if (!still) track.current!.animate([{ transform: `translate3d(${fromPx}px, 0, 0)` }, { transform: 'translate3d(0, 0, 0)' }], { duration: 340, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' });
  };
  const shown = useRef(now);
  const leaving = useRef(now);
  if (shown.current.scene !== now.scene) leaving.current = shown.current;
  shown.current = now;
  const settled = useRef(now.scene);
  useLayoutEffect(() => {
    if (settled.current === now.scene) return;
    const slot = slotOf(settled.current, now.scene, count);
    settled.current = now.scene;
    glide(drag.current - slot * track.current!.clientWidth);
  }, [now.scene]); // eslint-disable-line react-hooks/exhaustive-deps

  // The pictures follow a finger anywhere on the screen, and turn if it goes far or fast enough
  const turn = useRef((_d: number) => {});
  turn.current = (d) => setFrom({ scene: (now.scene + d + count) % count });
  useEffect(() => {
    if (count === 1) return;
    let x = 0, y = 0, began = 0, sideways: boolean | null = null;
    const down = (e: TouchEvent) => { x = e.touches[0].clientX; y = e.touches[0].clientY; began = e.timeStamp; sideways = null; };
    const move = (e: TouchEvent) => {
      const dx = e.touches[0].clientX - x, dy = e.touches[0].clientY - y;
      if (sideways === null && Math.hypot(dx, dy) > 8) sideways = Math.abs(dx) > Math.abs(dy);
      if (!sideways) return;
      held.current = true;
      drag.current = dx;
      if (!still) track.current!.style.transform = `translate3d(${dx}px, 0, 0)`;
    };
    const up = (e: TouchEvent) => {
      if (!held.current) return;
      held.current = false;
      const dx = drag.current, speed = Math.abs(dx) / (e.timeStamp - began);
      if (e.type === 'touchend' && (Math.abs(dx) > track.current!.clientWidth / 4 || (Math.abs(dx) > 30 && speed > 0.3))) turn.current(dx < 0 ? 1 : -1);
      else glide(dx);
    };
    window.addEventListener('touchstart', down, { passive: true });
    window.addEventListener('touchmove', move, { passive: true });
    window.addEventListener('touchend', up);
    window.addEventListener('touchcancel', up);
    return () => {
      window.removeEventListener('touchstart', down);
      window.removeEventListener('touchmove', move);
      window.removeEventListener('touchend', up);
      window.removeEventListener('touchcancel', up);
    };
  }, [count]); // eslint-disable-line react-hooks/exhaustive-deps

  /** The scene on screen plays, the one sliding away stays as it was, the others wait at their start. */
  const timeOf = (i: number) => {
    if (still) return STILL;
    if (i === now.scene) return now.t;
    return i === leaving.current.scene && now.t < 0.08 ? leaving.current.t : 0;
  };

  return (
    <div className={`story ${full ? 'story--full' : ''}`}>
      <ArtDefs />
      <div className="story-map" ref={map} aria-hidden="true">
        <div className="story-track" ref={track}>
          {SCENES.slice(0, count).map(({ Scene, name, sky }, i) => (
            <div key={name} className="story-scene" style={{ left: `${slotOf(i, now.scene, count) * 100}%`, background: sky }}>
              <div className="story-stage"><Scene t={timeOf(i)} fit={fit} /></div>
            </div>
          ))}
        </div>
      </div>
      <div className="story-words" ref={words}>
        <div className="story-brand"><Brand /></div>
        <h1 className="gt-h1 gt-center">{invited ? 'Your friend invited you' : 'See your friends live on a map'}</h1>
        <p key={now.scene} className="story-caption">{invited ? 'Add your name to see each other live on a map.' : SCENES[now.scene].caption}</p>
        {!invited && (
          <div className="story-dots">
            {SCENES.map((s, i) => (
              <button key={s.name} type="button" className={i === now.scene ? 'on' : ''} aria-label={`Show: ${s.name}`} aria-pressed={i === now.scene}
                onClick={() => setFrom({ scene: i })}><i /></button>
            ))}
          </div>
        )}
        {children}
      </div>
      <style>{`
        .screen:has(.story) { touch-action: pan-y; }
        .story { flex: 1 0 auto; display: flex; flex-direction: column; overflow-x: clip; margin: calc(-16px - var(--safe-top)) -20px 0; }
        .story-map { position: relative; overflow: hidden; background: #E6EFDD; padding-top: var(--safe-top); flex: 1 0 calc(var(--safe-top) + min(min(100vw, 520px) * .933, 44vh)); }
        .story-track { position: absolute; inset: 0; will-change: transform; }
        .story-scene { position: absolute; top: 0; bottom: 0; width: 100%; overflow: hidden; }
        .story-stage { position: absolute; left: 0; top: var(--safe-top); font-family: var(--gt-font); }
        .story-layer { position: absolute; left: 0; top: 0; display: block; overflow: visible; will-change: transform, opacity; }
        .art-ring { animation: art-ring .16s ease-in-out infinite alternate; }
        @keyframes art-ring { from { transform: rotate(-12deg); } to { transform: rotate(12deg); } }
        .story-brand { position: relative; width: fit-content; margin: -23px auto 10px; padding: 8px 18px 8px 12px; border-radius: 99px; background: var(--gt-bg); }
        .story--full { position: relative; height: 100%; margin: 0; touch-action: pan-y; }
        .story--full .story-map { position: absolute; inset: 0; }
        .story--full .story-words { position: relative; margin-top: auto; padding: 0 20px calc(var(--safe-bottom) + 20px); background: var(--gt-bg);
          border-radius: 28px 28px 0 0; box-shadow: 0 -10px 30px rgba(17, 32, 26, .14); }
        .story h1 { padding: 0 20px; text-wrap: balance; }
        .story-caption { min-height: 46px; margin-top: 8px; padding: 0 24px; text-align: center; font-size: 15.5px; line-height: 1.45; color: var(--gt-ink-2); text-wrap: balance;
          animation: gt-fade .3s ease; }
        .story-dots { display: flex; justify-content: center; }
        .story-dots button { padding: 16px 6px; }
        .story-dots i { display: block; width: 8px; height: 8px; border-radius: 99px; background: #C6D1CB; transition: width .3s, background .3s; }
        .story-dots .on i { width: 26px; background: var(--gt-em); }
      `}</style>
    </div>
  );
}
