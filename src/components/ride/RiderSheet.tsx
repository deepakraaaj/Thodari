import { useState } from 'react';
import { useAppStore } from '../../stores/appStore';
import { useGroupState } from '../../hooks/useGroupState';
import { motionOf, navigateTo, relativeTo } from '../../services/whereabouts';
import { placeLabel } from '../../services/reach';
import { ringsOf } from '../../services/friendWatch';
import { canAsk, firstName, ringLine, seesLine } from '../../utils/rideStatus';
import { isMeetup } from '../../utils/meetup';
import { RemindButton } from './RideGate';
import { haversineMeters } from '../../utils/math';
import { shareInvite } from '../../utils/invite';
import { Icon } from '../ui/Icon';
import { ACTIVITIES, Avatar, Sheet } from '../ui/kit';
import type { MemberLocation, MemberStatus } from '../../types';

const STATUS: Record<MemberStatus, { label: string; cls: string; rank: number }> = {
  separated: { label: 'Separated', cls: 'gt-pill--warn', rank: 0 },
  slow: { label: 'Falling behind', cls: 'gt-pill--slow', rank: 1 },
  together: { label: 'With group', cls: 'gt-pill--ok', rank: 2 },
  coming: { label: 'On the way', cls: 'gt-pill--ok', rank: 2 },
  offline: { label: 'No signal', cls: 'gt-pill--off', rank: 3 },
};

const WALKING = new Set(['trekking', 'pilgrimage', 'family', 'tour_guide']);

