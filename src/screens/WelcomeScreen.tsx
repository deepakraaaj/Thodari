import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppStore } from '../stores/appStore';
import { Icon, type IconName } from '../components/ui/Icon';
import { ACTIVITIES, ACTIVITY_ORDER, Avatar, Brand, Mascot, pickRiderColor } from '../components/ui/kit';
import type { GroupContext } from '../types';

type Step = 'hello' | 'name' | 'activity' | 'how';
const STEPS: Step[] = ['hello', 'name', 'activity', 'how'];

const HOW: { icon: IconName; title: string; body: string }[] = [
  { icon: 'share-2', title: 'Share one code', body: 'Your group joins with a 6-letter code. No sign-up, no phone number.' },
  { icon: 'bell', title: 'Know when someone falls behind', body: "You'll hear exactly who, where they're standing and how far away, even with your phone locked." },
  { icon: 'mic', title: 'Hold to talk', body: 'Send a quick voice note to everyone without typing at a signal.' },
];

export function WelcomeScreen() {
  const navigate = useNavigate();
  const setUser = useAppStore((s) => s.setUser);
  const setDefaultContext = useAppStore((s) => s.setDefaultContext);

  const [step, setStep] = useState<Step>('hello');
  const [name, setName] = useState('');
  const [activity, setActivity] = useState<GroupContext | null>(null);
  const color = useMemo(pickRiderColor, []);

  const index = STEPS.indexOf(step);
  const next = () => setStep(STEPS[index + 1]);
  const back = () => setStep(STEPS[index - 1]);
  const trimmed = name.trim();

  const finish = () => {
    setUser({ id: crypto.randomUUID(), display_name: trimmed, avatar_color: color, phone_hash: null, device_id: null });
    if (activity) setDefaultContext(activity);
    // An invite link opened before onboarding goes straight to joining that ride
    const invite = new URLSearchParams(window.location.search).get('join');
    navigate(invite ? `/join?code=${encodeURIComponent(invite)}` : '/', { replace: true });
  };

  if (step === 'hello') {
    return (
      <div className="screen">
        <div className="screen-fill" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', textAlign: 'center' }}>
          <div className="welcome-halo gt-pop"><Mascot size={132} className="gt-bob" /></div>
          <div className="gt-rise" style={{ marginTop: 26 }}><Brand /></div>
          <h1 className="gt-h1 gt-rise" style={{ marginTop: 18, fontSize: 31, animationDelay: '0.05s' }}>No one gets<br />left behind.</h1>
          <p className="gt-sub gt-rise" style={{ marginTop: 12, maxWidth: 310, animationDelay: '0.1s' }}>
            Thodari means "follow along" in Tamil. See your whole group on one map, and know the moment someone drifts away.
          </p>
        </div>
        <button className="gt-btn gt-btn--primary" onClick={next}>Get started</button>
        <style>{`
          .welcome-halo { width: 200px; height: 200px; border-radius: 50%; display: flex; align-items: center; justify-content: center;
            background: radial-gradient(circle at 50% 42%, #fff 0%, var(--gt-em-soft) 68%, transparent 70%); }
        `}</style>
      </div>
    );
  }

  return (
    <div className="screen">
      <div className="gt-topbar">
        <button className="gt-icon-btn" onClick={back} aria-label="Back"><Icon name="arrow-left" size={20} /></button>
        <div className="onb-progress"><span style={{ width: `${(index / (STEPS.length - 1)) * 100}%` }} /></div>
        <div className="gt-topbar-spacer" />
      </div>

      {step === 'name' && (
        <form key="name" className="screen-fill gt-rise onb-body" onSubmit={(e) => { e.preventDefault(); if (trimmed.length >= 2) next(); }}>
          <div className="onb-avatar">
            <Avatar name={trimmed || '?'} color={trimmed ? color : '#D5DCD8'} size={92} />
          </div>
          <h1 className="gt-h1 gt-center">What should your group call you?</h1>
          <p className="gt-sub gt-center" style={{ marginTop: 8 }}>This is how you'll show up on their map.</p>
          <input
            className="gt-input"
            style={{ marginTop: 28, textAlign: 'center' }}
            placeholder="Your name"
            value={name}
            onChange={(e) => setName(e.target.value.slice(0, 24))}
            autoFocus
            autoComplete="given-name"
            enterKeyHint="next"
          />
          <div className="screen-fill" />
          <button className="gt-btn gt-btn--primary" type="submit" disabled={trimmed.length < 2}>Continue</button>
        </form>
      )}

      {step === 'activity' && (
        <div key="activity" className="screen-fill gt-rise onb-body">
          <h1 className="gt-h1">How do you usually travel, {trimmed.split(' ')[0]}?</h1>
          <p className="gt-sub" style={{ marginTop: 8 }}>We'll tune alert distances to suit. You can change it per ride.</p>
          <div className="onb-list">
            {ACTIVITY_ORDER.map((ctx, i) => {
              const a = ACTIVITIES[ctx];
              return (
                <button
                  key={ctx}
                  className={`gt-tile gt-rise ${activity === ctx ? 'gt-tile--on' : ''}`}
                  style={{ animationDelay: `${i * 0.035}s` }}
                  onClick={() => setActivity(ctx)}
                >
                  <span className="gt-tile-icon"><Icon name={a.icon} size={26} weight="duotone" /></span>
                  <span style={{ flex: 1 }}>
                    <span className="gt-tile-title" style={{ display: 'block' }}>{a.label}</span>
                    <span className="gt-tile-desc" style={{ display: 'block' }}>{a.hint}</span>
                  </span>
                  {activity === ctx && <Icon name="check-circle" size={24} weight="fill" color="var(--gt-em)" />}
                </button>
              );
            })}
          </div>
          <div className="onb-footer">
            <button className="gt-btn gt-btn--primary" disabled={!activity} onClick={next}>Continue</button>
          </div>
        </div>
      )}

      {step === 'how' && (
        <div key="how" className="screen-fill gt-rise onb-body">
          <h1 className="gt-h1">Here's how it works</h1>
          <div className="onb-how">
            {HOW.map((h, i) => (
              <div key={h.title} className="onb-how-row gt-rise" style={{ animationDelay: `${0.06 + i * 0.08}s` }}>
                <span className="onb-how-icon"><Icon name={h.icon} size={24} weight="duotone" /></span>
                <div>
                  <div style={{ fontWeight: 900, fontSize: 16 }}>{h.title}</div>
                  <div className="gt-sub" style={{ fontSize: 14, marginTop: 2 }}>{h.body}</div>
                </div>
              </div>
            ))}
          </div>
          <div className="onb-note gt-rise" style={{ animationDelay: '0.32s' }}>
            <Icon name="lock" size={20} weight="duotone" color="var(--gt-em-d)" />
            <span>When you start a ride we'll ask for location access. It's only shared with your group, and only while the ride is on.</span>
          </div>
          <div className="screen-fill" />
          <button className="gt-btn gt-btn--primary" onClick={finish}>Let's go</button>
        </div>
      )}

      <style>{`
        .onb-progress { flex: 1; height: 14px; border-radius: 99px; background: var(--gt-line); overflow: hidden; }
        .onb-progress span { display: block; height: 100%; border-radius: 99px; background: var(--gt-em);
          box-shadow: inset 0 -4px 0 rgba(0,0,0,.08), inset 0 3px 0 rgba(255,255,255,.3); transition: width .45s var(--gt-spring); min-width: 14px; }
        .onb-body { display: flex; flex-direction: column; padding-top: 12px; }
        .onb-avatar { display: flex; justify-content: center; margin: 12px 0 22px; }
        .onb-avatar .gt-av { transition: background .3s; box-shadow: 0 8px 22px rgba(17,32,26,.15); }
        .onb-list { display: flex; flex-direction: column; gap: 10px; margin-top: 20px; padding-bottom: 96px; }
        .onb-footer { position: sticky; bottom: 0; margin: 0 -20px; padding: 14px 20px 4px;
          background: linear-gradient(to top, var(--gt-bg) 70%, transparent); }
        .onb-how { display: flex; flex-direction: column; gap: 22px; margin-top: 26px; }
        .onb-how-row { display: flex; gap: 16px; align-items: flex-start; }
        .onb-how-icon { width: 50px; height: 50px; border-radius: 16px; background: var(--gt-em-soft); color: var(--gt-em-d);
          display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
        .onb-note { display: flex; gap: 12px; align-items: flex-start; margin-top: 30px; padding: 14px 16px; border-radius: var(--gt-r);
          background: #fff; box-shadow: inset 0 0 0 2px var(--gt-line); font-weight: 700; font-size: 13.5px; color: var(--gt-ink-2); }
        .onb-note svg { flex-shrink: 0; margin-top: 1px; }
      `}</style>
    </div>
  );
}
