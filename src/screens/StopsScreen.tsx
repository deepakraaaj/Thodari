import { Fragment, useEffect, useRef, useState, type CSSProperties } from 'react';
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useAppStore, type FriendDraft, type MeetPoint } from '../stores/appStore';
import { DEST_ICON, LINE_STYLE, ME_ICON, RING_STYLE, ROAD_STYLE, stopIcon, TONE_LOOK } from '../components/map/MapViewLeaflet';
import { fenceOf, MAX_FENCE_M, MAX_STOPS, MIN_FENCE_M, PLACE_RADIUS_M, setRowDistance, STOPS, toneFor } from '../services/friendWatch';
import { roadRoute, searchPlaces, sortStops, type LatLng, type PlaceHit } from '../services/roadRoute';
import { placeName } from '../services/whereabouts';
import { DistanceSlider } from '../components/ui/DistanceSlider';
import { Icon } from '../components/ui/Icon';
import { initials } from '../components/ui/kit';
import { haversineMeters, formatDistance } from '../utils/math';
import type { MemberLocation } from '../types';

const metres = (a: LatLng, b: LatLng) => haversineMeters(a.lat, a.lng, b.lat, b.lng);

/** This close to the meeting point, where they are doesn't show which way they'll come. */
const BESIDE_M = 500;
const wayKnown = (friend: LatLng | null, end: LatLng | null) => !!end && !(friend && metres(friend, end) <= BESIDE_M);

/**
 * Alerts in the order they'll be reached: stops along the way, any distance alerts slotted in
 * between them, the last distance (the loud alarm) at the end. Without the friend's position, or
 * once they've passed some stops, the stop furthest from the end is taken as the first. Kept as
 * given when there's no telling which way they'll come.
 */
export function orderRows<R extends { m: string; at?: MeetPoint }>(rows: R[], friend: MemberLocation | null, end: LatLng | null): R[] {
  if (!end || !wayKnown(friend, end) || !rows.length || rows[rows.length - 1].at) return rows;
  const stops = rows.flatMap((row) => (row.at ? [{ lat: row.at.lat, lng: row.at.lng, row }] : []));
  if (!stops.length) return rows;
  const passedSome = !!friend && (useAppStore.getState().friendWatch?.fired[friend.userId] ?? 0) > 0;
  const start = friend && !passedSome ? friend : stops.reduce((far, s) => (metres(s, end) > metres(far, end) ? s : far));
  const distances = rows.filter((r) => !r.at);
  const alarm = distances.pop()!;
  const out: R[] = [];
  for (const s of sortStops(start, stops, end)) {
    while (distances.length && metres(s, end) < Number(distances[0].m)) out.push(distances.shift()!);
    out.push(s.row);
  }
  return [...out, ...distances, alarm];
}

/** The alerts running in this ride as a draft to change, in travel order. null = none running. */
export function draftFromWatch(): FriendDraft | null {
  const { friendWatch: watch, activeRoom, meetPoint: meet, myPosition, groupState, user } = useAppStore.getState();
  if (!watch || watch.roomId !== activeRoom?.id) return null;
  let rows: FriendDraft['rows'] = watch.breakpoints.map((b) => (b.at ? { m: b.m ? String(b.m) : '', at: b.at } : { m: String(b.m) }));
  // The loud alarm is a distance from the end; older alerts could end on a pinned place
  if (rows[rows.length - 1]?.at) {
    const near = rows.filter((r) => !r.at).pop();
    const alarm = near && Number(near.m) <= 500 ? near : { m: '500' };
    rows = [...rows.filter((r) => r !== alarm), alarm];
  }
  const friend = groupState?.members.find((m) => m.userId !== user?.id && watch.friendIds.includes(m.userId)) ?? null;
  // A road line comes only from this screen, already in order: don't guess again now they're on their way
  const ordered = watch.line ? rows : orderRows(rows, friend, meet ?? myPosition);
  return { friendIds: watch.friendIds, meet, rows: ordered, line: ordered.every((r, i) => r === rows[i]) ? watch.line : undefined };
}

/** `own`: the name was chosen (search, saved place), not looked up from where the pin is. */
interface Stop extends MeetPoint { id: number; own: boolean }
interface Row { m: string; at?: Stop }

let lastId = 0;
const newStop = (at: MeetPoint, own: boolean): Stop => ({ lat: at.lat, lng: at.lng, name: at.name, id: ++lastId, own });

const rowsFrom = (draft: FriendDraft): Row[] => draft.rows.map((r) => (r.at ? { m: r.m, at: newStop(r.at, true) } : { m: r.m }));

const friendIcon = (name: string, color: string) => L.divIcon({
  html: `<div class="gt-pin"><div class="gt-pin-body" style="background:${color}"></div><div class="gt-pin-text">${initials(name)}</div></div>`,
  className: '', iconSize: [44, 52], iconAnchor: [22, 50],
});

