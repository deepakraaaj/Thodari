import { useEffect, useRef, useState } from 'react';
import { onVoices, sendVoice } from '../../services/locationBroadcast';
import { MAX_CLIP_SECONDS, enqueue, onPlayingChange, startRecording, stopRecording } from '../../services/pushToTalk';
import { takeHeldVoices } from '../../services/heldVoices';
import { voicesWhileHidden } from '../../services/lockedVoice';
import { triggerHaptic } from '../../services/hapticFeedback';
import { useAppStore } from '../../stores/appStore';
import { isAssistiveClick, isAssistivePress } from '../../utils/assistive';
import type { IncomingVoice } from '../../services/relayClient';
import { Icon } from '../ui/Icon';

type State = 'idle' | 'recording' | 'sending' | 'sent' | 'error';

/** Hold-to-talk button + "who's talking" pill. Clips arrive over the live connection. */
export function PushToTalk() {
  const roomId = useAppStore((s) => s.activeRoom?.id);
  const [state, setState] = useState<State>('idle');
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState('');
  const [talking, setTalking] = useState<IncomingVoice | null>(null);
  const tick = useRef<ReturnType<typeof setInterval> | null>(null);
  const pressed = useRef(false);              // still wanted (mic start is async)
  const held = useRef(false);                 // a finger is on the button
  const starting = useRef(false);             // waiting for the mic, or its permission popup
  const [toggled, setToggled] = useState(false); // started by a screen reader's click, not held

  const stopTick = () => { if (tick.current) clearInterval(tick.current); tick.current = null; };
  useEffect(() => () => { // leaving the map: nothing keeps recording or counting
    pressed.current = false;
    stopTick();
    stopRecording().catch(() => {});
  }, []);

  // Incoming clips
  useEffect(() => {
    if (!roomId) return;
    onPlayingChange(setTalking);
    const unsubscribe = onVoices((clips) => {
      if (document.visibilityState === 'hidden') {
        void voicesWhileHidden(roomId, clips);
        return;
      }
      enqueue(clips);
    });
    const onVisible = () => {
      if (document.visibilityState === 'visible') enqueue(takeHeldVoices(roomId));
    };
    onVisible();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      unsubscribe();
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [roomId]);

  const finish = async () => {
    stopTick();
    const clip = await stopRecording();
    if (!clip || !roomId) { setState('idle'); return; }
    setState('sending');
    try {
      await sendVoice(roomId, clip);
      triggerHaptic('confirmed').catch(() => {});
      setState('sent');
      setTimeout(() => setState((s) => (s === 'sent' ? 'idle' : s)), 1200);
    } catch {
      setError("Couldn't send. Check your signal");
      setState('error');
      setTimeout(() => setState('idle'), 2500);
    }
  };

  const begin = async () => {
    if (state === 'recording' || state === 'sending') return;
    pressed.current = true;
    if (starting.current) return; // pressed again before the mic was ready: the first press carries on
    starting.current = true;
    try {
      await startRecording(finish);
      if (!pressed.current) { await stopRecording(); return; } // let go before the mic was ready
      setSeconds(0);
      setState('recording');
      triggerHaptic('allGood').catch(() => {});
      stopTick();
      tick.current = setInterval(() => setSeconds((s) => s + 1), 1000);
    } catch {
      setError('Allow the microphone to talk to your group');
      setState('error');
      setTimeout(() => setState('idle'), 2500);
    } finally {
      starting.current = false;
    }
  };

  const press = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (isAssistivePress(e)) return; // its click follows
    e.currentTarget.setPointerCapture(e.pointerId);
    held.current = true;
    setToggled(false);
    begin();
  };

  const release = () => {
    if (!held.current) return;
    held.current = false;
    pressed.current = false;
    if (state === 'recording') finish();
  };

  /** A screen reader can't hold: one click starts, the next sends. A finger's own click is ignored. */
  const click = (e: React.MouseEvent) => {
    if (held.current || !isAssistiveClick(e)) return;
    if (state === 'recording') { finish(); return; }
    setToggled(true);
    begin();
  };

  const hint =
    state === 'recording' && toggled ? 'Recording. Tap again to send'
    : state === 'recording' ? `${MAX_CLIP_SECONDS - seconds}s left · release to send`
    : state === 'sending' ? 'Sending…'
    : state === 'sent' ? 'Sent to the group'
    : state === 'error' ? error
    : 'Hold to talk';

  return (
    <div className="ptt">
      {talking && (
        <div className="ptt-talking" aria-live="polite">
          <span className="ptt-bars"><i /><i /><i /><i /></span>
          <strong>{talking.name}</strong>&nbsp;is talking
        </div>
      )}
      {state !== 'idle' && !talking && (
        <span className={`ptt-bubble ${state === 'error' ? 'ptt-bubble--error' : ''}`} aria-live="polite">{hint}</span>
      )}
      <button
        className={`ptt-btn ptt-btn--${state}`}
        onPointerDown={press}
        onPointerUp={release}
        onPointerCancel={release}
        onClick={click}
        onContextMenu={(e) => e.preventDefault()}
        aria-label={state === 'recording' ? 'Stop and send' : 'Talk to your group'}
      >
        {state === 'recording' && <span className="ptt-ring" />}
        {state === 'sent' ? <Icon name="check" size={32} /> : <Icon name="mic" size={32} weight="fill" />}
      </button>
      <span className="ptt-label">Hold to talk</span>

      <style>{`
        .ptt { position: relative; display: flex; flex-direction: column; align-items: center; gap: 6px; user-select: none; -webkit-user-select: none; }
        .ptt-btn {
          position: relative; width: 74px; height: 74px; border-radius: 50%;
          display: flex; align-items: center; justify-content: center;
          background: var(--gt-em); color: #fff; touch-action: none;
          box-shadow: 0 6px 0 var(--gt-em-d), 0 12px 24px rgba(15, 165, 110, 0.3);
          transition: transform .1s ease, box-shadow .1s ease, background .15s ease;
        }
        .ptt-btn--recording { background: var(--gt-warn); transform: translateY(6px) scale(1.06); box-shadow: 0 10px 26px rgba(240, 86, 58, 0.35); }
        .ptt-btn--sending { opacity: .7; }
        .ptt-ring { position: absolute; inset: -10px; border-radius: 50%; border: 3px solid var(--gt-warn); animation: ptt-pulse 1.1s ease-out infinite; }
        @keyframes ptt-pulse { from { transform: scale(.9); opacity: .9; } to { transform: scale(1.35); opacity: 0; } }
        .ptt-label { font-weight: 700; font-size: 11px; letter-spacing: .08em; text-transform: uppercase; color: var(--gt-mute); }
        .ptt-bubble, .ptt-talking {
          position: absolute; bottom: calc(100% + 12px); left: 50%; transform: translateX(-50%); white-space: nowrap;
          font-weight: 600; font-size: 13.5px; color: var(--gt-ink); background: #fff; padding: 9px 14px; border-radius: 99px;
          box-shadow: 0 6px 18px rgba(17, 32, 26, .16); animation: gt-pop .25s var(--gt-spring);
        }
        .ptt-bubble--error { color: var(--gt-warn-d); }
        .ptt-talking { display: inline-flex; align-items: center; gap: 8px; }
        .ptt-bars { display: inline-flex; gap: 2px; align-items: flex-end; height: 14px; }
        .ptt-bars i { width: 3px; border-radius: 2px; background: var(--gt-em); animation: ptt-bar .8s ease-in-out infinite; }
        .ptt-bars i:nth-child(2) { animation-delay: .15s; } .ptt-bars i:nth-child(3) { animation-delay: .3s; } .ptt-bars i:nth-child(4) { animation-delay: .45s; }
        @keyframes ptt-bar { 0%, 100% { height: 4px; } 50% { height: 14px; } }
      `}</style>
    </div>
  );
}
