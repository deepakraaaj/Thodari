import { useNavigate } from 'react-router-dom';
import { Icon } from '../components/ui/Icon';
import { Story } from '../components/pictures/Story';

/** The first screen's moving pictures again, for anyone who wants another look. */
export function HowItWorksScreen() {
  const navigate = useNavigate();
  return (
    <div className="screen">
      <Story invited={false} />
      <button className="gt-icon-btn gt-icon-btn--float hw-back" onClick={() => navigate('/', { replace: true })} aria-label="Back"><Icon name="arrow-left" size={20} /></button>
      <div className="screen-fill" />
      <button className="gt-btn gt-btn--primary" style={{ flexShrink: 0 }} onClick={() => navigate('/', { replace: true })}>Got it</button>
      <style>{`
        /* Below the story's notification, which drops in at the top */
        .hw-back { position: absolute; z-index: 5; left: 14px; top: calc(var(--safe-top) + min(min(100vw, 520px) * .933, 44vh) - 60px); }
      `}</style>
    </div>
  );
}
