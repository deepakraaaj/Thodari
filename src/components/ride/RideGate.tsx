import { useEffect, useState, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAppStore } from '../../stores/appStore';
import { turnOnLocation } from '../../services/geoSync';
import { locationIsOff } from '../../services/locationGate';
import { endRide } from '../../services/meetup';
import { sendNote } from '../../services/locationBroadcast';
import { useLockedTalk } from '../../services/lockedTalk';
import { firstName } from '../../utils/rideStatus';
import { shareInvite } from '../../utils/invite';
import { isMeetup } from '../../utils/meetup';
import { Icon, type IconName } from '../ui/Icon';
import { ConfirmSheet, Mascot } from '../ui/kit';

const REMIND_AGAIN_MS = 60_000;
const remindedAt = new Map<string, number>(); // kept while the button is off screen

/**
 * "Where are you?": makes a friend's phone ask them to turn on location or open Thodari; at most
 * once a minute. If no alert can reach that phone, offers to send them a message instead.
 */
export function RemindButton({ id, name, className }: { id: string; name: string; className: string }) {
  const code = useAppStore((s) => s.activeRoom?.code ?? '');
  const [state, setState] = useState<'idle' | 'sending' | 'sent' | 'unheard' | 'failed'>(Date.now() - (remindedAt.get(id) ?? 0) < REMIND_AGAIN_MS ? 'sent' : 'idle');
  useEffect(() => {
    if (state !== 'sent' && state !== 'failed') return;
    const wait = state === 'sent' ? (remindedAt.get(id) ?? 0) + REMIND_AGAIN_MS - Date.now() : 3000;
    const t = setTimeout(() => setState('idle'), wait);
    return () => clearTimeout(t);
  }, [state, id]);
  const ask = async () => {
    if (state === 'unheard') {
      await shareInvite(code, `${name}, please open Thodari and turn on your location so we can see each other. Tap here`);
      setState('idle');
      return;
    }
    setState('sending');
    const result = await sendNote({ cid: crypto.randomUUID(), kind: 'nudge', to: id });
    if (result === 'sent') remindedAt.set(id, Date.now());
    setState(result);
  };
  return (
    <button className={className} onClick={ask} disabled={state === 'sending' || state === 'sent' || state === 'failed'}>
      <Icon name={state === 'sent' ? 'check' : state === 'unheard' ? 'share-2' : 'bell'} size={18} weight="fill" />
      {state === 'sent' ? `Asked ${name}` : state === 'unheard' ? `Can't reach ${name}'s app. Message them`
        : state === 'failed' ? 'No internet. Try again' : `Ask ${name} to share location`}
    </button>
  );
}

/**
 * Stands between a rider and the map until locations are on. Mine: in any ride, also when it's
 * switched off later. My friend's: when meeting someone, until we've first seen where they are.
 */
