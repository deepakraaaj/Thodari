import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppStore } from '../stores/appStore';
import { startRide } from '../services/startRide';
import { shareInvite } from '../utils/invite';
import { MEETUP_CONTEXT, meetupName } from '../utils/meetup';
import { Icon } from '../components/ui/Icon';
import { RideCode } from '../components/ui/RideCode';
import { Mascot, TopBar } from '../components/ui/kit';

/** Two people finding each other: send one link, and the map opens when the friend joins. */
export function TrackFriendScreen() {
  const navigate = useNavigate();
  const user = useAppStore((s) => s.user);
  const code = useAppStore((s) => s.activeRoom?.code ?? '');
  const friendIn = useAppStore((s) => !!s.groupState?.members.some((m) => m.userId !== s.user?.id));
  const [failed, setFailed] = useState(false);
  const [sent, setSent] = useState(false);
  const starting = useRef(false);

  const create = () => {
    if (starting.current || !user) return;
    starting.current = true;
    setFailed(false);
    startRide(meetupName(user.display_name), MEETUP_CONTEXT)
      .catch(() => setFailed(true))
      .finally(() => { starting.current = false; });
  };
  useEffect(() => { if (!code) create(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (code && friendIn) navigate('/active-ride', { replace: true });
  }, [code, friendIn, navigate]);

  // The link is out: keep it working. Nobody has it yet: drop it, so home doesn't reopen it.
  const back = () => {
    if (sent) { navigate('/active-ride', { replace: true }); return; }
    useAppStore.setState((s) => ({ activeRoom: null, groupState: null, roomList: s.roomList.filter((r) => r.code !== code) }));
    navigate('/', { replace: true });
  };

  return (
    <div className="screen">
      <TopBar title="Track a friend" onBack={back} />
      <div className="screen-fill" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center' }}>
        <Mascot size={88} mood={failed ? 'worried' : 'cheer'} className="gt-pop" />
        <h1 className="gt-h1" style={{ marginTop: 12 }}>No more “where are you?” calls</h1>
        <p className="gt-sub" style={{ marginTop: 6 }}>Send this to your friend. Watch them come, talk with one tap, and get an alarm when they're close.</p>
        {code && <RideCode code={code} onCopied={() => setSent(true)} />}
        {!code && !failed && <span className="gt-spinner" style={{ marginTop: 48, color: 'var(--gt-em)' }} />}
        {failed && <p className="gt-error" style={{ marginTop: 28 }}>Couldn't make your link. Check your internet.</p>}
        {code && <div className="tf-wait" role="status"><span className="tf-dot" /> Waiting for your friend to join</div>}
      </div>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        {failed ? (
          <button className="gt-btn gt-btn--primary" onClick={create}>Try again</button>
        ) : (
          <button className="gt-btn gt-btn--primary" disabled={!code}
            onClick={() => { setSent(true); shareInvite(code, 'No more "where are you?" calls! See how far I am and talk to me with one tap on Thodari. Tap to join'); }}>
            <Icon name="share-2" size={20} /> Send link to friend
          </button>
        )}
        <button className="gt-btn gt-btn--secondary" disabled={!code} onClick={() => navigate('/active-ride', { replace: true })}>
          <Icon name="map" size={20} /> Open map
        </button>
      </div>
      <style>{`
        .tf-wait { display: inline-flex; align-items: center; gap: 12px; margin-top: 26px; padding: 12px 18px; border-radius: 99px; background: var(--gt-em-soft);
          color: var(--gt-em-d); font-weight: 900; font-size: 14.5px; }
        .tf-dot { width: 10px; height: 10px; border-radius: 50%; background: var(--gt-em); animation: tf-pulse 1.2s ease-in-out infinite; }
        @keyframes tf-pulse { 50% { transform: scale(.5); opacity: .5; } }
      `}</style>
    </div>
  );
}