const HANDLE_ICON = (color: string) => L.divIcon({
  html: `<div class="gt-grab" style="--c:${color}"><i><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 4.5 1.5 8l3 3.5M11.5 4.5l3 3.5-3 3.5M2 8h12"/></svg></i></div>`,
  className: '', iconSize: [48, 48], iconAnchor: [24, 24],
});

/** Stops on a friend's way: a chime at each, the loud alarm near the end. Edits the friend alert draft. ?i=N (from the ride map): change running alert N. */
export function StopsScreen() {
  const room = useAppStore((s) => s.activeRoom);
  const [params] = useSearchParams();
  const picked = params.has('i') ? Number(params.get('i')) : null;
  const [draft] = useState(() => {
    const stored = useAppStore.getState().friendDraft;
    // N counts the running alerts, not choices left over from an earlier visit
    return picked !== null ? draftFromWatch() ?? stored : stored ?? draftFromWatch();
  });
  const [at] = useState(() => (picked === null ? undefined : useAppStore.getState().friendWatch?.breakpoints[picked]?.at));
  return room && draft ? <Stops draft={draft} picked={at} /> : <Navigate to="/active-ride" replace />;
}

function Stops({ draft, picked }: { draft: FriendDraft; picked?: MeetPoint }) {
  const navigate = useNavigate();
  const me = useAppStore((s) => s.user?.id);
  const friend = useAppStore((s) => s.groupState?.members.find((m) => m.userId !== me && draft.friendIds.includes(m.userId)) ?? null);
  const myPosition = useAppStore((s) => s.myPosition);
  const savedPlaces = useAppStore((s) => s.savedPlaces);
  const setFriendDraft = useAppStore((s) => s.setFriendDraft);

  // Meeting where I am: the first position known here, so the road isn't asked for again at every step
  const [here, setHere] = useState<LatLng | null>(myPosition);
  useEffect(() => { if (!here && myPosition) setHere(myPosition); }, [here, myPosition]);
  const end: LatLng | null = draft.meet ?? here;

  const [rows, setRows] = useState(() => rowsFrom(draft));
  const [sel, setSel] = useState(() => (picked && rows.find((r) => r.at && metres(r.at, picked) < 1)?.at?.id) ?? null);   // the stop whose fence is being sized
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const rowsRef = useRef(rows);      // the latest rows, also for answers that arrive later
  const names = useRef<Promise<void>[]>([]);
  const put = (next: Row[]) => { rowsRef.current = next; setRows(next); };
  const reorder = (next: Row[]) => put(orderRows(next, friend, end));

  const stops = rows.flatMap((r, i) => (r.at ? [{ ...r.at, m: fenceOf(r), color: TONE_LOOK[toneFor(i, rows.length)].color }] : []));
  const stopsKey = stops.map((s) => `${s.id}:${s.lat},${s.lng}:${s.color}`).join('|');
  const alarmM = Number(rows[rows.length - 1].m);
  const way: LatLng[] = [...(friend ? [friend] : []), ...stops, ...(end ? [end] : [])].map(({ lat, lng }) => ({ lat, lng }));

  const boxRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const touched = useRef(false);     // moved the map themselves: leave it where they put it
  const opened = useRef(false);
  const want = useRef<'way' | 'fence' | null>(null);   // what to frame once there's room for it
  const selected = stops.find((s) => s.id === sel) ?? null;

  // ── Stops ──────────────────────────────────────────────────────────────────

  const nameIt = ({ id, lat, lng }: Stop) => {
    names.current.push(placeName(lat, lng).catch(() => null).then((name) => {
      if (name) put(rowsRef.current.map((r) => (r.at?.id === id && r.at.lat === lat && r.at.lng === lng ? { ...r, at: { ...r.at, name } } : r)));
    }));
  };

  const add = (at: MeetPoint, own: boolean) => {
    const all = rowsRef.current;
    if (own && all.some((r) => r.at && metres(r.at, at) < 30)) { setNote(`${at.name} is already a stop.`); return; }
    // The loud alarm counts as one of them
    if (all.length >= MAX_STOPS) { setNote(`That's the most alerts you can have (${MAX_STOPS}). Remove one to add another.`); return; }
    setNote('');
    const stop = newStop(at, own);
    setSel(null);
    if (own) want.current = 'way';
    reorder([...all.slice(0, -1), { m: '', at: stop }, all[all.length - 1]]);
    if (!own) nameIt(stop);
  };

  const move = (id: number, to: LatLng) => {
    const was = rowsRef.current.find((r) => r.at?.id === id)?.at;
    if (!was) return;
    // Nudging "BSR Mall" onto its gate keeps its name; dropped somewhere else, it's another place
    const own = was.own && metres(was, to) <= PLACE_RADIUS_M;
    const stop: Stop = { id, lat: to.lat, lng: to.lng, own, name: own ? was.name : null };
    reorder(rowsRef.current.map((r) => (r.at?.id === id ? { m: r.m, at: stop } : r)));
    if (!stop.name) nameIt(stop);
  };

  const remove = (row: Row) => { setNote(''); reorder(rowsRef.current.filter((r) => r !== row)); };

  /** The other way round; distance alerts stay where they are. */
  const reverse = () => {
    const back = rowsRef.current.filter((r) => r.at).reverse();
    put(rowsRef.current.map((r) => (r.at ? back.shift()! : r)));
  };

  // On opening, and when their position (or mine) arrives after the first stops. A draft with its road is in order already.
  const [asOpened] = useState(rows);
  useEffect(() => { if (!draft.line || rowsRef.current !== asOpened) reorder(rowsRef.current); }, [!!friend, !!end]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Map ────────────────────────────────────────────────────────────────────

  const [near, setNear] = useState(false);   // brought close to one stop: offer the way back
  /** The part of the map not under the search box or the card. */
  const room = (map: L.Map) => {
    const { x, y } = map.getSize();
    return { x, y, top: topRef.current?.getBoundingClientRect().bottom ?? 90, bottom: 40 };
  };
  /** Is there room to fit something? Not yet (keyboard open, screen still settling): fitting into nothing freezes Leaflet, so a resize retries. */
  const hasRoom = (map: L.Map, what: 'way' | 'fence', top: number) => {
    map.invalidateSize({ pan: false });
    const { x, y, bottom } = room(map);
    want.current = x < 200 || y - top - bottom < 60 ? what : null;
    return !want.current;
  };
  const showWay = () => {
    const map = mapRef.current;
    want.current = null;
    if (!map || !way.length) return;
    const { bottom, ...r } = room(map), top = r.top + 56;   // pins stand above their point
    if (!hasRoom(map, 'way', top)) return;
    map.fitBounds(L.latLngBounds(way), { paddingTopLeft: [40, top], paddingBottomRight: [40, bottom], maxZoom: 15, animate: false });
    setNear(false);
  };

  // ── Fences ─────────────────────────────────────────────────────────────────

  const layers = useRef(new Map<number, { pin: L.Marker; circle: L.Circle }>());
  const handle = useRef<L.Marker | null>(null);
  const grabbing = useRef(false);
  const flying = useRef(false);
  const angle = useRef(0);   // which side of the circle the handle was left on

  /** Puts the handle on the circle's edge, on a side that can be seen and clear of the pin when the circle is tiny. */
  const placeHandle = () => {
    const map = mapRef.current;
    if (!map || !handle.current || !selected) return;
    handle.current.setOpacity(flying.current ? 0 : 1);   // its place is only known once the map has arrived
    if (grabbing.current || flying.current) return;
    const at = layers.current.get(selected.id)?.pin.getLatLng() ?? L.latLng(selected);
    const c = map.latLngToContainerPoint(at);
    const east = map.latLngToContainerPoint([at.lat, at.lng + selected.m / (111195 * Math.cos((at.lat * Math.PI) / 180))]);
    const far = Math.max(48, east.x - c.x);
    const { x, y, top, bottom } = room(map);
    const seen = (p: L.Point) => p.x > 26 && p.x < x - 26 && p.y > top + 26 && p.y < y - bottom - 12
      && !(p.x > x - 90 && p.y > y - 120);   // under the round button
    const spots = Array.from({ length: 48 }, (_, k) => angle.current + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 24))
      .map((a) => L.point(c.x + far * Math.cos(a), c.y - far * Math.sin(a)));
    handle.current.setLatLng(map.containerPointToLatLng(spots.find(seen) ?? spots[0]));
  };

  const resize = (m: number) => {
    const size = String(Math.min(MAX_FENCE_M, Math.max(MIN_FENCE_M, Math.round(m / 50) * 50)));
    put(rowsRef.current.map((r) => (r.at && r.at.id === sel ? { ...r, m: size } : r)));
  };

  /** The circle's size on screen, and whether all of it can be seen. */
  const onScreen = (map: L.Map, stop: LatLng & { m: number }) => {
    const b = L.latLng(stop).toBounds(stop.m * 2);
    const a = map.latLngToContainerPoint(b.getNorthWest()), z = map.latLngToContainerPoint(b.getSouthEast());
    const { x, y, top, bottom } = room(map);
    // Not from a and z: rounded to whole pixels, a small circle would measure 0
    const radius = (map.project(b.getSouthEast()).x - map.project(b.getNorthWest()).x) / 2;
    return { radius, whole: a.x >= 0 && z.x <= x && a.y >= top && z.y <= y - bottom + 14 };
  };

  /** Finger lifted: zoom out only if the circle no longer fits. */
  const settleFence = () => {
    const map = mapRef.current;
    if (!map || !selected) return;
    if (!onScreen(map, selected).whole) {
      const { bottom, ...r } = room(map), top = r.top + 16;
      if (hasRoom(map, 'fence', top)) {
        map.fitBounds(L.latLng(selected).toBounds(selected.m * 2), { paddingTopLeft: [40, top], paddingBottomRight: [40, bottom], maxZoom: map.getZoom(), animate: false });
      }
    }
    placeHandle();
  };

  /** Close enough to size a stop's circle by finger: about half the free width. Stays put if it already is. */
  const showFence = (stop: LatLng & { m: number }, glide: boolean) => {
    const map = mapRef.current;
    if (!map || !hasRoom(map, 'fence', room(map).top)) return;
    const { radius, whole } = onScreen(map, stop);
    if (whole && radius >= 60) return;
    const { x, y, top, bottom } = room(map);
    const ideal = map.getZoom() + Math.log2(x / 4 / radius);
    // Whole zoom steps only: the nearest one, or the one below if that wouldn't fit
    const fits = (z: number) => radius * 2 ** (z - map.getZoom()) * 2 <= Math.min(x, y - top - bottom) - 8;
    const zoom = Math.min(19, fits(Math.round(ideal)) ? Math.round(ideal) : Math.floor(ideal));
    const centre = map.unproject(map.project(stop, zoom).add([0, (y - top - bottom) / 2 + bottom - y / 2]), zoom);
    setNear(true);
    if (!glide || matchMedia('(prefers-reduced-motion: reduce)').matches) { map.setView(centre, zoom, { animate: false }); return; }
    flying.current = true;
    map.getContainer().style.pointerEvents = 'none';   // a touch would stop it halfway
    map.flyTo(centre, zoom, { duration: 0.4 });
    clearTimeout(landing.current);
    landing.current = setTimeout(() => on.current.land(), 700);   // in case it never says it arrived
  };
  const landing = useRef<ReturnType<typeof setTimeout>>();
  const land = () => {
    if (flying.current && mapRef.current) mapRef.current.getContainer().style.pointerEvents = '';
    flying.current = false;
    placeHandle();
  };

  const select = (id: number) => {
    setNote('');
    setSel(id);
    const stop = stops.find((s) => s.id === id);
    if (stop) showFence(stop, true);
  };

  const tapMap = (at: LatLng) => {
    if (searching) closeSearch();
    else if (selected) setSel(null);
    else add({ ...at, name: null }, false);
  };
  const latest = { tapMap, move, showWay, showFence, select, resize, settleFence, placeHandle, land, selected };
  const on = useRef(latest);
  on.current = latest;

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const start = way[0];
    const map = L.map(el, {
      center: start ? [start.lat, start.lng] : [20.5937, 78.9629],
      zoom: start ? 12 : 5,
      zoomControl: false,
      preferCanvas: true,   // Android WebView stretches SVG shapes after zooming
    });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { attribution: '© OpenStreetMap contributors', maxZoom: 19 }).addTo(map);
    map.attributionControl.setPrefix(false);
    mapRef.current = map;
    opened.current = false;

    // A tap adds a stop, but a double tap is a zoom: wait to see which it is
    let tap: ReturnType<typeof setTimeout>;
    map.on('click', (e) => {
      clearTimeout(tap);
      const { lat, lng } = e.latlng.wrap();
      tap = setTimeout(() => on.current.tapMap({ lat, lng }), 250);
    });
    map.on('dblclick', () => clearTimeout(tap));
    map.on('moveend', () => on.current.land());   // after a drag or a zoom
    const onTouch = () => { touched.current = true; };
    el.addEventListener('pointerdown', onTouch);

    const retry = () => {
      const { selected: s, showFence, showWay } = on.current;
      if (want.current === 'fence' && s) showFence(s, false);
      else showWay();
    };
    // The screen slides in and the keyboard comes and goes: re-measure, without moving the map
    const measure = () => { map.invalidateSize({ pan: false }); if (want.current) retry(); };
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    const settle = setTimeout(measure, 450);
    return () => {
      clearTimeout(tap);
      clearTimeout(settle);
      clearTimeout(landing.current);
      ro.disconnect();
      el.removeEventListener('pointerdown', onTouch);
      map.remove();
      mapRef.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Start on the whole way; after that it moves only for a stop picked by name (it may be off the screen) or tapped to size its circle
  useEffect(() => {
    if (!selected) { if (!touched.current) showWay(); }
    else if (!opened.current) showFence(selected, false);
    opened.current = true;
  }, [!!friend, !!end]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (want.current === 'way') showWay(); }, [stopsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const all = layers.current;
    stops.forEach((s, i) => {
      const circle = L.circle(s, { ...RING_STYLE, color: s.color, fillColor: s.color, radius: s.m, interactive: false }).addTo(map);
      const pin = L.marker(s, { icon: stopIcon(i + 1, s.color), draggable: true, keyboard: false, zIndexOffset: 1000 })
        .on('click', () => on.current.select(s.id))
        .on('drag', () => { circle.setLatLng(pin.getLatLng()); on.current.placeHandle(); })
        .on('dragend', () => { const { lat, lng } = pin.getLatLng().wrap(); on.current.move(s.id, { lat, lng }); })
        .addTo(map);
      all.set(s.id, { pin, circle });
    });
    return () => { all.forEach((l) => { l.pin.remove(); l.circle.remove(); }); all.clear(); };
  }, [stopsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Sizes, and the selected one standing out. The map itself never moves while resizing.
  const fenceKey = stops.map((s) => s.m).join();
  useEffect(() => {
    for (const s of stops) {
      layers.current.get(s.id)?.circle.setRadius(s.m)
        .setStyle(s.id === sel ? { weight: 3.5, fillOpacity: 0.18 } : { weight: 2, fillOpacity: 0.06 });
    }
  }, [stopsKey, fenceKey, sel]); // eslint-disable-line react-hooks/exhaustive-deps

  // The handle on the selected one's edge
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !selected) return;
    let beyond = 0;   // how far outside the edge it was grabbed (a tiny circle's handle stands off it)
    const at = L.latLng(selected);
    const h = L.marker(at, { icon: HANDLE_ICON(selected.color), draggable: true, keyboard: false, zIndexOffset: 2000 })
      .on('dragstart', () => { grabbing.current = true; beyond = map.distance(at, h.getLatLng()) - on.current.selected!.m; })
      .on('drag', () => {
        const c = map.latLngToContainerPoint(at), p = map.latLngToContainerPoint(h.getLatLng());
        angle.current = Math.atan2(c.y - p.y, p.x - c.x);
        on.current.resize(map.distance(at, h.getLatLng()) - beyond);
      })
      .on('dragend', () => { grabbing.current = false; on.current.settleFence(); })
      .addTo(map);
    handle.current = h;
    return () => { h.remove(); handle.current = null; grabbing.current = false; };
  }, [stopsKey, sel]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { placeHandle(); }, [stopsKey, fenceKey, sel]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !end) return;
    const pin = L.marker(end, { icon: draft.meet ? DEST_ICON : ME_ICON, keyboard: false, interactive: false, zIndexOffset: 400 }).addTo(map);
    return () => { pin.remove(); };
  }, [end?.lat, end?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !friend) return;
    const pin = L.marker(friend, { icon: friendIcon(friend.displayName, friend.avatarColor), keyboard: false, interactive: false, zIndexOffset: 500 }).addTo(map);
    return () => { pin.remove(); };
  }, [friend?.userId, friend?.lat, friend?.lng]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── The road ───────────────────────────────────────────────────────────────

  const [road, setRoad] = useState<{ state: 'finding' | 'none' | 'found'; line: LatLng[] | null }>({ state: 'finding', line: null });
  const [again, setAgain] = useState(0);
  const roadRef = useRef<Promise<LatLng[] | null>>(Promise.resolve(null));
  // Not the friend's every move: the road is asked for when the stops or the ends change
  const wayKey = `${stops.map((s) => `${s.lat},${s.lng}`).join('|')}/${friend?.userId}/${end?.lat},${end?.lng}/${again}`;
  useEffect(() => {
    if (way.length < 2) { roadRef.current = Promise.resolve(null); setRoad({ state: 'found', line: null }); return; }
    let stale = false;
    setRoad({ state: 'finding', line: null });
    roadRef.current = roadRoute(way).catch(() => null);
    roadRef.current.then((line) => { if (!stale) setRoad({ state: line ? 'found' : 'none', line }); });
    return () => { stale = true; };
  }, [wayKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const map = mapRef.current;
    if (!map || way.length < 2) return;
    const line = L.polyline(road.line ?? way, { ...(road.line ? ROAD_STYLE : LINE_STYLE), interactive: false }).addTo(map);
    return () => { line.remove(); };
  }, [wayKey, road.line]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Search ─────────────────────────────────────────────────────────────────

  const inputRef = useRef<HTMLInputElement>(null);
  const [searching, setSearching] = useState(false);
  const [q, setQ] = useState('');
  const [retry, setRetry] = useState(0);
  const [found, setFound] = useState<{ state: 'busy' | 'done' | 'failed'; hits: PlaceHit[] }>({ state: 'busy', hits: [] });
  const text = q.trim();
  useEffect(() => {
    if (text.length < 3) return;
    let stale = false;
    setFound({ state: 'busy', hits: [] });
    const t = setTimeout(() => {
      searchPlaces(text, friend ?? end).then(
        (hits) => { if (!stale) setFound({ state: 'done', hits }); },
        () => { if (!stale) setFound({ state: 'failed', hits: [] }); },
      );
    }, 350);
    return () => { stale = true; clearTimeout(t); };
  }, [text, retry]); // eslint-disable-line react-hooks/exhaustive-deps
  const closeSearch = () => { setSearching(false); setQ(''); inputRef.current?.blur(); };
  const pick = (p: LatLng & { name: string }) => { closeSearch(); add({ lat: p.lat, lng: p.lng, name: p.name }, true); };

  // ── Done ───────────────────────────────────────────────────────────────────

  const back = () => navigate(picked ? '/active-ride' : '/active-ride?sheet=friends', { replace: true });
  const done = async () => {
    if (saving) return;
    setSaving(true);
    // A stop added a second ago may still be waiting for its name and road; don't hold them up for long
    const asked = roadRef.current;
    let line: LatLng[] | null = null;
    await Promise.race([
      Promise.all([asked.then((l) => { line = l; }), ...names.current]),
      new Promise((r) => setTimeout(r, 3000)),
    ]);
    if (!mapRef.current) return;   // went back meanwhile
    setFriendDraft({
      ...draft,
      rows: rowsRef.current.map((r) => (r.at ? { m: r.m, at: { lat: r.at.lat, lng: r.at.lng, name: r.at.name } } : { m: r.m })),
      line: (asked === roadRef.current && line) || undefined,   // never the road of stops changed meanwhile
    });
    navigate('/active-ride?sheet=friends', { replace: true });   // Start or Update there
  };

  const name = friend?.displayName.split(' ')[0] ?? 'your friend';
  const chips = savedPlaces.filter((p) => !stops.some((s) => metres(s, p) < 30) && !(draft.meet && metres(draft.meet, p) < 30));
  const saved = chips.length > 0 && (
    <div className="stp-chips">
      {chips.map((p) => (
        <button key={p.id} className="stp-chip" onClick={() => pick({ lat: p.lat, lng: p.lng, name: p.label })} aria-label={`Add ${p.label} as a stop`}>
          <Icon name="bookmark" size={15} weight="fill" /> {p.label}
        </button>
      ))}
    </div>
  );
  const shown = useRef<number | null>(null);   // scrolled to once, not on every size change
  let n = 0;

  return (
    <div className="stp">
      <div className="stp-area">
        <div ref={boxRef} className="stp-map" />
        {near && !selected ? (
          <button className="stp-whole stp-way" onClick={showWay}><Icon name="path" size={20} /> Show the whole route</button>
        ) : (
          <button className="gt-icon-btn gt-icon-btn--float stp-whole" onClick={() => (selected ? showFence(selected, true) : showWay())}
            aria-label={selected ? 'Zoom to this stop' : 'Show the whole route'}>
            <Icon name={selected ? 'crosshair' : 'path'} size={22} />
          </button>
        )}
      </div>

      <div className="stp-top" ref={topRef}>
        <button className="gt-icon-btn gt-icon-btn--float" onClick={searching ? closeSearch : back} aria-label={searching ? 'Close search' : 'Back without saving'}><Icon name="arrow-left" size={20} /></button>
        <div className="stp-search">
          <Icon name="search" size={18} />
          <input ref={inputRef} value={q} placeholder="Search a stop" aria-label="Search a stop" enterKeyHint="search" autoComplete="off" autoCorrect="off" spellCheck={false}
            onFocus={() => { setSearching(true); setNote(''); }} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
          {q && <button className="stp-x" onClick={() => { setQ(''); inputRef.current?.focus(); }} aria-label="Clear search"><Icon name="x" size={16} /></button>}
        </div>
      </div>
      {searching && (
        <div className="stp-found" aria-live="polite">
          {text.length < 3 ? (<>
            <p className="stp-say">Type a place, like a mall or a bus stop.</p>
            {saved}
          </>) : found.state === 'busy' ? (
            <p className="stp-say"><span className="gt-spinner" /> Searching</p>
          ) : found.state === 'failed' ? (
            <div className="stp-say">
              <span style={{ flex: 1 }}>Couldn't search. Check your internet, or go back and tap the map instead.</span>
              <button className="stp-again" onClick={() => setRetry((v) => v + 1)}>Try again</button>
            </div>
          ) : found.hits.length === 0 ? (
            <p className="stp-say">Nothing found for "{text}". Try another name, or go back and tap the map.</p>
          ) : found.hits.map((h, i) => (
            <button key={i} className="stp-hit" onClick={() => pick(h)}>
              <Icon name="map-pin" size={18} weight="fill" />
              <span><b>{h.name}</b>{h.area && <small>{h.area}</small>}</span>
              <Icon name="plus" size={18} />
            </button>
          ))}
        </div>
      )}

      <div className="stp-card">
        <div className="gt-h2">Stops on their way</div>
        <div role="status">
          {note && <p className="stp-note stp-note--warn">{note}</p>}
          {way.length > 1 && road.state === 'finding' && <p className="stp-note">Finding the road, straight line shown</p>}
          {way.length > 1 && road.state === 'none' && (
            <p className="stp-note">Road not available, straight line shown <button className="stp-again" onClick={() => setAgain((v) => v + 1)}>Try again</button></p>
          )}
        </div>
        <div className="stp-list">
          {stops.length === 0 && (<>
            <p className="stp-hint">Search or tap the map to add a stop. Tap a stop to change its circle. Your phone chimes when {name} gets there.</p>
            {saved}
          </>)}
          {stops.length > 0 && !friend && <p className="stp-note">No location from your friend yet. The order may change when it comes.</p>}
          {stops.length > 1 && !wayKnown(friend, end) && (
            <p className="stp-note"><span style={{ flex: 1 }}>Can't tell which way they'll come. Is this the right order?</span>
              <button className="stp-again" onClick={reverse}>Reverse order</button></p>
          )}
          {rows.slice(0, -1).map((r, i) => {
            const look = TONE_LOOK[toneFor(i, rows.length)];
            const on = !!r.at && r.at.id === sel;
            const title = r.at ? r.at.name ?? 'Pinned stop' : `${formatDistance(Number(r.m))} from the end`;
            return (
              <Fragment key={r.at?.id ?? `m${r.m}`}>
                <div className={`stp-row ${on ? 'stp-row--on' : ''}`} ref={on ? (el) => { if (el && shown.current !== sel) { shown.current = sel; el.scrollIntoView({ block: 'nearest' }); } } : undefined}>
                  <span className="stp-n" style={{ background: look.color }}>{r.at ? ++n : <Icon name="bell" size={14} weight="fill" />}</span>
                  {r.at ? (
                    <button className="stp-name" aria-expanded={on} onClick={() => (on ? setSel(null) : select(r.at!.id))}>
                      <b>{title}</b><small>{look.label} within {fenceOf(r)} m</small>
                    </button>
                  ) : <span className="stp-name"><b>{title}</b><small>{look.label}</small></span>}
                  <button className="stp-x" onClick={() => remove(r)} aria-label={`Remove ${title}`}><Icon name="x" size={18} /></button>
                </div>
                {on && (
                  <div className="ds stp-size">
                    <span>Small</span>
                    <input type="range" min={MIN_FENCE_M} max={MAX_FENCE_M} step={50} value={fenceOf(r)}
                      style={{ '--at': `${((fenceOf(r) - MIN_FENCE_M) / (MAX_FENCE_M - MIN_FENCE_M)) * 100}%` } as CSSProperties}
                      onChange={(e) => resize(Number(e.target.value))} onPointerUp={settleFence} onTouchEnd={settleFence} onKeyUp={settleFence}
                      aria-label={`Circle size at ${title}`} aria-valuetext={`${fenceOf(r)} metres`} />
                    <b>{fenceOf(r)} m</b>
                  </div>
                )}
              </Fragment>
            );
          })}
          <div className="stp-row stp-row--end">
            <span className="stp-n" style={{ background: TONE_LOOK.alarm.color }}><Icon name="alarm" size={15} weight="fill" /></span>
            <span className="stp-name"><b>{draft.meet ? draft.meet.name ?? 'Meeting point' : 'Where I am'}</b><small>Loud alarm {formatDistance(alarmM)} before</small></span>
          </div>
          <DistanceSlider m={alarmM} near="Near" label="Loud alarm distance" onSlide={(stop) => reorder(setRowDistance(rowsRef.current, rows.length - 1, STOPS[stop]) as Row[])} />
        </div>
        <button className="gt-btn gt-btn--primary" onClick={done} disabled={saving}>
          {saving ? <span className="gt-spinner" /> : <><Icon name="check" size={20} /> Done</>}
        </button>
      </div>

      <style>{`
        .stp { position: relative; height: 100%; overflow: hidden; background: #EEF1EC; display: flex; flex-direction: column; }
        .stp-area { position: relative; flex: 1; min-height: 0; }
        .stp-map { position: absolute; inset: 0 0 -26px; z-index: 0; }
        .stp-map .leaflet-bottom { bottom: 26px; }
        .stp-map .gt-stop::after { content: ''; position: absolute; inset: -6px -8px; }
        .stp-whole { position: absolute; z-index: 5; right: 14px; bottom: 18px; }
        .stp-way { display: inline-flex; align-items: center; gap: 8px; height: 46px; padding: 0 18px; border-radius: 99px; font-weight: 700; font-size: 14.5px; background: #fff; box-shadow: 0 6px 18px rgba(17,32,26,.16); }
        .stp-top { position: absolute; z-index: 20; top: calc(var(--safe-top) + 12px); left: 14px; right: 14px; display: flex; gap: 10px; align-items: center; }
        .stp-search { flex: 1; min-width: 0; height: 48px; display: flex; align-items: center; gap: 8px; padding-left: 16px; background: #fff; border-radius: 99px;
          color: var(--gt-mute); box-shadow: 0 6px 18px rgba(17,32,26,.16); }
        .stp-search:focus-within { box-shadow: inset 0 0 0 2px var(--gt-em), 0 6px 18px rgba(17,32,26,.16); }
        .stp-search input { flex: 1; min-width: 0; height: 100%; padding-right: 12px; border: none; background: none; outline: none; font-weight: 600; font-size: 16px; color: var(--gt-ink); }
        .stp-x { width: 44px; height: 44px; flex-shrink: 0; display: grid; place-items: center; color: var(--gt-mute); }
        .stp-found { position: absolute; z-index: 19; top: calc(var(--safe-top) + 68px); left: 14px; right: 14px; max-height: calc(100% - var(--safe-top) - 80px); overflow-y: auto;
          padding: 6px; background: #fff; border-radius: 20px; box-shadow: var(--gt-shadow-lg); }
        .stp-hit { width: 100%; min-height: 54px; display: flex; align-items: center; gap: 12px; padding: 7px 12px; text-align: left; color: var(--gt-em); border-radius: 14px; }
        .stp-hit:active { background: var(--gt-em-soft); }
        .stp-hit svg { flex-shrink: 0; }
        .stp-hit span, .stp-name { flex: 1; min-width: 0; }
        .stp-hit b, .stp-hit small, .stp-name b, .stp-name small { display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
        .stp-hit b, .stp-name b { font-weight: 700; font-size: 15.5px; color: var(--gt-ink); }
        .stp-hit small, .stp-name small { font-weight: 600; font-size: 13px; color: var(--gt-mute); }
        .stp-say { display: flex; align-items: center; gap: 10px; min-height: 48px; padding: 8px 12px; font-weight: 600; font-size: 14px; color: var(--gt-mute); }
        .stp-again { min-height: 44px; padding: 0 8px; flex-shrink: 0; font-weight: 700; color: var(--gt-em-d); }
        /* Always the same height, so the map never jumps as stops are added */
        .stp-card { position: relative; z-index: 10; flex: 0 0 50%; min-height: 0; display: flex; flex-direction: column; background: #fff; border-radius: 26px 26px 0 0;
          padding: 16px 20px calc(var(--safe-bottom) + 16px); box-shadow: 0 -10px 30px rgba(17,32,26,.14); }
        .stp-list { flex: 1; min-height: 0; overflow-y: auto; margin: 4px -20px 10px; padding: 0 20px; }
        .stp-card > .gt-btn { flex-shrink: 0; }
        .stp-note { display: flex; align-items: center; gap: 4px; padding: 4px 0; font-weight: 600; font-size: 13px; color: var(--gt-mute); }
        .stp-note--warn { color: var(--gt-warn-d); }
        .stp-hint { padding: 4px 0 10px; font-weight: 500; font-size: 14.5px; color: var(--gt-ink-2); }
        .stp-chips { display: flex; flex-wrap: wrap; gap: 8px; padding: 2px 6px 8px; }
        .stp-list .stp-chips { padding: 0 0 8px; }
        .stp-chip { display: inline-flex; align-items: center; gap: 6px; min-height: 44px; padding: 0 14px; border-radius: 99px; font-weight: 700; font-size: 14px; background: #fff; box-shadow: inset 0 0 0 2px var(--gt-line); }
        .stp-chip svg { color: var(--gt-sun-d); }
        .stp-row { display: flex; align-items: center; gap: 12px; min-height: 52px; border-bottom: 1px solid var(--gt-line); }
        .stp-row--end { border-bottom: none; }
        .stp-row--on { border-bottom: none; }
        button.stp-name { min-height: 52px; text-align: left; }
        .stp-size { padding-bottom: 6px; border-bottom: 1px solid var(--gt-line); }
        .stp-size b { min-width: 54px; text-align: right; font-size: 14px; color: var(--gt-ink); }
        .stp-n { width: 28px; height: 28px; flex-shrink: 0; display: grid; place-items: center; border-radius: 50%; color: #fff; font-weight: 800; font-size: 14px; }
      `}</style>
    </div>
  );
}
