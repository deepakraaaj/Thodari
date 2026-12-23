import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppStore } from '../stores/appStore';
import { Icon } from '../components/ui/Icon';
import { Story } from '../components/pictures/Story';
import { pickRiderColor } from '../components/ui/kit';

/** First launch, on one screen: what Thodari does (shown, not told), then a name. */
export function WelcomeScreen() {
  const navigate = useNavigate();
  const setUser = useAppStore((s) => s.setUser);
  const [name, setName] = useState('');
  const trimmed = name.trim();
  // An invite link opened before a name is saved goes straight to joining that ride
  const invite = new URLSearchParams(window.location.search).get('join');

  const start = () => {
    if (trimmed.length < 2) return;
    setUser({ id: crypto.randomUUID(), display_name: trimmed, avatar_color: pickRiderColor(), phone_hash: null, device_id: null });
    navigate(invite ? `/join?code=${encodeURIComponent(invite)}` : '/', { replace: true });
  };

  return (
    <div className="screen">
      <Story invited={!!invite} />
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
      <p className="wl-private"><Icon name="lock" size={16} weight="fill" /> <span>Only people in your ride see you, and only while it's on.</span></p>
      <style>{`
        .wl-form { flex-shrink: 0; display: flex; flex-direction: column; gap: 12px; margin-top: 8px; }
        .wl-form .gt-input { text-align: center; }
        .wl-private { flex-shrink: 0; display: flex; justify-content: center; align-items: center; gap: 8px; margin-top: 22px; font-size: 12.5px; color: var(--gt-mute); }
        .wl-private svg { flex-shrink: 0; }
        .wl-private span { text-wrap: balance; }
      `}</style>
    </div>
  );
}
