import { useEffect, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useAppStore, type SavedPlace } from '../stores/appStore';
import { DEST_ICON, LINE_STYLE, ME_ICON, RING_STYLE, ROAD_STYLE } from '../components/map/MapViewLeaflet';
import { STOPS } from '../services/friendWatch';
import { choosePlace } from '../services/reach';
import { roadRoute, searchPlaces, sortStops, type PlaceHit } from '../services/roadRoute';
import { placeName } from '../services/whereabouts';
import { DistanceSlider } from '../components/ui/DistanceSlider';
import { Icon } from '../components/ui/Icon';
import { haversineMeters, formatDistance } from '../utils/math';

const GRAB_ICON = L.divIcon({ html: '<div class="gt-grab" style="--c:#0FA56E"><i><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 4.5 1.5 8l3 3.5M11.5 4.5l3 3.5-3 3.5M2 8h12"/></svg></i></div>', className: '', iconSize: [48, 48], iconAnchor: [24, 24] });

type Point = { lat: number; lng: number };
/** A pinned spot; the name is known when it came from the search. */
type Pin = Point & { name?: string };

/** The part of the map that isn't behind the search box or the card. */
const PAD = { top: 120, bottom: 60, side: 32 };
/** A circle smaller than this (px) can't be seen or grabbed around the pin. */
const TINY = 40;

const roomIn = (map: L.Map) => {
  const { x, y } = map.getSize();
  return x - 2 * PAD.side >= 80 && y - PAD.top - PAD.bottom >= 80;
};
/** The point on the circle's edge in a direction (0 = right, a quarter turn = up). */
const onEdge = (at: Point, m: number, angle: number) => L.latLng(
  at.lat + (m * Math.sin(angle)) / 111195,
  at.lng + (m * Math.cos(angle)) / (111195 * Math.cos((at.lat * Math.PI) / 180)));

