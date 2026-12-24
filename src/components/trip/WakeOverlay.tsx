import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { useNavigate } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { RidePermissions } from '../../services/ridePermissions';
import { useAppStore } from '../../stores/appStore';
import { stopAlarm } from '../../services/arrival';
import { Icon } from '../ui/Icon';
import { initials, Mascot } from '../ui/kit';

const KNOB = 62;
const PAD = 6;

/** Drag the handle all the way across to stop: easy half-asleep, won't trigger in a pocket. */
function SlideToStop({ onDone, onProgress, label }: { onDone: () => void; onProgress: (p: number) => void; label: string }) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [x, setX] = useState(0);
  const [dragging, setDragging] = useState(false);
  const grab = useRef(0);
  const max = () => (trackRef.current?.clientWidth ?? 300) - KNOB - PAD * 2;

  const down = (e: React.PointerEvent<HTMLDivElement>) => {
    grab.current = e.clientX - x;
    setDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragging) setX(Math.min(max(), Math.max(0, e.clientX - grab.current)));
  };
  const up = () => {
    setDragging(false);
    if (x >= max() * 0.85) { setX(max()); onDone(); }
    else setX(0); // springs back
  };
  const progress = x / Math.max(1, max());
  useEffect(() => { onProgress(progress); }, [progress]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="slide" ref={trackRef}>
      <span className="slide-label" style={{ opacity: 1 - progress * 1.4 }}>{label}</span>
      <div
        className="slide-knob"
        role="slider"
        aria-label="Slide to stop the alarm"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress * 100)}
        tabIndex={0}
        style={{ transform: `translateX(${x}px)`, transition: dragging ? 'none' : 'transform .35s var(--gt-spring)' }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={up}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && onDone()}
      >
        <Icon name="arrow-right" size={28} />
      </div>
      {/* Screen readers can't slide. Not visible, so a pocket can't press it */}
      <button className="slide-stop" onClick={onDone}>Stop alarm</button>
    </div>
  );
}

/** Night with the pin asleep: sliding brings the sun up and wakes it. */
function WakeScene({ place, onStop, onClose }: { place: string; onStop: () => void; onClose: () => void }) {
  const [p, setP] = useState(0);
  const [done, setDone] = useState(false);
  const day = done ? 1 : p;
  const finish = () => { setDone(true); onStop(); setTimeout(onClose, 900); };
  return (
    <div className="wake wake--night" role="alertdialog" aria-modal="true" aria-label="Wake up" style={{ '--p': day } as CSSProperties}>
      <div className="wake-dawn" />
      <div className="wake-stars">{STARS.map(([x, y, r], i) => <i key={i} style={{ left: `${x}%`, top: `${y}%`, width: r, height: r, animationDelay: `${i * 0.4}s` }} />)}</div>
      <div className="wake-sun" />
      <div className="wake-hill wake-hill--back" /><div className="wake-hill" />
      <div className="wake-text" style={{ color: day > 0.45 ? 'var(--gt-ink)' : '#fff' }}>
        <h1 className="wake-title">{done ? 'You\u2019re up!' : 'Wakey wakey!'}</h1>
        <p className="wake-sub">You're almost at<br /><b>{place}</b></p>
      </div>
      <div className="wake-stage">
        <div className={done ? 'wake-jump' : 'wake-breathe'}><Mascot size={150} mood={done ? 'cheer' : day > 0.45 ? 'happy' : 'sleep'} /></div>
        {day <= 0.45 && <div className="wake-zzz" aria-hidden="true"><b>z</b><b>z</b><b>z</b></div>}
      </div>
      <SlideToStop onDone={finish} onProgress={setP} label="Slide to wake up" />
    </div>
  );
}

/** A friend is close: sliding walks me down the road to meet them. */
function FriendScene({ name, text, onStop, onClose }: { name: string; text: string; onStop: () => void; onClose: () => void }) {
  const [p, setP] = useState(0);
  const [done, setDone] = useState(false);
  const color = useAppStore((s) => s.groupState?.members.find((m) => m.displayName === name)?.avatarColor ?? '#4A8DF0');
  const finish = () => { setDone(true); onStop(); setTimeout(onClose, 900); };
  return (
    <div className="wake wake--day" role="alertdialog" aria-modal="true" aria-label="Your friend is close" style={{ '--p': done ? 1 : p } as CSSProperties}>
      <div className="wake-cloud" style={{ top: '46%' }} /><div className="wake-cloud wake-cloud--2" style={{ top: '36%' }} />
      <div className="wake-hill wake-hill--back" /><div className="wake-hill" /><div className="wake-road" />
      <div className="wake-text">
        <h1 className="wake-title wake-title--friend">{done ? 'On your way!' : text}</h1>
        {!done && <p className="wake-sub"><b>Kelambu!</b> Time to leave</p>}
      </div>
      <div className="wake-stage">
        <div className="wake-me"><div className={done ? 'wake-jump' : 'wake-breathe'}><Mascot size={112} mood={done ? 'cheer' : 'happy'} /></div></div>
        <div className="wake-them"><div className="wake-hop">
          <svg width="96" height="96" viewBox="0 0 100 100" aria-hidden="true">
            <path d="M50 6C30 6 17 21 17 39c0 25 33 50 33 50s33-25 33-50C83 21 70 6 50 6z" fill={color} />
            <circle cx="50" cy="39" r="22" fill="#fff" />
            <text x="50" y="46" textAnchor="middle" fontSize="19" fontWeight="800" fill={color}>{initials(name)}</text>
          </svg>
        </div></div>
      </div>
      <SlideToStop onDone={finish} onProgress={setP} label="Slide, leaving now" />
    </div>
  );
}

