import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Capacitor } from '@capacitor/core';
import { markSeen } from '../services/appUpdate';
import { useAppStore } from '../stores/appStore';
import { Icon } from '../components/ui/Icon';
import { Story } from '../components/pictures/Story';
import { pickRiderColor } from '../components/ui/kit';
import { getRoom } from '../services/relayClient';
import { parseInvite, readCopied } from '../utils/invite';
import { isMeetup } from '../utils/meetup';

const LOOKED = 'thodari-looked-for-invite';

/** First launch, on one screen: what Thodari does (shown, not told), then a name. */
export function WelcomeScreen() {
  useEffect(markSeen, []); // new here: nothing is "new" to them
  const navigate = useNavigate();
  const setUser = useAppStore((s) => s.setUser);
  const [name, setName] = useState('');
  const trimmed = name.trim();
  // An invite link opened before a name is saved goes straight to joining that ride
  const linked = new URLSearchParams(window.location.search).get('join');
  const [pasted, setPasted] = useState<string | null>(null);
  const [from, setFrom] = useState('');
  const [nothing, setNothing] = useState(false);
  const [gone, setGone] = useState<string | null>(null); // looked up: no such ride any more
  const code = pasted ?? linked;
  const invite = code === gone ? null : code;

  // Installed from an invite page, which copied the link: pick it up once, on the first launch.
  // Android hands over the copied text only when the app has the screen, so try for a moment.
  useEffect(() => {
    if (linked || localStorage.getItem(LOOKED) || Capacitor.getPlatform() !== 'android') return;
    let tries = 0;
    const timer = setInterval(async () => {
      const text = await readCopied();
      if (text === null && ++tries < 20) return;
      clearInterval(timer);
      localStorage.setItem(LOOKED, '1');
      const code = text?.match(/\/j\//) ? parseInvite(text) : null; // our link only, not any six letters
      if (code) setPasted(code);
    }, 300);
    return () => clearInterval(timer);
  }, [linked]);

  useEffect(() => {
    if (!invite) return;
    let cancelled = false;
    getRoom(invite).then((r) => {
      if (cancelled) return;
      if (!r) setGone(invite);
      else setFrom(isMeetup(r.name) ? `${r.name.replace('Meet up with ', '')} invited you` : `You're invited to ${r.name}`);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [invite]);

  const paste = async () => {
    const code = parseInvite(await readCopied() ?? '');
    setNothing(!code);
    if (code) setPasted(code);
  };

  const start = () => {
    if (trimmed.length < 2) return;
    setUser({ id: crypto.randomUUID(), display_name: trimmed, avatar_color: pickRiderColor(), phone_hash: null, device_id: null });
    navigate(invite ? `/join?code=${encodeURIComponent(invite)}` : '/', { replace: true });
  };

  return (
    <div className="screen">
      <Story invited={!!invite} />
      {invite && <div className="wl-invited" role="status"><Icon name="check-circle" size={20} weight="fill" /> {from || 'You have an invite'}</div>}
      {code && code === gone && <div className="wl-invited wl-invited--gone" role="status">That ride has ended. Ask for a new link</div>}
      <form className="wl-form" onSubmit={(e) => { e.preventDefault(); start(); }}>
        <input
          className="gt-input"
          placeholder="Your name"
          aria-label="Your name"
          value={name}
          onChange={(e) => setName(e.target.value.slice(0, 24))}
          autoComplete="given-name"
          enterKeyHint="go"
        />
        <button className="gt-btn gt-btn--primary" type="submit" disabled={trimmed.length < 2}>{invite ? 'Continue' : 'Start'}</button>
      </form>
      {!invite && (
        <button className="wl-paste" onClick={paste}>
          <Icon name="copy" size={16} /> {nothing ? 'No invite copied. Copy the message, then tap here' : 'Got an invite? Paste it'}
        </button>
      )}
      <p className="wl-private"><Icon name="lock" size={16} weight="fill" /> <span>Only people in your ride see you, and only while it's on.</span></p>
      <style>{`
        .wl-form { flex-shrink: 0; display: flex; flex-direction: column; gap: 12px; margin-top: 8px; }
        .wl-form .gt-input { text-align: center; }
        .wl-invited { flex-shrink: 0; align-self: center; display: flex; align-items: center; gap: 8px; margin: 4px 0 6px; padding: 10px 16px; border-radius: 99px;
          background: var(--gt-em-soft); color: var(--gt-em-d); font-weight: 700; font-size: 15px; }
        .wl-invited--gone { background: var(--gt-warn-soft); color: var(--gt-warn-d); }
        .wl-paste { flex-shrink: 0; align-self: center; display: flex; align-items: center; gap: 6px; min-height: 44px; margin-top: 8px; font-weight: 700; font-size: 14px; color: var(--gt-em-d); }
        .wl-private { flex-shrink: 0; display: flex; justify-content: center; align-items: center; gap: 8px; margin-top: 14px; font-size: 12.5px; color: var(--gt-mute); }
        .wl-private svg { flex-shrink: 0; }
        .wl-private span { text-wrap: balance; }
      `}</style>
    </div>
  );
}
