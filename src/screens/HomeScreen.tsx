import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAppStore, type SavedPlace } from '../stores/appStore';
import { getRoom } from '../services/relayClient';
import { getContextDefaults } from '../utils/contextDefaults';
import { Icon } from '../components/ui/Icon';
import { rideKind } from '../utils/meetup';
import { Avatar, Brand, Sheet } from '../components/ui/kit';
import { ArtDefs } from '../components/pictures/art';
import { CodePicture, GroupPicture, TrackPicture, WakePicture } from '../components/pictures/HomePictures';
import { TonePicker } from '../components/ui/TonePicker';
import type { RoomListItem } from '../types';

function ago(iso: string): string {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 2) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs} h ago`;
  const days = Math.round(hrs / 24);
  return days === 1 ? 'yesterday' : `${days} days ago`;
}

export function HomeScreen() {
  const navigate = useNavigate();
  const user = useAppStore((s) => s.user);
  const roomList = useAppStore((s) => s.roomList);
  const setRoomList = useAppStore((s) => s.setRoomList);
  const setUser = useAppStore((s) => s.setUser);
  const savedPlaces = useAppStore((s) => s.savedPlaces);
  const setDestination = useAppStore((s) => s.setDestination);
  const destination = useAppStore((s) => s.destination);

  const [opening, setOpening] = useState<string | null>(null);
  const [toast, setToast] = useState('');
  const [deleting, setDeleting] = useState<RoomListItem | 'all' | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [editName, setEditName] = useState(user?.display_name ?? '');

  useEffect(() => {
    if (!user) { navigate('/welcome' + window.location.search, { replace: true }); return; }
    // A ride that was never ended (app closed or killed): put the rider back in it
    if (useAppStore.getState().activeRoom) { navigate('/active-ride', { replace: true }); return; }
    // Invite link (?join=CODE): go straight to joining.
    const invite = new URLSearchParams(window.location.search).get('join');
    if (invite) navigate(`/join?code=${encodeURIComponent(invite)}`, { replace: true });
  }, [user]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(''), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  if (!user) return null;

  const resumeRoom = async (item: RoomListItem) => {
    if (opening) return;
    setOpening(item.code);
    try {
      const room = await getRoom(item.code);
      if (!room) {
        // Rooms expire after the ride; drop it so it doesn't keep failing
        setRoomList(roomList.filter((r) => r.code !== item.code));
        setToast(`"${item.name}" has ended. Start a new ride.`);
        return;
      }
      useAppStore.setState({
        activeRoom: {
          id: room.code, code: room.code, name: room.name, context: room.context,
          organizer_id: room.organizerId, settings: getContextDefaults(room.context), myRole: item.myRole,
        },
      });
      navigate('/active-ride');
    } catch {
      setToast("Couldn't reach the server. Check your internet.");
    } finally {
      setOpening(null);
    }
  };

  const saveName = () => {
    const n = editName.trim();
    if (n.length >= 2) setUser({ ...user, display_name: n });
    setProfileOpen(false);
  };

  // One tap at the bus stand: the alarm starts for a saved stop. Distance is measured on the first fix.
  const wakeNear = (p: SavedPlace) => {
    setDestination({ lat: p.lat, lng: p.lng, name: p.label, alertM: p.alertM, startM: null, rang: false });
    navigate('/trip');
  };

  const first = user.display_name.split(' ')[0];

  return (
    <div className="screen">
      <header className="home-head">
        <Brand />
        <button className="home-how" onClick={() => navigate('/how')} aria-label="How it works"><Icon name="play" size={20} weight="fill" /> <span>How it works</span></button>
        <button className="home-me" onClick={() => { setEditName(user.display_name); setProfileOpen(true); }} aria-label="Your profile">
          <Avatar name={user.display_name} color={user.avatar_color} size={40} />
        </button>
      </header>

      <ArtDefs />
      <section className="home-hero">
        <p className="gt-sub">Hi {first}</p>
        <h1 className="gt-h1">Find your friends on the map</h1>
      </section>

      <div className="home-actions">
        {destination && (
          <button className="gt-tile" onClick={() => navigate('/trip')}>
            <span className="gt-tile-icon" style={{ background: 'var(--gt-sun-soft)', color: 'var(--gt-sun-d)' }}><Icon name="alarm" size={24} weight="fill" /></span>
            <span style={{ flex: 1 }}>
              <span className="gt-tile-title" style={{ display: 'block' }}>Wake-up alarm on</span>
              <span className="gt-tile-desc" style={{ display: 'block' }}>{destination.name ?? 'Your pinned stop'}. Tap to see it.</span>
            </span>
            <Icon name="chevron-right" size={18} color="#B9C3BE" />
          </button>
        )}
        <button className="home-card home-card--main" onClick={() => navigate('/track')}>
          <TrackPicture />
          <span className="home-card-text">
            <span className="gt-tile-title">Track a friend</span>
            <span className="gt-tile-desc">Your phone rings when they're close</span>
          </span>
        </button>
        <div className="home-pair">
          <button className="home-card" onClick={() => navigate('/create')}>
            <GroupPicture />
            <span className="home-card-text">
              <span className="gt-tile-title">Start a group ride</span>
              <span className="gt-tile-desc">Know if anyone falls behind</span>
            </span>
          </button>
          <button className="home-card" onClick={() => navigate('/join')}>
            <CodePicture />
            <span className="home-card-text">
              <span className="gt-tile-title">Join with a code</span>
              <span className="gt-tile-desc">Got 6 letters from a friend?</span>
            </span>
          </button>
        </div>
      </div>

      <h2 className="home-label">Travelling alone?</h2>
      <div className="home-actions">
        <button className="home-card home-card--wide" onClick={() => navigate('/destination')}>
          <WakePicture />
          <span className="home-card-text">
            <span className="gt-tile-title">Wake me near my stop</span>
            <span className="gt-tile-desc">An alarm rings before you arrive</span>
          </span>
        </button>
        {savedPlaces.length > 0 && (
          <div className="home-places" aria-label="Wake me near a saved place">
            {savedPlaces.map((p) => (
              <button key={p.id} className="home-place" onClick={() => wakeNear(p)}>
                <Icon name="bookmark" size={14} weight="fill" /> {p.label}
              </button>
            ))}
          </div>
        )}
      </div>

      {roomList.length > 0 && (
        <section>
          <div className="home-recent">
            <h2>Recent rides</h2>
            <button className="home-clear" onClick={() => setDeleting('all')}>Delete all</button>
          </div>
          <div className="home-crews">
            {roomList.map((r, i) => {
              const a = rideKind(r);
              return (
                <div key={r.code} className="home-crew gt-card gt-rise" style={{ animationDelay: `${i * 0.04}s` }}>
                <button className="home-crew-open" onClick={() => resumeRoom(r)}>
                  <span className="gt-tile-icon" style={{ background: 'var(--gt-em-soft)' }}><Icon name={a.icon} size={24} weight="duotone" /></span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span className="home-crew-name">{r.name}</span>
                    <span className="home-crew-meta">{a.label} · {ago(r.last_seen_at)}</span>
                  </span>
                  {opening === r.code && <span className="gt-spinner" />}
                </button>
                <button className="home-crew-del" onClick={() => setDeleting(r)} aria-label={`Delete ${r.name}`}><Icon name="trash" size={20} /></button>
                </div>
              );
            })}
          </div>
          <p className="gt-sub gt-center" style={{ fontSize: 13, marginTop: 14 }}>Tap a ride to open it again</p>
        </section>
      )}

      {toast && <div className="home-toast gt-pop" role="status">{toast}</div>}

      {deleting && (
        <Sheet label="Delete history" onClose={() => setDeleting(null)}>
          <div style={{ textAlign: 'center', padding: '6px 4px 18px' }}>
            <div className="gt-h2">{deleting === 'all' ? 'Delete all recent rides?' : `Delete "${deleting.name}"?`}</div>
            <p className="gt-sub" style={{ marginTop: 8 }}>{deleting === 'all' ? 'They come' : 'It comes'} off this phone only. You can't undo this.</p>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <button className="gt-btn gt-btn--warn" onClick={() => {
              setRoomList(deleting === 'all' ? [] : roomList.filter((r) => r.code !== deleting.code));
              setDeleting(null);
            }}><Icon name="trash" size={20} /> {deleting === 'all' ? 'Delete all' : 'Delete'}</button>
            <button className="gt-btn gt-btn--ghost" onClick={() => setDeleting(null)}>Keep</button>
          </div>
        </Sheet>
      )}

      {profileOpen && (
        <Sheet label="Your profile" onClose={saveName}>
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
            <Avatar name={editName || '?'} color={user.avatar_color} size={76} />
            <input className="gt-input" style={{ textAlign: 'center' }} value={editName} onChange={(e) => setEditName(e.target.value.slice(0, 24))} aria-label="Your name" />
            <TonePicker />
            <button className="gt-btn gt-btn--primary" onClick={saveName} disabled={editName.trim().length < 2}>Save</button>
            <button className="gt-btn gt-btn--ghost" onClick={() => { setProfileOpen(false); setUser(null); }}>
              <Icon name="log-out" size={18} /> Start over on this phone
            </button>
          </div>
        </Sheet>
      )}

      <style>{`
        .home-head { display: flex; align-items: center; justify-content: space-between; min-height: 48px; }
        .home-how { display: flex; align-items: center; gap: 6px; min-height: 40px; margin: 0 10px 0 auto; padding: 0 14px 0 10px; border-radius: 99px;
          background: var(--gt-em-soft); color: var(--gt-em-d); font-weight: 700; font-size: 13px; white-space: nowrap; }
        .home-how:active { transform: scale(.95); }
        @media (max-width: 345px) { .home-how { padding: 0 10px; } .home-how span { display: none; } }
        .home-me { border-radius: 50%; transition: transform .1s; }
        .home-me:active { transform: scale(.92); }
        .home-hero { margin: 14px 0 16px; }
        .home-hero .gt-sub { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
        .home-hero .gt-h1 { font-size: 24px; }
        .home-label, .home-recent h2 { font-size: 14px; font-weight: 700; color: var(--gt-ink-2); }
        .home-label { margin: 24px 0 10px; }
        .home-card { display: flex; flex-direction: column; min-width: 0; overflow: hidden; text-align: left; border-radius: 20px; background: #fff;
          box-shadow: 0 0 0 1.5px #E3E9E4, 0 4px 0 1px #E3E9E4; transition: transform .09s, box-shadow .09s; }
        .home-card:active { transform: translateY(3px); box-shadow: 0 0 0 1.5px #E3E9E4; }
        .home-card > svg { display: block; width: 100%; font-family: var(--gt-font); }
        .home-card-text { display: flex; flex-direction: column; gap: 2px; padding: 10px 12px 13px; }
        .home-card .gt-tile-title { font-size: 15px; line-height: 1.25; letter-spacing: -.01em; }
        .home-card .gt-tile-desc { font-size: 12.5px; line-height: 1.35; }
        .home-card--main { background: linear-gradient(#E6EFDD 50%, var(--gt-em) 50%); color: #fff; box-shadow: 0 5px 0 var(--gt-em-d); }
        .home-card--main:active { box-shadow: 0 2px 0 var(--gt-em-d); }
        .home-card--main .home-card-text { padding: 12px 16px 14px; background: var(--gt-em); }
        .home-card--main .gt-tile-title { font-size: 18px; }
        .home-card--main .gt-tile-desc { font-size: 13.5px; color: #fff; }
        .home-card--wide { flex-direction: row; align-items: center; min-height: 96px; }
        .home-card--wide > svg { width: 126px; align-self: stretch; flex-shrink: 0; }
        .home-pair { display: grid; grid-template-columns: 1fr 1fr; gap: 14px; }
        .home-actions { display: flex; flex-direction: column; gap: 14px; }
        .home-places { display: flex; gap: 8px; overflow-x: auto; margin: 0 -20px; padding: 0 20px 2px; scrollbar-width: none; }
        .home-places::-webkit-scrollbar { display: none; }
        .home-place { flex-shrink: 0; display: inline-flex; align-items: center; gap: 6px; padding: 9px 14px; border-radius: 99px; background: #fff;
          box-shadow: inset 0 0 0 2px var(--gt-line); font-weight: 700; font-size: 14.5px; white-space: nowrap; transition: transform .1s; }
        .home-place:active { transform: scale(.95); }
        .home-place svg { color: var(--gt-sun-d); }
        .home-crews { display: flex; flex-direction: column; gap: 10px; }
        .home-crew { display: flex; align-items: center; }
        .home-crew-open { flex: 1; min-width: 0; display: flex; align-items: center; gap: 14px; padding: 12px 0 12px 14px; text-align: left; }
        .home-crew-del { width: 52px; align-self: stretch; display: flex; align-items: center; justify-content: center; color: var(--gt-mute); }
        .home-crew-del:active, .home-clear:active { opacity: .5; }
        .home-recent { display: flex; align-items: center; justify-content: space-between; margin: 18px 0 4px; }
        .home-clear { padding: 10px 0 10px 14px; font-weight: 700; font-size: 13.5px; color: var(--gt-warn-d); }
        .home-crew-name { display: block; font-weight: 700; font-size: 16px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
        .home-crew-meta { display: block; font-weight: 500; font-size: 13px; color: var(--gt-mute); }
        .home-toast { position: fixed; left: 20px; right: 20px; bottom: calc(var(--safe-bottom) + 24px); z-index: 50; max-width: 480px; margin: 0 auto;
          background: var(--gt-ink); color: #fff; padding: 14px 18px; border-radius: var(--gt-r); font-weight: 600; text-align: center; box-shadow: var(--gt-shadow-lg); }
      `}</style>
    </div>
  );
}