const STARS = [[12, 8, 4], [28, 17, 3], [46, 6, 3], [66, 12, 5], [86, 7, 3], [91, 24, 4], [7, 31, 3], [78, 36, 3], [20, 42, 4], [57, 40, 3]];

/** Full screen whenever the wake-up or friend alarm rings, wherever the app is (also over the lock screen). */
export function WakeOverlay() {
  const navigate = useNavigate();
  const destination = useAppStore((s) => s.destination);
  const setDestination = useAppStore((s) => s.setDestination);
  const friendWatch = useAppStore((s) => s.friendWatch);
  const setFriendWatch = useAppStore((s) => s.setFriendWatch);
  const [nativeRinging, setNativeRinging] = useState(false);
  const rang = !!destination?.rang;
  const friend = rang ? null : friendWatch?.ringing ?? null; // my own stop wins if both ring
  const show = rang || nativeRinging || !!friend;
  const shownAt = useRef(0);
  if (show && !shownAt.current) shownAt.current = Date.now();
  if (!show) shownAt.current = 0;

  const awake = () => {
    stopAlarm();
    setNativeRinging(false);
    const st = useAppStore.getState();
    // Only clear what rang: a wake-up stop still ahead must survive stopping a friend alarm
    if (st.destination?.rang) setDestination(null);
    if (st.friendWatch?.ringing) setFriendWatch({ ...st.friendWatch, ringing: null });
    navigate(useAppStore.getState().activeRoom ? '/active-ride' : '/', { replace: true });
  };

  // While a stop is set, ask Android whether the alarm is ringing: show this screen if it is
  // (even if the page missed the moment), and close it if it was stopped from the notification.
  const watching = !!destination || !!friendWatch;
  useEffect(() => {
    if (!watching || !Capacitor.isNativePlatform()) return;
    const check = () =>
      RidePermissions.isAlarmRinging().then(({ ringing }) => {
        if (ringing) setNativeRinging(true);
        else if (shownAt.current && Date.now() - shownAt.current > 2500) awake(); // stopped elsewhere
      }).catch(() => {});
    const onShow = () => document.visibilityState === 'visible' && check();
    const timer = setInterval(check, 2000);
    document.addEventListener('visibilitychange', onShow);
    check();
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', onShow); };
  }, [watching]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!show) return null;

  return (
    <>
      {friend
        ? <FriendScene name={friend.name} text={friend.text} onStop={stopAlarm} onClose={awake} />
        : <WakeScene place={destination?.name ?? 'your stop'} onStop={stopAlarm} onClose={awake} />}
      <style>{`
        .wake { position: fixed; inset: 0; z-index: 1000; overflow: hidden; display: flex; flex-direction: column; align-items: center; text-align: center;
          padding: calc(var(--safe-top) + 56px) 28px calc(var(--safe-bottom) + 28px); }
        .wake > * { position: relative; }
        .wake--night { background: linear-gradient(180deg, #14263F 0%, #2B5870 100%); --hill: #1E5A4A; --hill-b: #1B4A4D; }
        .wake--day { background: linear-gradient(180deg, #BFE6EE 0%, #F3FAEE 70%); color: var(--gt-ink); --hill: #6CC79B; --hill-b: #A5DDBF; }
        .wake .wake-dawn, .wake .wake-stars, .wake .wake-sun, .wake .wake-hill, .wake .wake-cloud, .wake .wake-road { position: absolute; }
        .wake-dawn { inset: 0; background: linear-gradient(180deg, #9ADCEB 0%, #FFF3CF 75%); opacity: var(--p); }
        .wake-stars { inset: 0; opacity: calc(1 - var(--p) * 1.6); }
        .wake-stars i { position: absolute; border-radius: 50%; background: #fff; animation: wake-twinkle 3.6s ease-in-out infinite; }
        .wake-sun { left: 50%; bottom: 30%; width: 230px; height: 230px; margin-left: -115px; border-radius: 50%; background: #FFD86B;
          box-shadow: 0 0 0 26px rgba(255, 216, 107, .28), 0 0 0 58px rgba(255, 216, 107, .14); transform: translateY(calc((1 - var(--p)) * 340px)); }
        .wake-hill { left: -30%; width: 160%; height: 34%; bottom: 0; border-radius: 50% 50% 0 0 / 34% 34% 0 0; background: var(--hill); }
        .wake-hill--back { left: -70%; height: 41%; background: var(--hill-b); }
        .wake-road { left: 0; right: 0; bottom: 21%; height: 34px; background: #F7F3E6; }
        .wake-road::after { content: ''; position: absolute; left: 0; right: 0; top: 15px; height: 4px; background: repeating-linear-gradient(90deg, #C9CDBE 0 16px, transparent 16px 32px); }
        .wake-cloud { left: 12%; width: 92px; height: 28px; border-radius: 99px; background: #fff; opacity: .8; animation: wake-drift 14s ease-in-out infinite alternate; }
        .wake-cloud::after { content: ''; position: absolute; left: 22px; bottom: 8px; width: 42px; height: 42px; border-radius: 50%; background: #fff; }
        .wake-cloud--2 { left: 62%; animation-duration: 19s; animation-direction: alternate-reverse; }
        .wake-title { font-size: 42px; font-weight: 800; letter-spacing: -0.02em; }
        .wake-title--friend { font-size: 31px; line-height: 1.2; overflow-wrap: anywhere; }
        .wake-sub { font-size: 19px; font-weight: 500; line-height: 1.4; margin-top: 10px; }
        .wake-sub b { font-weight: 800; }
        .wake .wake-stage { position: absolute; left: 0; right: 0; bottom: 31%; height: 150px; display: flex; justify-content: center; }
        .wake--day .wake-stage { bottom: 22.5%; height: 112px; }
        .wake-me, .wake-them { position: absolute; bottom: 0; }
        .wake-me { left: calc(6% + var(--p) * 16%); }
        .wake-them { right: calc(6% + var(--p) * 18%); }
        .wake-breathe { transform-origin: 50% 94%; animation: wake-breathe 3.4s ease-in-out infinite; }
        .wake-hop { animation: wake-hop 1.1s ease-in-out infinite; }
        .wake-jump { animation: wake-jump .45s ease-out 2; }
        .wake-zzz { position: absolute; left: calc(50% + 52px); top: 4px; color: #DCEBF2; }
        .wake-zzz b { position: absolute; font-size: 24px; opacity: 0; animation: wake-zzz 3.6s ease-out infinite; }
        .wake-zzz b:nth-child(2) { animation-delay: 1.2s; } .wake-zzz b:nth-child(3) { animation-delay: 2.4s; }
        .slide { position: relative; margin-top: auto; width: 100%; max-width: 420px; height: ${KNOB + PAD * 2}px; border-radius: 99px;
          background: rgba(12, 42, 34, .5); box-shadow: inset 0 0 0 2px rgba(255,255,255,.35); display: flex; align-items: center; }
        .slide-label { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; padding-left: ${KNOB}px;
          font-size: 19px; font-weight: 700; letter-spacing: .02em; pointer-events: none;
          background: linear-gradient(90deg, rgba(255,255,255,.55) 0%, #fff 50%, rgba(255,255,255,.55) 100%) 0 0 / 200% 100%;
          -webkit-background-clip: text; background-clip: text; color: transparent; animation: wake-shine 2.2s linear infinite; }
        .slide-stop { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
        .slide-knob { position: absolute; left: ${PAD}px; width: ${KNOB}px; height: ${KNOB}px; border-radius: 50%; background: #fff; color: var(--gt-em-d);
          display: flex; align-items: center; justify-content: center; box-shadow: 0 6px 16px rgba(17, 32, 26, .35); touch-action: none; cursor: grab; }
        @keyframes wake-shine { to { background-position: -200% 0; } }
        @keyframes wake-twinkle { 50% { opacity: .35; } }
        @keyframes wake-drift { to { transform: translateX(40px); } }
        @keyframes wake-breathe { 50% { transform: scale(1.03, .96); } }
        @keyframes wake-hop { 0%, 100% { transform: translateY(0); } 50% { transform: translateY(-16px); } }
        @keyframes wake-jump { 50% { transform: translateY(-34px); } }
        @keyframes wake-zzz { 0% { opacity: 0; transform: translate(0, 0) scale(.6); } 30% { opacity: .9; } 100% { opacity: 0; transform: translate(30px, -64px) scale(1.25); } }
        @media (prefers-reduced-motion: reduce) { .wake *, .slide-label { animation: none !important; } }
      `}</style>
    </>
  );
}
