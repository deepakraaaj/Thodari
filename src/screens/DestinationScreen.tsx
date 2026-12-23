import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useAppStore, type SavedPlace } from '../stores/appStore';
import { RING_STYLE } from '../components/map/MapViewLeaflet';
import { placeName } from '../services/whereabouts';
import { Icon } from '../components/ui/Icon';
import { haversineMeters, formatDistance } from '../utils/math';

const PRESETS = [500, 1000, 2000, 5000, 10000];
const label = (m: number) => (m < 1000 ? `${m} m` : `${m / 1000} km`);

/** Pin a stop anywhere on the map and choose how early to ring. Needs data once, to load the map. */
export function DestinationScreen() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const fromRide = params.get('from') === 'ride';
  // ?for=meet: pin where I'll meet friends (friend alerts), not a wake-up stop
  // ?for=bp&i=N: pin a place on a friend's way (friend alert N). Both write the sheet's draft.
  const forMeet = params.get('for') === 'meet';
  const bpIndex = params.get('for') === 'bp' ? Number(params.get('i')) : null;
  const forFriends = forMeet || bpIndex !== null;
  const friendDraft = useAppStore((s) => s.friendDraft);
  const setFriendDraft = useAppStore((s) => s.setFriendDraft);
  const existing = useAppStore((s) => s.destination);
  const myPosition = useAppStore((s) => s.myPosition);
  const setDestination = useAppStore((s) => s.setDestination);

  const boxRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const ringRef = useRef<L.Circle | null>(null);
  const [center, setCenter] = useState<L.LatLng | null>(null);
  const [me, setMe] = useState<{ lat: number; lng: number } | null>(myPosition);
  const [alertM, setAlertM] = useState(existing?.alertM ?? 1000);
  const [custom, setCustom] = useState(existing && !PRESETS.includes(existing.alertM) ? String(existing.alertM / 1000) : '');
  const [saving, setSaving] = useState(false);
  const savedPlaces = useAppStore((s) => s.savedPlaces);
  const savePlace = useAppStore((s) => s.savePlace);
  const removePlace = useAppStore((s) => s.removePlace);
  const [naming, setNaming] = useState(false);
  const [placeLabel, setPlaceLabel] = useState('');
  const [editing, setEditing] = useState(false);

  // Map with a fixed pin in the middle: the rider moves the map under it
  useEffect(() => {
    if (!boxRef.current || mapRef.current) return;
    const start = (forMeet ? friendDraft?.meet : bpIndex !== null ? friendDraft?.rows[bpIndex]?.at : existing) ?? myPosition;
    const map = L.map(boxRef.current, {
      center: start ? [start.lat, start.lng] : [20.5937, 78.9629],
      zoom: start ? 14 : 5,
      zoomControl: false,
    });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap contributors', maxZoom: 19 }).addTo(map);
    map.attributionControl.setPrefix(false);
    if (!forFriends) ringRef.current = L.circle(map.getCenter(), { ...RING_STYLE, radius: alertM, interactive: false }).addTo(map);
    const sync = () => {
      ringRef.current?.setLatLng(map.getCenter());
      setCenter(map.getCenter());
    };
    map.on('move', sync);
    sync();
    mapRef.current = map;
    // The screen slides in, so the first measurement is off: re-measure whenever the box changes
    // size, keeping the same spot under the pin.
    const ro = new ResizeObserver(() => {
      const keep = map.getCenter();
      map.invalidateSize({ pan: false });
      map.setView(keep, map.getZoom(), { animate: false });
      sync();
    });
    ro.observe(boxRef.current);
    const settle = setTimeout(() => { map.invalidateSize({ pan: false }); sync(); }, 450);
    return () => { ro.disconnect(); clearTimeout(settle); map.remove(); mapRef.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { ringRef.current?.setRadius(alertM); }, [alertM]);

  const locate = (fly: boolean) =>
    navigator.geolocation?.getCurrentPosition(
      (p) => {
        const at = { lat: p.coords.latitude, lng: p.coords.longitude };
        setMe(at);
        if (fly) mapRef.current?.flyTo([at.lat, at.lng], 14, { duration: 0.6 });
      },
      () => {},
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  // Know where I am (for "x km from you"); centre on me if nothing was pinned before
  useEffect(() => { locate(!existing && !myPosition); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const fromMe = me && center ? haversineMeters(me.lat, me.lng, center.lat, center.lng) : null;
  // The saved place the pin is sitting on, if any (however the map got there)
  const picked = center ? savedPlaces.find((p) => haversineMeters(p.lat, p.lng, center.lat, center.lng) < 30) ?? null : null;
  const inside = !forFriends && fromMe !== null && fromMe <= alertM;

  const pickCustom = (v: string) => {
    const clean = v.replace(/[^0-9.]/g, '').slice(0, 5);
    setCustom(clean);
    const km = parseFloat(clean);
    if (km >= 0.1 && km <= 100) setAlertM(Math.round(km * 1000));
  };

  const goTo = (p: SavedPlace) => {
    if (editing) return;
    mapRef.current?.flyTo([p.lat, p.lng], 15, { duration: 0.6 });
    setAlertM(p.alertM);
    setCustom(PRESETS.includes(p.alertM) ? '' : String(p.alertM / 1000));
    setNaming(false);
  };

  const keepPlace = () => {
    const name = placeLabel.trim();
    if (!center || name.length < 2) return;
    const place = { id: Date.now().toString(36), label: name, lat: center.lat, lng: center.lng, alertM };
    savePlace(place);
    setNaming(false);
    setPlaceLabel('');
  };

  const save = async () => {
    if (!center || inside || saving) return;
    setSaving(true);
    // A saved place keeps its own name; otherwise look the spot up (offline: no name)
    const name = picked?.label ?? await placeName(center.lat, center.lng).catch(() => null);
    setDestination({ lat: center.lat, lng: center.lng, name, alertM, startM: fromMe, rang: false });
    navigate(fromRide ? '/active-ride' : '/trip', { replace: true });
  };

  // Goes into the sheet's draft; nothing changes for real until Start/Update there
  const saveForFriends = async () => {
    if (!center || saving) return;
    setSaving(true);
    const name = picked?.label ?? await placeName(center.lat, center.lng).catch(() => null);
    const point = { lat: center.lat, lng: center.lng, name };
    const d = useAppStore.getState().friendDraft;
    if (d && forMeet) setFriendDraft({ ...d, meet: point });
    if (d && bpIndex !== null) setFriendDraft({ ...d, rows: d.rows.map((r, j) => (j === bpIndex ? { km: '', at: point } : r)) });
    navigate('/active-ride?sheet=friends', { replace: true });
  };

  return (
    <div className="dst">
      <div className="dst-area">
        <div ref={boxRef} className="dst-map" />
        <div className="dst-pin" aria-hidden="true"><div className="gt-dest"><div className="gt-dest-body" /><div className="gt-dest-dot" /></div></div>
        <button className="gt-icon-btn gt-icon-btn--float dst-locate" onClick={() => locate(true)} aria-label="Go to my location">
          <Icon name="crosshair" size={22} />
        </button>
      </div>

      <div className="dst-top">
        <button className="gt-icon-btn gt-icon-btn--float" onClick={() => navigate(-1)} aria-label="Back"><Icon name="arrow-left" size={20} /></button>
        <div className="dst-hint">{forMeet ? 'Move the map to put the pin where you\u2019ll meet' : bpIndex !== null ? 'Put the pin on a place on their way' : 'Move the map to put the pin on your stop'}</div>
      </div>
      <div className="dst-card">
        {savedPlaces.length > 0 && (
          <>
            <div className="dst-saved-head">
              <span className="gt-label">Saved places</span>
              <button className="dst-edit" onClick={() => setEditing((v) => !v)}>{editing ? 'Done' : 'Edit'}</button>
            </div>
            <div className="dst-saved">
              {savedPlaces.map((p) => (
                <span key={p.id} className={`dst-place ${picked?.id === p.id ? 'dst-place--on' : ''}`}>
                  <button className="dst-place-go" onClick={() => goTo(p)}>
                    <Icon name="bookmark" size={15} weight="fill" /> {p.label}
                  </button>
                  {editing && (
                    <button className="dst-place-x" onClick={() => removePlace(p.id)} aria-label={`Remove ${p.label}`}>
                      <Icon name="x" size={14} />
                    </button>
                  )}
                </span>
              ))}
            </div>
          </>
        )}

        {naming ? (
          <div className="dst-name">
            <input className="gt-input" autoFocus placeholder="Name this place" value={placeLabel} maxLength={24}
              onChange={(e) => setPlaceLabel(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && keepPlace()} aria-label="Place name" />
            <div className="dst-name-row">
              {!placeLabel && ['Home', 'Office', 'Hostel', 'Native place'].map((n) => (
                <button key={n} className="dst-suggest" onClick={() => setPlaceLabel(n)}>{n}</button>
              ))}
              <span style={{ flex: 1 }} />
              <button className="dst-edit" onClick={() => setNaming(false)}>Cancel</button>
              <button className="dst-keep" onClick={keepPlace} disabled={placeLabel.trim().length < 2}>Save</button>
            </div>
          </div>
        ) : (
          <div className="dst-from">
            <Icon name="map-pin" size={18} weight="fill" color="var(--gt-ink)" />
            <span style={{ flex: 1 }}>
              {picked ? picked.label : fromMe === null ? (forMeet ? 'Meeting point' : bpIndex !== null ? 'On their way' : 'Your stop') : `${formatDistance(fromMe)} from you`}
              {picked && fromMe !== null && <span className="dst-from-sub"> · {formatDistance(fromMe)} away</span>}
            </span>
            {picked ? (
              <span className="dst-saved-tag"><Icon name="bookmark" size={15} weight="fill" /> Saved</span>
            ) : (
              <button className="dst-save" onClick={() => { setNaming(true); setEditing(false); }}>
                <Icon name="bookmark" size={16} /> Save
              </button>
            )}
          </div>
        )}
        {forFriends ? (
          <button className="gt-btn gt-btn--primary" style={{ marginTop: 14 }} onClick={saveForFriends} disabled={!center || saving}>
            {saving ? <span className="gt-spinner" /> : <><Icon name="map-pin" size={20} /> {forMeet ? 'Set meeting point' : 'Alert me here'}</>}
          </button>
        ) : (<>
        <div className="gt-label" style={{ margin: '14px 0 8px' }}>Ring when I'm this close</div>
        <div className="dst-chips">
          {PRESETS.map((m) => (
            <button key={m} className={`dst-chip ${alertM === m && !custom ? 'dst-chip--on' : ''}`} onClick={() => { setCustom(''); setAlertM(m); }}>{label(m)}</button>
          ))}
          <label className={`dst-chip dst-chip--custom ${custom ? 'dst-chip--on' : ''}`}>
            <input inputMode="decimal" placeholder="Other" value={custom} onChange={(e) => pickCustom(e.target.value)} aria-label="Custom distance in km" />
            {custom && <span>km</span>}
          </label>
        </div>
        {inside ? (
          <p className="dst-note dst-note--warn">You're already inside this circle. Move the pin or pick a smaller distance.</p>
        ) : (
          <p className="dst-note"><Icon name="lock" size={14} /> Once set, it works without mobile data, even with the phone locked.</p>
        )}
        <button className="gt-btn gt-btn--primary" onClick={save} disabled={!center || inside || saving}>
          {saving ? <span className="gt-spinner" /> : <><Icon name="alarm" size={20} /> Set wake-up alarm</>}
        </button>
        </>)}
      </div>

      <style>{`
        .dst { position: relative; height: 100%; overflow: hidden; background: #EEF1EC; display: flex; flex-direction: column; }
        .dst-area { position: relative; flex: 1; min-height: 0; }
        .dst-map { position: absolute; inset: 0 0 -26px; z-index: 0; }
        /* pin tip sits exactly on the map centre (the map runs 26px under the card's rounded top) */
        .dst-pin { position: absolute; z-index: 5; left: 50%; top: calc(50% + 13px); transform: translate(-50%, -46px); pointer-events: none; }
        .dst-top { position: absolute; z-index: 10; top: calc(var(--safe-top) + 12px); left: 14px; right: 14px; display: flex; gap: 10px; align-items: center; }
        .dst-hint { flex: 1; background: #fff; border-radius: 99px; padding: 12px 16px; font-weight: 600; font-size: 14px; box-shadow: 0 6px 18px rgba(17,32,26,.16); }
        .dst-locate { position: absolute; z-index: 10; right: 14px; bottom: 16px; }
        .dst-card { position: relative; z-index: 10; background: #fff; border-radius: 26px 26px 0 0;
          padding: 20px 20px calc(var(--safe-bottom) + 18px); box-shadow: 0 -10px 30px rgba(17,32,26,.14); }
        .dst-from { display: flex; align-items: center; gap: 8px; font-weight: 700; font-size: 18px; min-height: 40px; }
        .dst-from-sub { font-weight: 600; font-size: 14px; color: var(--gt-mute); }
        .dst-save { display: inline-flex; align-items: center; gap: 5px; padding: 8px 12px; border-radius: 99px; font-weight: 700; font-size: 14px;
          color: var(--gt-em-d); background: var(--gt-em-soft); }
        .dst-save:active { transform: scale(.95); }
        .dst-saved-tag { display: inline-flex; align-items: center; gap: 4px; font-weight: 700; font-size: 13px; color: var(--gt-em-d); }
        .dst-saved-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 8px; }
        .dst-edit { font-weight: 700; font-size: 13.5px; color: var(--gt-mute); padding: 4px 6px; }
        .dst-saved { display: flex; gap: 8px; overflow-x: auto; padding-bottom: 12px; margin: 0 -20px 4px; padding-left: 20px; padding-right: 20px; scrollbar-width: none; }
        .dst-saved::-webkit-scrollbar { display: none; }
        .dst-place { flex-shrink: 0; display: inline-flex; align-items: center; border-radius: 99px; background: #fff; box-shadow: inset 0 0 0 2px var(--gt-line); }
        .dst-place--on { background: var(--gt-ink); box-shadow: none; }
        .dst-place--on .dst-place-go, .dst-place--on .dst-place-x { color: #fff; }
        .dst-place-go { display: inline-flex; align-items: center; gap: 6px; padding: 9px 14px; font-weight: 700; font-size: 14.5px; color: var(--gt-ink); white-space: nowrap; }
        .dst-place-go svg { color: var(--gt-sun-d); }
        .dst-place-x { display: inline-flex; padding: 9px 12px 9px 0; color: var(--gt-warn-d); }
        .dst-name { display: flex; flex-direction: column; gap: 8px; }
        .dst-name-row { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; }
        .dst-suggest { padding: 6px 11px; border-radius: 99px; font-weight: 600; font-size: 13px; background: var(--gt-line); color: var(--gt-ink-2); }
        .dst-keep { padding: 8px 16px; border-radius: 99px; font-weight: 700; font-size: 14px; background: var(--gt-em); color: #fff; }
        .dst-keep:disabled { opacity: .45; }
        .dst-chips { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
        .dst-chip { height: 44px; border-radius: 14px; font-weight: 700; font-size: 15px; background: #fff; color: var(--gt-ink);
          box-shadow: inset 0 0 0 2px var(--gt-line), 0 3px 0 var(--gt-line); display: flex; align-items: center; justify-content: center; gap: 4px; transition: transform .09s; }
        .dst-chip:active { transform: translateY(2px); }
        .dst-chip--on { background: var(--gt-em-soft); color: var(--gt-em-d); box-shadow: inset 0 0 0 2px var(--gt-em), 0 3px 0 var(--gt-em); }
        .dst-chip--custom input { width: 54px; border: 0; background: transparent; font: inherit; color: inherit; text-align: center; outline: none; }
        .dst-chip--custom input::placeholder { color: var(--gt-faint); }
        .dst-note { display: flex; gap: 6px; align-items: center; font-size: 13px; font-weight: 500; color: var(--gt-mute); margin: 12px 2px 14px; }
        .dst-note--warn { color: var(--gt-warn-d); }
      `}</style>
    </div>
  );
}
