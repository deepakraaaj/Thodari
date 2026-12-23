import { useNavigate } from 'react-router-dom';
import { endRide, keepSharing } from '../../services/meetup';
import { useAppStore } from '../../stores/appStore';
import { Icon } from '../ui/Icon';
import { Mascot, Sheet } from '../ui/kit';

/** Tracked friend and I are together: offer to stop sharing. It stops by itself if nobody answers. */
export function MetSheet() {
  const navigate = useNavigate();
  const friend = useAppStore((s) => s.metFriend);
  const ringing = useAppStore((s) => !!s.friendWatch?.ringing);
  if (!friend || ringing) return null; // the alarm screen comes first
  const stop = async () => {
    await endRide();
    navigate('/post-ride', { replace: true });
  };
  return (
    <Sheet label="You've met" onClose={keepSharing}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', paddingBottom: 18 }}>
        <Mascot size={84} mood="cheer" className="gt-pop" />
        <div className="gt-h2" style={{ marginTop: 8 }}>You've met {friend}!</div>
        <p className="gt-sub" style={{ marginTop: 8 }}>Stop sharing your location? It stops by itself in 5 minutes.</p>
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <button className="gt-btn gt-btn--primary" onClick={stop}><Icon name="check" size={20} /> Stop sharing</button>
        <button className="gt-btn gt-btn--ghost" onClick={keepSharing}>Keep sharing</button>
      </div>
    </Sheet>
  );
}
