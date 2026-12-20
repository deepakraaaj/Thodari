import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { RidePermissions } from '../../services/ridePermissions';
import { useAppStore } from '../../stores/appStore';
import { stopAlarm } from '../../services/arrival';
import { bpLabel } from '../../services/friendWatch';
import { Icon } from '../ui/Icon';

const KNOB = 62;
const PAD = 6;

/** Drag the handle all the way across to stop: easy half-asleep, won't trigger in a pocket. */
function SlideToStop({ onDone, label = 'Slide to stop' }: { onDone: () => void; label?: string }) {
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
    </div>
  );
}

/** Full screen whenever the wake-up or friend alarm rings, wherever the app is (also over the lock screen). */
export function WakeOverlay() {
  const navigate = useNavigate();
  const destination = useAppStore((s) => s.destination);
  const setDestination = useAppStore((s) => s.setDestination);
  const friendWatch = useAppStore((s) => s.friendWatch);
  const setFriendWatch = useAppStore((s) => s.setFriendWatch);
  const meetPoint = useAppStore((s) => s.meetPoint);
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
    <div className="wake" role="alertdialog" aria-label="Wake up">
      <div className="wake-rings"><span /><span /><div className="wake-icon"><Icon name="alarm" size={64} weight="fill" /></div></div>
      {friend ? (
        <>
          <h1 className="wake-title">Time to go</h1>
          <p className="wake-sub">{friend.name} is {bpLabel(friend.breakpointM)} from<br /><b>{meetPoint?.name ?? 'you'}</b></p>
          <SlideToStop onDone={awake} label="Slide, leaving now" />
        </>
      ) : (
        <>
          <h1 className="wake-title">Wake up</h1>
          <p className="wake-sub">You're almost at<br /><b>{destination?.name ?? 'your stop'}</b></p>
          <SlideToStop onDone={awake} />
        </>
      )}
      <style>{`
        .wake { position: fixed; inset: 0; z-index: 100; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center;
          padding: calc(var(--safe-top) + 24px) 28px calc(var(--safe-bottom) + 28px); background: linear-gradient(180deg, #FFB547 0%, #F0563A 100%); color: #fff; }
        .wake-rings { position: relative; width: 190px; height: 190px; display: flex; align-items: center; justify-content: center; }
        .wake-rings span { position: absolute; inset: 0; border-radius: 50%; border: 3px solid rgba(255,255,255,.6); animation: wake-ring 1.6s ease-out infinite; }
        .wake-rings span:nth-child(2) { animation-delay: .8s; }
        .wake-icon { width: 120px; height: 120px; border-radius: 50%; background: #fff; color: var(--gt-warn); display: flex; align-items: center; justify-content: center;
          box-shadow: 0 12px 30px rgba(120, 30, 10, .3); animation: wake-shake .5s ease-in-out infinite; }
        .wake-title { font-size: 46px; font-weight: 900; letter-spacing: -0.02em; margin-top: 26px; }
        .wake-sub { font-size: 19px; font-weight: 700; line-height: 1.4; margin-top: 8px; opacity: .95; }
        .wake-sub b { font-weight: 900; }
        .slide { position: relative; margin-top: auto; width: 100%; max-width: 420px; height: ${KNOB + PAD * 2}px; border-radius: 99px;
          background: rgba(255,255,255,.22); box-shadow: inset 0 0 0 2px rgba(255,255,255,.45); display: flex; align-items: center; }
        .slide-label { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; padding-left: ${KNOB}px;
          font-size: 19px; font-weight: 900; letter-spacing: .02em; pointer-events: none;
          background: linear-gradient(90deg, rgba(255,255,255,.55) 0%, #fff 50%, rgba(255,255,255,.55) 100%) 0 0 / 200% 100%;
          -webkit-background-clip: text; background-clip: text; color: transparent; animation: wake-shine 2.2s linear infinite; }
        .slide-knob { position: absolute; left: ${PAD}px; width: ${KNOB}px; height: ${KNOB}px; border-radius: 50%; background: #fff; color: var(--gt-warn-d);
          display: flex; align-items: center; justify-content: center; box-shadow: 0 6px 16px rgba(120, 30, 10, .35); touch-action: none; cursor: grab; }
        @keyframes wake-shine { to { background-position: -200% 0; } }
        @keyframes wake-ring { from { transform: scale(.65); opacity: 1; } to { transform: scale(1.25); opacity: 0; } }
        @keyframes wake-shake { 0%, 100% { transform: rotate(0); } 25% { transform: rotate(-9deg); } 75% { transform: rotate(9deg); } }
        @media (prefers-reduced-motion: reduce) { .wake-rings span, .wake-icon, .slide-label { animation: none; } }
      `}</style>
    </div>
  );
}