export function RideGate() {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const room = useAppStore((s) => s.activeRoom);
  const me = useAppStore((s) => s.user?.id);
  const off = useAppStore((s) => locationIsOff(s.locationState));
  const denied = useAppStore((s) => s.locationState === 'denied');
  const people = useAppStore((s) => s.people);
  const friendOnMap = useAppStore((s) => !!s.groupState?.members.some((m) => m.userId !== s.user?.id));

  const lockedTalk = useLockedTalk((s) => s.on); // only the talk button may show

  if (!room || lockedTalk || ['/create', '/post-ride'].includes(pathname)) return null;
  const meetup = isMeetup(room.name);

  const leave = async () => {
    await endRide();
    useAppStore.getState().resetRideState();
    navigate('/', { replace: true });
  };
  const invite = () => shareInvite(room.code);
  const others = friendOnMap || people.some((p) => p.id !== me && p.st !== 'left');

  if (off) {
    return (
      <Screen icon="map-pin" title={denied ? 'Allow location to join' : 'Turn on location'} worried
        text="Everyone in a ride sees each other. Your friends can't see you until your location is on.">
        <button className="gt-btn gt-btn--primary" onClick={() => turnOnLocation(true)}><Icon name="map-pin" size={20} /> {denied ? 'Allow location' : 'Turn on location'}</button>
        <LeaveButton ask={others} onLeave={leave} />
      </Screen>
    );
  }
  if (!meetup || friendOnMap || pathname !== '/active-ride') return null;

  const friends = people.filter((p) => p.id !== me);
  const friend = friends.find((p) => p.st !== 'left') ?? friends[0];
  const name = friend ? firstName(friend.name) : '';
  if (friend?.st === 'left') {
    return (
      <Screen icon="log-out" title={`${name} left the ride`} text="They can't see you any more, and you can't see them.">
        <button className="gt-btn gt-btn--primary" onClick={leave}>Stop sharing</button>
        <button className="gt-btn gt-btn--ghost" onClick={invite}><Icon name="share-2" size={18} /> Send link again</button>
      </Screen>
    );
  }
  if (friend) {
    const nogps = friend.st === 'nogps';
    return (
      <Screen icon="map-pin" waiting
        title={nogps ? `Waiting for ${name} to turn on location` : friend.st === 'paused' ? `${name} paused sharing` : `Finding ${name}'s location`}
        text={nogps ? 'The map opens as soon as both of you are sharing.' : `${name} has joined. The map opens in a moment.`}>
        {friend.st !== 'paused' && <RemindButton id={friend.id} name={name} className="gt-btn gt-btn--primary" />}
        <LeaveButton ask={others} onLeave={leave} />
      </Screen>
    );
  }
  // The relay lists me too, so until I'm there I don't know who has joined
  if (!people.some((p) => p.id === me)) {
    return (
      <Screen icon="broadcast" waiting title="Connecting to your ride" text="If this takes long, check your internet.">
        <LeaveButton ask={others} onLeave={leave} />
      </Screen>
    );
  }
  return (
    <Screen icon="share-2" waiting title="Waiting for your friend to join" text="The map opens when they join and both of you are sharing your location.">
      <button className="gt-btn gt-btn--primary" onClick={invite}><Icon name="share-2" size={20} /> Send link again</button>
      <button className="gt-btn gt-btn--ghost" onClick={leave}>Cancel</button>
    </Screen>
  );
}

/** Asks first when there are friends to lose; one tap otherwise. */
function LeaveButton({ ask, onLeave }: { ask: boolean; onLeave: () => void }) {
  const [asking, setAsking] = useState(false);
  return (
    <>
      <button className="gt-btn gt-btn--ghost" onClick={() => (ask ? setAsking(true) : onLeave())}>Leave ride</button>
      {asking && (
        <ConfirmSheet title="Leave the ride?" text="Your friends stop seeing you, and you stop seeing them. They're told you left."
          yes="Leave ride" no="Stay" onYes={onLeave} onNo={() => setAsking(false)} />
      )}
    </>
  );
}

function Screen({ icon, title, text, worried, waiting, children }:
  { icon: IconName; title: string; text: string; worried?: boolean; waiting?: boolean; children: ReactNode }) {
  return (
    <div className="gate" role="dialog" aria-label={title}>
      <div className="gate-body">
        <Mascot size={104} mood={worried ? 'worried' : 'happy'} className={waiting ? 'gt-bob' : 'gt-pop'} />
        <h1 className="gt-h1" style={{ marginTop: 18 }}>{title}</h1>
        <p className="gt-sub" style={{ marginTop: 10, maxWidth: 310 }}>{text}</p>
        {waiting && <span className="gt-spinner" style={{ marginTop: 26, color: 'var(--gt-em)' }} />}
        {!waiting && <Icon name={icon} size={30} weight="duotone" color="var(--gt-em-d)" style={{ marginTop: 26 }} />}
      </div>
      <div className="gate-actions">{children}</div>
      <style>{`
        .gate { position: fixed; inset: 0; z-index: 60; display: flex; flex-direction: column; overflow-y: auto; background: var(--gt-bg, #FAFAF7);
          padding: calc(var(--safe-top) + 24px) 22px calc(var(--safe-bottom) + 22px); }
        .gate-body { flex: 1 0 auto; display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; }
        .gate-actions { flex-shrink: 0; padding-top: 20px; display: flex; flex-direction: column; gap: 12px; }
      `}</style>
    </div>
  );
}
