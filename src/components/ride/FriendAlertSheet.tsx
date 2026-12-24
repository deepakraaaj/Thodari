import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppStore, type FriendDraft } from '../../stores/appStore';
import { applyFriendDraft, rowsToBreakpoints, setRowDistance, STOPS, toneFor } from '../../services/friendWatch';
import { triggerHaptic } from '../../services/hapticFeedback';
import { draftFromWatch, orderRows } from '../../screens/StopsScreen';
import { formatDistance } from '../../utils/math';
import { TONE_LOOK } from '../map/MapViewLeaflet';
import { DistanceSlider } from '../ui/DistanceSlider';
import { Icon } from '../ui/Icon';
import { Avatar, Sheet } from '../ui/kit';

const DEFAULT_ROWS: FriendDraft['rows'] = [{ m: '500' }];
/** The meeting point before going to pin another one: undefined = not pinning. */
let meetBefore: FriendDraft['meet'] | undefined;
const lookOf = (i: number, n: number) => TONE_LOOK[toneFor(i, n)];
const samePlace = (a: { lat: number; lng: number } | null, b: { lat: number; lng: number }) =>
  !!a && a.lat === b.lat && a.lng === b.lng;

/**
 * "Alert me as friends get close": who, where we meet, the stops on their way (a chime at each)
 * and how close the loud alarm rings. Choices are a draft until Start/Update, and survive going
 * to the map.
 */