/** Pin a stop anywhere on the map and choose how early to ring. Needs data once, to load the map. */
export function DestinationScreen() {
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const fromRide = params.get('from') === 'ride';
  // ?for=meet: pin where I'll meet friends, into the friend alert's draft
  const forMeet = params.get('for') === 'meet';
  // ?for=place: where the whole ride is going
  const forReach = params.get('for') === 'place';
  const place = useAppStore((s) => (s.place?.roomId === s.activeRoom?.id ? s.place : null));
  const [failed, setFailed] = useState(false);
  const forFriends = forMeet || forReach;
  const friendDraft = useAppStore((s) => s.friendDraft);
  const setFriendDraft = useAppStore((s) => s.setFriendDraft);
  const existing = useAppStore((s) => s.destination);
  const myPosition = useAppStore((s) => s.myPosition);
  const setDestination = useAppStore((s) => s.setDestination);

  const boxRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const pinRef = useRef<L.Marker | null>(null);
  const ringRef = useRef<L.Circle | null>(null);
  const grabRef = useRef<L.Marker | null>(null);
  const dragging = useRef(false);   // the pin or the handle is under a finger
  const grabAngle = useRef(0);      // which side of the circle the handle is on
  const grabGap = useRef(0);        // metres from the handle to the circle's edge, when the edge is off the screen
  const showLater = useRef(false);  // the map had no room to show the circle yet
  const slideTimer = useRef<ReturnType<typeof setTimeout>>();
  const meRef = useRef<{ dot: L.Marker; line: L.Polyline } | null>(null);
  // Nothing pinned yet: wait for a tap or a search
  const [pin, setPin] = useState<Pin | null>(() => {
    const at = forMeet ? friendDraft?.meet : forReach ? place : existing;
    return at ? { lat: at.lat, lng: at.lng, name: at.name ?? undefined } : null;
  });
  const [me, setMe] = useState<Point | null>(myPosition);
  const [alertM, setAlertM] = useState(existing?.alertM ?? 1000);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<PlaceHit[] | 'offline' | null>(null);
  // For the map's own event handlers, which outlive a render
  const now = useRef({ pin, alertM });
  now.current = { pin, alertM };
  const [saving, setSaving] = useState(false);
  const savedPlaces = useAppStore((s) => s.savedPlaces);
  const savePlace = useAppStore((s) => s.savePlace);
  const removePlace = useAppStore((s) => s.removePlace);
  const [naming, setNaming] = useState(false);
  const [placeLabel, setPlaceLabel] = useState('');
  const [editing, setEditing] = useState(false);

  /**
   * Puts the handle on the circle, on a side that's on screen. With no side to put it on (zoomed far
   * in, or so far out that the circle is a speck) it goes beside the pin and sizes the circle from there.
   */
  const placeGrab = () => {
    const map = mapRef.current, grab = grabRef.current, { pin: at, alertM: m } = now.current;
    if (!map || !grab || dragging.current) return;
    if (at) {
      const c = map.latLngToContainerPoint(at), size = map.getSize();
      const edge = c.distanceTo(map.latLngToContainerPoint(onEdge(at, m, 0)));
      for (const r of edge < TINY ? [48] : [edge, 110]) {
        for (let i = 0; i < 24; i++) {
          // 0, +15°, -15°, +30°, … from where it was
          const angle = grabAngle.current + (Math.ceil(i / 2) * (i % 2 ? 1 : -1) * Math.PI) / 12;
          const x = c.x + r * Math.cos(angle), y = c.y - r * Math.sin(angle);
          const onPin = Math.abs(x - c.x) < 40 && c.y - y > 0 && c.y - y < 66;
          if (onPin || x < PAD.side || x > size.x - PAD.side || y < PAD.top || y > size.y - PAD.bottom) continue;
          const spot = r === edge ? onEdge(at, m, angle) : map.containerPointToLatLng([x, y]);
          grabAngle.current = angle;
          grabGap.current = r === edge ? 0 : m - map.distance(at, spot);
          grab.setLatLng(spot).addTo(map);
          return;
        }
      }
    }
    grab.remove();   // the pin itself is off the screen
  };

  /** Moves the view only if the circle is partly off the screen or too tiny to see. */
  const showCircle = () => {
    const map = mapRef.current, { pin: at, alertM: m } = now.current;
    if (!map || !at || forFriends) return;
    showLater.current = !roomIn(map);
    if (showLater.current) return;
    const size = map.getSize();
    const tiny = map.latLngToContainerPoint(at).distanceTo(map.latLngToContainerPoint(onEdge(at, m, 0))) < TINY;
    const whole = [0, 1, 2, 3].map((q) => map.latLngToContainerPoint(onEdge(at, m, (q * Math.PI) / 2)))
      .every((p) => p.x >= 8 && p.x <= size.x - 8 && p.y >= PAD.top - 24 && p.y <= size.y - PAD.bottom + 24);
    if (whole && !tiny) return;
    map.fitBounds(L.latLng(at).toBounds(m * 2), {
      paddingTopLeft: [PAD.side, PAD.top], paddingBottomRight: [PAD.side, PAD.bottom],
      maxZoom: tiny ? 17 : map.getZoom(), animate: false,
    });
  };

  // The map: tap to put the pin, or drag the pin
  useEffect(() => {
    if (!boxRef.current || mapRef.current) return;
    const start = pin ?? myPosition;
    const map = L.map(boxRef.current, {
      center: start ? [start.lat, start.lng] : [20.5937, 78.9629],
      zoom: start ? 14 : 5,
      zoomControl: false,
      // Canvas: Android WebView sometimes shows SVG shapes stretched after a zoom animation.
      // Drawn a whole screen past the edges, so the circle and line stay during a long drag.
      preferCanvas: true,
      renderer: L.canvas({ padding: 1 }),
    });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap contributors', maxZoom: 19 }).addTo(map);
    map.attributionControl.setPrefix(false);
    mapRef.current = map;

    // A tap puts the pin there, but the two taps of a double-tap zoom don't
    let tap: ReturnType<typeof setTimeout> | undefined, lastTap = 0;
    map.on('click', (e: L.LeafletMouseEvent) => {
      clearTimeout(tap);
      const t = Date.now(), double = t - lastTap < 300;
      lastTap = t;
      if (!double) tap = setTimeout(() => { setPin({ lat: e.latlng.lat, lng: e.latlng.lng }); setQuery(''); }, 300);
    });
    map.on('moveend', placeGrab);

    // The click handlers only keep a tap on the pin or the handle from reaching the map
    const marker = pinRef.current = L.marker(map.getCenter(), { icon: DEST_ICON, draggable: true, autoPan: true, keyboard: false, zIndexOffset: 1000 })
      .on('click', () => {})
      .on('dragstart', () => { dragging.current = true; clearTimeout(tap); grabRef.current?.remove(); })
      .on('drag', () => { const at = marker.getLatLng(); setPin({ lat: at.lat, lng: at.lng }); })
      .on('dragend', () => { dragging.current = false; placeGrab(); });
    if (!forFriends) {
      const grab = grabRef.current = L.marker(map.getCenter(), { icon: GRAB_ICON, draggable: true, keyboard: false, zIndexOffset: 2000 })
        .on('click', () => {})
        .on('dragstart', () => { dragging.current = true; clearTimeout(tap); })
        .on('drag', () => {
          const at = now.current.pin;
          if (!at) return;
          const c = map.latLngToContainerPoint(at), to = map.latLngToContainerPoint(grab.getLatLng());
          grabAngle.current = Math.atan2(c.y - to.y, to.x - c.x);
          const m = Math.min(100000, Math.max(100, Math.round((map.distance(at, grab.getLatLng()) + grabGap.current) / 50) * 50));
          now.current = { pin: at, alertM: m };
          setAlertM(m);
        })
        .on('dragend', () => { dragging.current = false; showCircle(); placeGrab(); });
    }

    // The screen slides in and the keyboard comes and goes: re-measure whenever the box changes
    // size, keeping the same spot in the middle.
    showLater.current = true;
    const measure = () => {
      const keep = map.getCenter();
      map.invalidateSize({ pan: false });
      map.setView(keep, map.getZoom(), { animate: false });
      if (showLater.current) showCircle();
      placeGrab();
    };
    const ro = new ResizeObserver(measure);
    ro.observe(boxRef.current);
    const settle = setTimeout(measure, 450);
    return () => {
      ro.disconnect();
      [settle, tap, slideTimer.current].forEach(clearTimeout);
      map.remove();
      mapRef.current = pinRef.current = ringRef.current = grabRef.current = meRef.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Draw the pin, and the circle where the alarm rings
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !pin) return;
    if (!dragging.current) pinRef.current?.setLatLng(pin);
    pinRef.current?.addTo(map);
    if (forFriends) return;
    ringRef.current ??= L.circle(pin, { ...RING_STYLE, radius: alertM, interactive: false }).addTo(map);
    ringRef.current.setLatLng(pin).setRadius(alertM);
    placeGrab();
  }, [pin, alertM]); // eslint-disable-line react-hooks/exhaustive-deps

  // Find a place by name while typing
  useEffect(() => {
    setHits(null);
    const q = query.trim();
    if (q.length < 3) return;
    let stale = false;
    const t = setTimeout(() => {
      searchPlaces(q, me ?? pin).then((found) => { if (!stale) setHits(found); }, () => { if (!stale) setHits('offline'); });
    }, 350);
    return () => { stale = true; clearTimeout(t); };
  }, [query]); // eslint-disable-line react-hooks/exhaustive-deps

  // Me, and the road from me to the pin (dotted and straight until it's found, or without internet)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !me) return;
    meRef.current ??= {
      dot: L.marker(me, { icon: ME_ICON, keyboard: false, interactive: false }).addTo(map),
      line: L.polyline([], { ...LINE_STYLE, interactive: false }).addTo(map),
    };
    meRef.current.dot.setLatLng(me);
    const { line } = meRef.current;
    line.setLatLngs(pin ? [me, pin] : []).setStyle(LINE_STYLE);
    if (!pin) return;
    let stale = false;
    const t = setTimeout(() => {   // once the pin rests, not at every step of a drag
      roadRoute([me, pin]).then((road) => { if (road && !stale) line.setLatLngs(road).setStyle({ dashArray: undefined, ...ROAD_STYLE }); });
    }, 400);
    return () => { stale = true; clearTimeout(t); };
  }, [me, pin]);

  /** `asked`: the button; otherwise it's the first look, which must not pull the map off a pin. */
  const locate = (asked: boolean) =>
    navigator.geolocation?.getCurrentPosition(
      (p) => {
        const at = { lat: p.coords.latitude, lng: p.coords.longitude };
        setMe(at);
        const map = mapRef.current;
        if (map && (asked || (!myPosition && !now.current.pin))) map.flyTo(at, Math.max(map.getZoom(), 14), { duration: 0.6 });
      },
      () => {},
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
    );
  // Know where I am (for "x km from you"); centre on me if nothing is pinned
  useEffect(() => { locate(false); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const fromMe = me && pin ? haversineMeters(me.lat, me.lng, pin.lat, pin.lng) : null;
  // The saved place the pin is sitting on, if any (however it got there)
  const picked = pin ? savedPlaces.find((p) => haversineMeters(p.lat, p.lng, pin.lat, pin.lng) < 30) ?? null : null;
  const known = picked?.label ?? pin?.name;
  const inside = !forFriends && fromMe !== null && fromMe <= alertM;

  /** Puts the pin on a found or saved place and shows it. */
  const goTo = (at: Pin, m = alertM) => {
    const next: Pin = { lat: at.lat, lng: at.lng, name: at.name };
    setPin(next);
    setAlertM(m);
    setNaming(false);
    now.current = { pin: next, alertM: m };
    mapRef.current?.setView(next, Math.max(mapRef.current.getZoom(), 15), { animate: false });
    showCircle();
  };

  const choose = (hit: PlaceHit) => {
    (document.activeElement as HTMLElement | null)?.blur();   // put the keyboard away
    setQuery('');
    goTo(hit);
  };

  const slide = (m: number) => {
    setAlertM(m);
    clearTimeout(slideTimer.current);
    slideTimer.current = setTimeout(showCircle, 400);   // once the finger rests, not on every step
  };

  const keepPlace = () => {
    const name = placeLabel.trim();
    if (!pin || name.length < 2) return;
    const place = { id: Date.now().toString(36), label: name, lat: pin.lat, lng: pin.lng, alertM };
    savePlace(place);
    setNaming(false);
    setPlaceLabel('');
  };

  const save = async () => {
    if (!pin || inside || saving) return;
    setSaving(true);
    // A saved or searched place keeps its own name; otherwise look the spot up (offline: no name)
    const name = known ?? await placeName(pin.lat, pin.lng).catch(() => null);
    setDestination({ lat: pin.lat, lng: pin.lng, name, alertM, startM: fromMe, rang: false });
    navigate(fromRide ? '/active-ride' : '/trip', { replace: true });
  };

  // Goes into the sheet's draft; nothing changes for real until Start/Update there
  const saveForFriends = async () => {
    if (!pin || saving) return;
    setSaving(true);
    const name = known ?? await placeName(pin.lat, pin.lng).catch(() => null);
    const point = { lat: pin.lat, lng: pin.lng, name };
    if (forReach) {
      const ok = await choosePlace(point);
      setSaving(false);
      setFailed(!ok);
      if (ok) navigate('/active-ride', { replace: true });
      return;
    }
    const d = useAppStore.getState().friendDraft;
    if (d) {
      // Another meeting point, another road: drop the drawn one and put the stops back in order
      const pinned = d.rows.flatMap((r) => (r.at ? [{ lat: r.at.lat, lng: r.at.lng, row: r }] : []));
      const friend = useAppStore.getState().groupState?.members.find((m) => m.userId === d.friendIds[0]);
      const sorted = friend ? sortStops(friend, pinned, point) : pinned;
      setFriendDraft({ ...d, meet: point, line: undefined, rows: d.rows.map((r) => (r.at ? sorted.shift()!.row : r)) });
    }
    navigate('/active-ride?sheet=friends', { replace: true });
  };

  return (
    <div className="dst">
      <div className="dst-area">
        <div ref={boxRef} className="dst-map" />
        <button className="gt-icon-btn gt-icon-btn--float dst-locate" onClick={() => locate(true)} aria-label="Go to my location">
          <Icon name="crosshair" size={22} />
        </button>
      </div>

      <div className="dst-top">
        <button className="gt-icon-btn gt-icon-btn--float" onClick={() => navigate(-1)} aria-label="Back"><Icon name="arrow-left" size={20} /></button>
        <div className="dst-find">
          <Icon name="search" size={18} color="var(--gt-mute)" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} enterKeyHint="search" autoComplete="off"
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            placeholder={forMeet ? 'Search where you\u2019ll meet' : forReach ? 'Search where you\u2019re going' : 'Search your stop'} aria-label="Search for a place" />
          {query && <button className="dst-find-x" onClick={() => setQuery('')} aria-label="Clear search"><Icon name="x" size={18} /></button>}
        </div>
        {hits && (
          <div className="dst-hits" aria-live="polite">
            {hits === 'offline' ? <p>Can't search right now. Check your internet, or tap the map.</p>
              : hits.length === 0 ? <p>Nothing found. Try another name, or tap the map.</p>
              : hits.map((h) => (
                <button key={`${h.lat},${h.lng},${h.name}`} onClick={() => choose(h)}><b>{h.name}</b>{h.area && <span>{h.area}</span>}</button>
              ))}
          </div>
        )}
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
                  <button className="dst-place-go" onClick={() => !editing && goTo({ lat: p.lat, lng: p.lng, name: p.label }, p.alertM)}>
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
              {!pin ? 'Tap the map to put the pin' : known ?? (fromMe !== null ? `${formatDistance(fromMe)} from you` : forMeet ? 'Meeting point' : forReach ? 'Your place' : 'Your stop')}
              {known && fromMe !== null && <span className="dst-from-sub"> · {formatDistance(fromMe)} away</span>}
            </span>
            {picked ? (
              <span className="dst-saved-tag"><Icon name="bookmark" size={15} weight="fill" /> Saved</span>
            ) : pin && (
              <button className="dst-save" onClick={() => { setNaming(true); setEditing(false); }}>
                <Icon name="bookmark" size={16} /> Save
              </button>
            )}
          </div>
        )}
        {failed && <p className="dst-note dst-note--warn">Couldn't tell your friends. Check your internet and try again.</p>}
        {forFriends ? (
          <button className="gt-btn gt-btn--primary" style={{ marginTop: 14 }} onClick={saveForFriends} disabled={!pin || saving}>
            {saving ? <span className="gt-spinner" /> : <><Icon name="map-pin" size={20} /> {forMeet ? 'Done' : 'We\u2019re going here'}</>}
          </button>
        ) : (<>
        <div className="dst-ring"><span className="gt-label">Rings when I enter the circle</span><b>{formatDistance(alertM)}</b></div>
        <DistanceSlider m={alertM} near="Stop" label="Alarm distance" onSlide={(stop) => slide(STOPS[stop])} />
        {inside ? (
          <p className="dst-note dst-note--warn">You're already inside this circle. Move the pin or pick a smaller distance.</p>
        ) : (
          <p className="dst-note"><Icon name="lock" size={14} /> Once set, it works without mobile data, even with the phone locked.</p>
        )}
        <button className="gt-btn gt-btn--primary" onClick={save} disabled={!pin || inside || saving}>
          {saving ? <span className="gt-spinner" /> : <><Icon name="alarm" size={20} /> Set wake-up alarm</>}
        </button>
        </>)}
      </div>

      <style>{`
        .dst { position: relative; height: 100%; overflow: hidden; background: #EEF1EC; display: flex; flex-direction: column; }
        .dst-area { position: relative; flex: 1; min-height: 0; }
        .dst-map { position: absolute; inset: 0 0 -26px; z-index: 0; }
        .dst-top { position: absolute; z-index: 20; top: calc(var(--safe-top) + 12px); left: 14px; right: 14px; display: flex; gap: 10px; align-items: center; }
        .dst-find { flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px; height: 46px; padding: 0 6px 0 16px; background: #fff; border-radius: 99px; box-shadow: 0 6px 18px rgba(17,32,26,.16); }
        .dst-find input { flex: 1; min-width: 0; height: 100%; border: none; outline: none; background: none; font-weight: 600; font-size: 15px; }
        .dst-find input::placeholder { color: var(--gt-mute); }
        .dst-find-x { display: grid; place-items: center; width: 36px; height: 36px; color: var(--gt-mute); }
        .dst-hits { position: absolute; top: 54px; left: 0; right: 0; max-height: min(320px, 55vh); overflow-y: auto; background: #fff; border-radius: 18px; box-shadow: 0 10px 28px rgba(17,32,26,.22); }
        .dst-hits button { display: block; width: 100%; padding: 12px 16px; text-align: left; }
        .dst-hits button + button { border-top: 1px solid var(--gt-line); }
        .dst-hits b { display: block; font-weight: 700; font-size: 15px; }
        .dst-hits span { font-size: 13px; color: var(--gt-mute); }
        .dst-hits p { padding: 14px 16px; font-weight: 600; font-size: 14px; color: var(--gt-ink-2); }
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
        .dst-ring { display: flex; justify-content: space-between; align-items: center; margin-top: 14px; }
        .dst-ring b { font-size: 18px; font-weight: 800; color: var(--gt-em-d); }
        .dst-note { display: flex; gap: 6px; align-items: center; font-size: 13px; font-weight: 500; color: var(--gt-mute); margin: 12px 2px 14px; }
        .dst-note--warn { color: var(--gt-warn-d); }
      `}</style>
    </div>
  );
}