export function RiderSheet({ onClose }: { onClose: () => void }) {
  const room = useAppStore((s) => s.activeRoom);
  const me = useAppStore((s) => s.user);
  const myPosition = useAppStore((s) => s.myPosition);
  const { members } = useGroupState();
  const people = useAppStore((s) => s.people);
  const isPaused = useAppStore((s) => s.isPaused);
  const friendWatch = useAppStore((s) => s.friendWatch);
  const meetPoint = useAppStore((s) => s.meetPoint);
  const place = useAppStore((s) => s.place);
  const [copied, setCopied] = useState(false);

  if (!room || !me) return null;
  const activity = ACTIVITIES[room.context] ?? ACTIVITIES.biker;
  const walking = WALKING.has(room.context);

  const dist = (m: MemberLocation) => (myPosition ? haversineMeters(myPosition.lat, myPosition.lng, m.lat, m.lng) : Infinity);
  const others = members
    .filter((m) => m.userId !== me.id)
    .sort((a, b) => STATUS[a.status].rank - STATUS[b.status].rank || dist(a) - dist(b));
  // Then those whose position isn't known: just joined, location off, or gone
  const friends = [
    ...others.map((m) => ({ id: m.userId, m: m as MemberLocation | undefined, person: people.find((p) => p.id === m.userId) })),
    ...people.filter((p) => p.id !== me.id && !others.some((m) => m.userId === p.id)).map((p) => ({ id: p.id, m: undefined, person: p })),
  ];
  const here = friends.filter((f) => f.person?.st !== 'left').length + 1;
  const myRings = friendWatch && friendWatch.roomId === room.id ? ringsOf(friendWatch, meetPoint) : {};
  const meetup = isMeetup(room.name);

  const invite = async () => {
    if (await shareInvite(room.code)) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <Sheet label="Who sees who" onClose={onClose}>
      <div className="rs-head">
        <span className="gt-tile-icon" style={{ background: 'var(--gt-em-soft)' }}><Icon name={activity.icon} size={24} weight="duotone" /></span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="gt-h2" style={{ fontSize: 19, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>Who sees who</div>
          <div className="gt-sub" style={{ fontSize: 13.5 }}>{room.name} · {here} {here === 1 ? 'person' : 'people'} · code {room.code}</div>
        </div>
      </div>

      <div className="rs-list">
        <div className="rs-row">
          <Avatar name={me.display_name} color={me.avatar_color} size={44} />
          <div className="rs-body">
            <div className="rs-name">{me.display_name} <span className="rs-you">You</span></div>
            <div className="rs-meta">{isPaused ? 'Paused. No one sees you move' : !myPosition ? 'Finding your location…' : here === 1 ? 'Sharing. No one else is here yet' : here === 2 ? 'Your friend sees you' : 'Your friends see you'}</div>
            {place && place.roomId === room.id && !place.reached.includes(me.id) && (
              <div className="rs-ring"><Icon name="flag" size={14} weight="fill" /> Friends are told when you reach {placeLabel(place)}</div>
            )}
          </div>
        </div>

        {friends.map(({ id, person, m }) => {
          const name = firstName(m?.displayName ?? person!.name);
          const s = m && m.status !== 'offline' && myPosition ? STATUS[m.status] : null;
          const motion = m && m.status !== 'offline' ? motionOf(m) : null;
          const left = person?.st === 'left';
          const mine = left ? undefined : myRings[id];
          const theirs = left ? undefined : person?.rings[me.id];
          return (
            <div key={id} className={`rs-row rs-row--${m?.status ?? 'offline'}`}>
              <Avatar name={m?.displayName ?? person!.name} color={s ? m!.avatarColor : '#B5BFBA'} size={44} />
              <div className="rs-body">
                <div className="rs-name">
                  <span className="rs-name-text">{m?.displayName ?? person!.name}</span>
                  {s && !(meetup && m!.status === 'together') && <span className={`gt-pill ${s.cls}`}>{s.label}</span>}
                </div>
                <div className="rs-sees"><Icon name={s ? 'eye' : 'info'} size={15} weight="fill" /> {seesLine(person, m, isPaused)}</div>
                {s && <div className="rs-meta">{relativeTo(myPosition, m!)}{motion && <> · {motion}</>}</div>}
                {mine && <div className="rs-ring"><Icon name="bell" size={14} weight="fill" /> {ringLine(name, mine, true)}</div>}
                {theirs && <div className="rs-ring"><Icon name="bell" size={14} weight="fill" /> {ringLine(name, theirs, false)}</div>}
                {canAsk(person, m) && <RemindButton id={id} name={name} className="rs-remind" />}
              </div>
              {s && (
                <button className="gt-icon-btn" onClick={() => navigateTo(m!, walking)} aria-label={`Navigate to ${m!.displayName}`}>
                  <Icon name="navigate" size={20} weight="fill" color="var(--gt-em-d)" />
                </button>
              )}
            </div>
          );
        })}

        {friends.length === 0 && (
          <div className="rs-empty">
            <Icon name="users-three" size={30} weight="duotone" color="var(--gt-em-d)" />
            <div style={{ fontWeight: 700, marginTop: 6 }}>No one else here yet</div>
            <div className="gt-sub" style={{ fontSize: 13.5 }}>Send the code to your group. They'll appear here as they join.</div>
          </div>
        )}
      </div>

      <button className="gt-btn gt-btn--secondary" onClick={invite}>
        <Icon name={copied ? 'check' : 'share-2'} size={20} /> {copied ? 'Invite copied' : 'Invite riders'}
      </button>

      <style>{`
        .rs-head { display: flex; align-items: center; gap: 14px; margin-bottom: 16px; }
        .rs-list { display: flex; flex-direction: column; gap: 8px; margin-bottom: 18px; }
        .rs-row { display: flex; align-items: center; gap: 12px; padding: 12px; background: #fff; border-radius: var(--gt-r); box-shadow: var(--gt-shadow); }
        .rs-row--separated { box-shadow: inset 0 0 0 2px var(--gt-warn), var(--gt-shadow); }
        .rs-body { flex: 1; min-width: 0; }
        .rs-name { display: flex; align-items: center; gap: 8px; font-weight: 700; font-size: 15.5px; }
        .rs-name-text { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
        .rs-you { font-size: 11px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; color: var(--gt-faint); }
        .rs-meta { font-weight: 500; font-size: 13px; color: var(--gt-mute); margin-top: 2px; }
        .rs-sees, .rs-ring { display: flex; align-items: center; gap: 6px; font-weight: 600; font-size: 13px; margin-top: 4px; color: var(--gt-em-d); }
        .rs-ring { color: var(--gt-ink-2); font-weight: 500; }
        .rs-ring svg { color: var(--gt-sun-d); flex-shrink: 0; }
        .rs-row--offline .rs-sees { color: var(--gt-mute); }
        .rs-remind { display: inline-flex; align-items: center; gap: 6px; min-height: 44px; margin-top: 8px; padding: 8px 14px; border-radius: 99px; font-weight: 700; font-size: 13.5px;
          background: var(--gt-em-soft); color: var(--gt-em-d); }
        .rs-empty { text-align: center; padding: 22px 16px; border-radius: var(--gt-r); border: 2px dashed #DCE2DE; }
      `}</style>
    </Sheet>
  );
}