export function FriendAlertSheet({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const user = useAppStore((s) => s.user);
  const roomId = useAppStore((s) => s.activeRoom?.id ?? '');
  const members = useAppStore((s) => s.groupState?.members ?? []);
  const watch = useAppStore((s) => s.friendWatch);
  const setFriendWatch = useAppStore((s) => s.setFriendWatch);
  const savedPlaces = useAppStore((s) => s.savedPlaces);
  const others = members.filter((m) => m.userId !== user?.id);

  const stored = useAppStore((s) => s.friendDraft);
  const setDraft = useAppStore((s) => s.setFriendDraft);
  const [running] = useState(draftFromWatch);   // as it was when the sheet opened
  const draft: FriendDraft = stored ?? running ?? { friendIds: others.map((m) => m.userId), meet: useAppStore.getState().meetPoint, rows: DEFAULT_ROWS };
  const update = (patch: Partial<FriendDraft>) => setDraft({ ...draft, ...patch });
  // Another end or another friend: the stops may be reached in another order, and the drawn road is no longer theirs
  const comingFrom = (ids: string[]) => others.find((m) => ids.includes(m.userId)) ?? null;
  const reroute = (patch: Partial<FriendDraft>) => {
    const next = { ...draft, ...patch };
    const end = next.meet ?? useAppStore.getState().myPosition;
    setDraft({ ...next, rows: orderRows(next.rows, comingFrom(next.friendIds), end), line: undefined });
  };
  // Back from pinning the meeting point
  useEffect(() => {
    const before = meetBefore;
    meetBefore = undefined;
    if (before === undefined || !stored) return;
    if (stored.meet ? !samePlace(before, stored.meet) : before) reroute({});
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const valid = rowsToBreakpoints(draft.rows) !== null;
  const ready = draft.friendIds.length > 0 && valid;

  const close = () => { setDraft(null); onClose(); };
  const toggle = (id: string) => {
    const friendIds = draft.friendIds.includes(id) ? draft.friendIds.filter((x) => x !== id) : [...draft.friendIds, id];
    if (comingFrom(friendIds)?.userId === comingFrom(draft.friendIds)?.userId) update({ friendIds });
    else reroute({ friendIds });
  };
  const openMap = (path: string) => { setDraft(draft); navigate(path); };
  const last = draft.rows.length - 1;
  const alarm = draft.rows[last];
  const hasStops = draft.rows.some((r) => r.at);
  let n = 0;

  const start = () => {
    if (!ready || !applyFriendDraft(draft, roomId)) return;
    triggerHaptic('confirmed');
    close();
  };

  return (
    <Sheet label="Friend alerts" onClose={close}>
      <div className="gt-h2" style={{ marginBottom: 4 }}>Alert me as friends get close</div>
      <p className="gt-sub" style={{ fontSize: 13, marginBottom: 16 }}>A different sound at each step, even with your phone locked.</p>

      <div className="gt-label" style={{ marginBottom: 8 }}>Friends</div>
      {others.length === 0 ? (
        <p className="gt-sub" style={{ fontSize: 13, marginBottom: 16 }}>No one has joined the ride yet. Invite them first.</p>
      ) : (
        <div className="fa-chips" style={{ marginBottom: 16 }}>
          {others.map((m) => {
            const on = draft.friendIds.includes(m.userId);
            return (
              <button key={m.userId} className={`fa-chip ${on ? 'fa-chip--on' : ''}`} onClick={() => toggle(m.userId)} aria-pressed={on}>
                <Avatar name={m.displayName} color={m.avatarColor} size={22} /> {m.displayName.split(' ')[0]}
              </button>
            );
          })}
        </div>
      )}

      <div className="gt-label" style={{ marginBottom: 8 }}>Meet at</div>
      <div className="fa-chips" style={{ marginBottom: 16 }}>
        <button className={`fa-chip ${!draft.meet ? 'fa-chip--on' : ''}`} onClick={() => draft.meet && reroute({ meet: null })}>
          <Icon name="crosshair" size={16} /> Where I am
        </button>
        {savedPlaces.map((p) => (
          <button key={p.id} className={`fa-chip ${samePlace(draft.meet, p) ? 'fa-chip--on' : ''}`} onClick={() => !samePlace(draft.meet, p) && reroute({ meet: { lat: p.lat, lng: p.lng, name: p.label } })}>
            <Icon name="bookmark" size={15} weight="fill" /> {p.label}
          </button>
        ))}
        {draft.meet && !savedPlaces.some((p) => samePlace(draft.meet, p)) && (
          <span className="fa-chip fa-chip--on"><Icon name="map-pin" size={15} weight="fill" /> {draft.meet.name ?? 'Pinned spot'}</span>
        )}
        <button className="fa-chip" onClick={() => { meetBefore = draft.meet; openMap('/destination?for=meet'); }}>
          <Icon name="map-pin" size={16} /> Pin on map
        </button>
      </div>

      <div className="gt-label" style={{ marginBottom: 4 }}>Alerts on the way</div>
      {draft.rows.map((r, i) => {
        const look = lookOf(i, draft.rows.length);
        return (
          <div key={i} className="fa-row">
            <span className="fa-n" style={{ background: look.color }}>
              {r.at ? ++n : <Icon name={i === last ? 'alarm' : 'bell'} size={14} weight="fill" />}
            </span>
            <span className="fa-far">{r.at ? r.at.name ?? 'Pinned stop' : `${formatDistance(Number(r.m))} away`}</span>
            <span className="fa-tone" style={{ color: look.color }}>{i === last ? 'Loud alarm' : look.label}</span>
          </div>
        );
      })}
      {!alarm.at && (
        <DistanceSlider m={Number(alarm.m)} near="Near" label="Loud alarm distance"
          onSlide={(stop) => update({ rows: setRowDistance(draft.rows, last, STOPS[stop]) })} />
      )}
      <button className="gt-btn gt-btn--secondary" style={{ marginTop: 8 }} onClick={() => openMap('/stops')}>
        <Icon name="path" size={20} /> {hasStops ? 'Change stops on their way' : 'Add stops on their way'}
      </button>

      <button className="gt-btn gt-btn--primary" style={{ marginTop: 14 }} onClick={start} disabled={!ready}>
        <Icon name="bell" size={20} /> {watch ? 'Update alerts' : 'Start alerts'}
      </button>
      {watch && (
        <button className="gt-btn gt-btn--ghost" style={{ marginTop: 6 }} onClick={() => { setFriendWatch(null); close(); }}>
          <Icon name="x" size={18} /> Turn off friend alerts
        </button>
      )}

      <style>{`
        .fa-chips { display: flex; flex-wrap: wrap; gap: 8px; }
        .fa-chip { display: inline-flex; align-items: center; gap: 6px; min-height: 44px; padding: 8px 13px; border-radius: 99px; font-weight: 700; font-size: 14px;
          background: #fff; color: var(--gt-ink); box-shadow: inset 0 0 0 2px var(--gt-line); }
        .fa-chip--on { background: var(--gt-em-soft); color: var(--gt-em-d); box-shadow: inset 0 0 0 2px var(--gt-em); }
        .fa-row { display: flex; align-items: center; gap: 10px; min-height: 40px; }
        .fa-n { width: 26px; height: 26px; flex-shrink: 0; display: grid; place-items: center; border-radius: 50%; color: #fff; font-weight: 800; font-size: 13px; }
        .fa-far { flex: 1; min-width: 0; font-weight: 700; font-size: 16px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
        .fa-tone { font-weight: 700; font-size: 13.5px; white-space: nowrap; }
      `}</style>
    </Sheet>
  );
}
