import { useNavigate } from 'react-router-dom';
import { useAppStore, type FriendDraft } from '../../stores/appStore';
import { applyFriendDraft, DEFAULT_BREAKPOINTS, rowsToBreakpoints } from '../../services/friendWatch';
import { triggerHaptic } from '../../services/hapticFeedback';
import { Icon } from '../ui/Icon';
import { Avatar, Sheet } from '../ui/kit';

const DEFAULT_ROWS: FriendDraft['rows'] = DEFAULT_BREAKPOINTS.map((b) => ({ km: String(b.m / 1000) }));
const toneOf = (i: number, n: number) => (i === n - 1 ? 'Alarm' : i === 0 ? '1 chime' : '2 chimes');
const samePlace = (a: { lat: number; lng: number } | null, b: { lat: number; lng: number }) =>
  !!a && a.lat === b.lat && a.lng === b.lng;

/**
 * "Alert me as friends get close": who, where we meet, and when to ring (a distance from the
 * meeting point or a place pinned on their way). Choices are a draft until Start/Update, and
 * survive going to the map to pin a place.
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
  const draft: FriendDraft = stored ?? {
    friendIds: watch?.friendIds ?? others.map((m) => m.userId),
    meet: useAppStore.getState().meetPoint,
    rows: watch ? watch.breakpoints.map((b) => (b.at ? { km: '', at: b.at } : { km: String(b.m / 1000) })) : DEFAULT_ROWS,
  };
  const update = (patch: Partial<FriendDraft>) => setDraft({ ...draft, ...patch });

  const valid = rowsToBreakpoints(draft.rows) !== null;
  const ready = draft.friendIds.length > 0 && valid;

  const close = () => { setDraft(null); onClose(); };
  const toggle = (id: string) =>
    update({ friendIds: draft.friendIds.includes(id) ? draft.friendIds.filter((x) => x !== id) : [...draft.friendIds, id] });
  const setRow = (i: number, row: FriendDraft['rows'][number]) =>
    update({ rows: draft.rows.map((r, j) => (j === i ? row : r)) });
  const pinOnMap = (path: string) => { setDraft(draft); navigate(path); };
  const three = draft.rows.length === 3;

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
        <button className={`fa-chip ${!draft.meet ? 'fa-chip--on' : ''}`} onClick={() => update({ meet: null })}>
          <Icon name="crosshair" size={16} /> Where I am
        </button>
        {savedPlaces.map((p) => (
          <button key={p.id} className={`fa-chip ${samePlace(draft.meet, p) ? 'fa-chip--on' : ''}`} onClick={() => update({ meet: { lat: p.lat, lng: p.lng, name: p.label } })}>
            <Icon name="bookmark" size={15} weight="fill" /> {p.label}
          </button>
        ))}
        {draft.meet && !savedPlaces.some((p) => samePlace(draft.meet, p)) && (
          <span className="fa-chip fa-chip--on"><Icon name="map-pin" size={15} weight="fill" /> {draft.meet.name ?? 'Pinned spot'}</span>
        )}
        <button className="fa-chip" onClick={() => pinOnMap('/destination?for=meet')}>
          <Icon name="map-pin" size={16} /> Pin on map
        </button>
      </div>

      <div className="gt-label" style={{ marginBottom: 8 }}>Alert me when they're</div>
      {draft.rows.map((r, i) => (
        <div key={i} className="fa-row">
          {r.at ? (
            <span className="fa-place"><Icon name="map-pin" size={16} weight="fill" /> At {r.at.name ?? 'pinned spot'}</span>
          ) : (
            <label className="fa-km">
              <input inputMode="decimal" value={r.km} placeholder="?"
                onChange={(e) => setRow(i, { km: e.target.value.replace(/[^0-9.]/g, '').slice(0, 5) })} aria-label={`Alert ${i + 1} distance in km`} />
              <span>km away</span>
            </label>
          )}
          <button className="fa-swap" onClick={() => (r.at ? setRow(i, { km: '' }) : pinOnMap(`/destination?for=bp&i=${i}`))}>
            {r.at ? 'Use km' : <><Icon name="map-pin" size={14} /> Pin</>}
          </button>
          <span className="fa-tone"><Icon name={i === draft.rows.length - 1 ? 'alarm' : 'bell'} size={16} weight="fill" /> {toneOf(i, draft.rows.length)}</span>
        </div>
      ))}
      <button className="fa-count" onClick={() => update({ rows: three ? [draft.rows[0], draft.rows[2]] : [draft.rows[0], { km: '' }, draft.rows[1]] })}>
        {three ? 'Use 2 alerts' : 'Use 3 alerts'}
      </button>
      {!valid && <p className="fa-warn">Fill every step. Distances must get smaller from top to bottom (0.1 to 100 km).</p>}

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
        .fa-chip { display: inline-flex; align-items: center; gap: 6px; padding: 8px 13px; border-radius: 99px; font-weight: 700; font-size: 14px;
          background: #fff; color: var(--gt-ink); box-shadow: inset 0 0 0 2px var(--gt-line); }
        .fa-chip--on { background: var(--gt-em-soft); color: var(--gt-em-d); box-shadow: inset 0 0 0 2px var(--gt-em); }
        .fa-row { display: flex; align-items: center; gap: 10px; margin-bottom: 8px; }
        .fa-km, .fa-place { display: inline-flex; align-items: center; gap: 4px; height: 44px; padding: 0 14px; border-radius: 14px; font-weight: 700;
          box-shadow: inset 0 0 0 2px var(--gt-line); min-width: 150px; }
        .fa-km input { width: 48px; border: 0; background: transparent; font: inherit; font-size: 16px; color: var(--gt-ink); text-align: right; outline: none; }
        .fa-place { background: var(--gt-em-soft); color: var(--gt-em-d); box-shadow: inset 0 0 0 2px var(--gt-em); max-width: 190px; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
        .fa-swap { display: inline-flex; align-items: center; gap: 4px; padding: 8px 10px; border-radius: 99px; font-weight: 700; font-size: 13px;
          color: var(--gt-em-d); background: var(--gt-em-soft); white-space: nowrap; }
        .fa-tone { display: inline-flex; align-items: center; gap: 6px; font-weight: 600; font-size: 13.5px; color: var(--gt-mute); white-space: nowrap; }
        .fa-tone svg { color: var(--gt-sun-d); }
        .fa-count { margin-top: 2px; font-weight: 700; font-size: 13.5px; color: var(--gt-mute); padding: 4px 2px; }
        .fa-warn { font-size: 13px; font-weight: 500; color: var(--gt-warn-d); margin-top: 6px; }
      `}</style>
    </Sheet>
  );
}
