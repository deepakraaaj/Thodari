import { useNavigate } from 'react-router-dom';
import { Story } from '../components/pictures/Story';

/** The first screen's moving pictures again, full screen, for anyone who wants another look. */
export function HowItWorksScreen() {
  const navigate = useNavigate();
  return (
    <div style={{ height: '100%', maxWidth: 520, margin: '0 auto' }}>
      <Story full>
        <button className="gt-btn gt-btn--primary" onClick={() => navigate('/', { replace: true })}>Got it</button>
      </Story>
    </div>
  );
}
