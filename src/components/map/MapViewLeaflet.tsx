import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useAppStore } from '../../stores/appStore';
import { glideMs, pointAt } from '../../utils/glide';
import { fenceOf, toneFor, type FriendTone } from '../../services/friendWatch';
import { roadAhead, roadRoute, type LatLng } from '../../services/roadRoute';
import { initials } from '../ui/kit';
import type { MemberLocation } from '../../types';

// Free OSM tiles (no key); softened in CSS so rider pins stand out
const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTR = '© OpenStreetMap contributors';

const STATUS_COLOR: Record<string, string | null> = {
  together: null, // the rider's own colour
  slow: '#F0A020',
  separated: '#F0563A',
  offline: '#9AA59F',
};

function pinIcon(m: MemberLocation): { key: string; icon: L.DivIcon } {
  const color = STATUS_COLOR[m.status] ?? m.avatarColor;
  const text = initials(m.displayName);
  const key = `${color}|${text}|${m.status}`;
  const cls = m.status === 'separated' ? 'gt-pin--warn' : m.status === 'offline' ? 'gt-pin--off' : '';
  const html = `<div class="gt-pin ${cls}"><div class="gt-pin-body" style="background:${color}"></div><div class="gt-pin-text">${text}</div></div>`;
  return { key, icon: L.divIcon({ html, className: '', iconSize: [44, 52], iconAnchor: [22, 50] }) };
}

export const ME_ICON = L.divIcon({
  html: '<div class="gt-me"><div class="gt-me-ring"></div><div class="gt-me-dot"></div></div>',
  className: '',
  iconSize: [26, 26],
  iconAnchor: [13, 13],
});

/** The wake-up stop: a dark pin, distinct from rider pins. */
export const DEST_ICON = L.divIcon({
  html: '<div class="gt-dest"><div class="gt-dest-body"></div><div class="gt-dest-dot"></div></div>',
  className: '',
  iconSize: [40, 48],
  iconAnchor: [20, 43],
});
export const RING_STYLE: L.CircleMarkerOptions = { color: '#0FA56E', weight: 2.5, opacity: 0.9, fillColor: '#0FA56E', fillOpacity: 0.12, dashArray: '6 6' };
/** Friend alerts: the closer, the hotter. */
export const TONE_LOOK: Record<FriendTone, { color: string; label: string }> = {
  chime1: { color: '#0FA56E', label: '1 chime' },
  chime2: { color: '#DB8A00', label: '2 chimes' },
  alarm: { color: '#E0452A', label: 'Alarm' },
};
/** A numbered stop on the way: a small pin, its tip exactly on the point (the box is bigger, to tap). */
export const stopIcon = (n: number, color: string) => L.divIcon({
  html: `<div class="gt-stop"><div class="gt-stop-body" style="background:${color}"></div><div class="gt-stop-n">${n}</div></div>`,
  className: '',
  iconSize: [44, 48],
  iconAnchor: [22, 48],
});

/** The road itself. */
export const ROAD_STYLE: L.PolylineOptions = { color: '#0FA56E', weight: 5, opacity: 0.85, lineCap: 'round', lineJoin: 'round' };
/** Straight line from someone to where they're going, while the road isn't known. */
export const LINE_STYLE: L.PolylineOptions = { color: '#0FA56E', weight: 4, opacity: 0.75, dashArray: '2 9', lineCap: 'round' };

/** Places sit below the people who have reached them. */
const UNDER_PEOPLE = -2000;

interface Pin {
  marker: L.Marker;
  key: string;
  from: L.LatLng;
  to: L.LatLng;
  startedAt: number;
  ms: number;
}

/** Heads for a new position from wherever the pin is now; the frame loop moves it. */
function sendTo(pin: Pin, to: L.LatLng) {
  if (pin.to.equals(to)) return;
  const now = performance.now();
  pin.ms = glideMs(now - pin.startedAt, pin.to.distanceTo(to));
  pin.from = pin.marker.getLatLng();
  pin.to = to;
  pin.startedAt = now;
}

const newPin = (marker: L.Marker, key: string): Pin =>
  ({ marker, key, from: marker.getLatLng(), to: marker.getLatLng(), startedAt: performance.now(), ms: 0 });

/** People at the same spot: lean their pins apart, tips staying put, so none hides another. */
function fanPins(map: L.Map, pins: Map<string, Pin>) {
  const left = [...pins].filter(([, p]) => p.key !== 'me').sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([, p]) => ({ el: p.marker.getElement()?.firstElementChild as HTMLElement | null | undefined, at: map.latLngToLayerPoint(p.to) }));
  while (left.length) {
    const group = left.filter((p) => p.at.distanceTo(left[0].at) < 28);
    const step = Math.min(50, 360 / group.length);
    group.forEach((p, i) => {
      p.el?.style.setProperty('--lean', `${(i - (group.length - 1) / 2) * step}deg`);
      left.splice(left.indexOf(p), 1);
    });
  }
}

/** Someone's line to where they're going: the road, or straight while it isn't known. */
interface WayLine { id: string; to: L.LatLng; line: L.Polyline; road: LatLng[] | null; asked?: { at: L.LatLng; time: number } }

const OFF_ROAD_M = 150;         // this far from the road drawn, they went another way
const ASK_AGAIN_MS = 60_000;

const drawWay = (w: WayLine, at: L.LatLng) => w.line.setLatLngs(w.road ? roadAhead(w.road, at).line : [at, w.to]);

/** Looks up the road when there's none yet or they left it; at most once a minute, never with the screen off. */
function askRoad(w: WayLine, pin: Pin) {
  const at = pin.to, { asked } = w;
  if (document.hidden || (asked && Date.now() - asked.time < ASK_AGAIN_MS)) return;
  // Not moved since: the same road again (they're parked away from it)
  if (w.road && (roadAhead(w.road, at).off <= OFF_ROAD_M || (asked && at.distanceTo(asked.at) < OFF_ROAD_M))) return;
  const mine = w.asked = { at, time: Date.now() };
  void roadRoute([at, w.to]).then((road) => {
    if (!road || w.asked !== mine) return;   // going somewhere else by now
    w.road = road;
    w.line.setStyle({ dashArray: undefined, ...ROAD_STYLE, color: w.line.options.color });
    drawWay(w, pin.marker.getLatLng());
  });
}

interface Props {
  /** Bump to re-frame the whole group and resume following. */
  recenterSignal?: number;
  onFollowChange?: (following: boolean) => void;
  onMemberTap?: (userId: string) => void;
  /** A numbered stop was tapped: its position in friendWatch.breakpoints. */
  onStopTap?: (index: number) => void;
  /** Pixels from the top covered by overlays (status chip, alert card): keep pins below it. */
  topInset?: number;
  /** Keep the wake-up stop in view along with me (solo trip screen). */
  frameDestination?: boolean;
}

export function MapViewLeaflet({ recenterSignal = 0, onFollowChange, onMemberTap, onStopTap, topInset = 0, frameDestination = false }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersRef = useRef<Map<string, Pin>>(new Map());
  const linesRef = useRef<Map<string, WayLine>>(new Map());
  const alarmRef = useRef<L.Circle | null>(null);
  const stopsRef = useRef<Map<number, { pin: L.Marker; fence: L.Circle; key: string }>>(new Map());
  const followRef = useRef(true);
  const tapRef = useRef(onMemberTap);
  tapRef.current = onMemberTap;
  const stopTapRef = useRef(onStopTap);
  stopTapRef.current = onStopTap;
  const followCbRef = useRef(onFollowChange);
  followCbRef.current = onFollowChange;

  const groupState = useAppStore((s) => s.groupState);
  const myPosition = useAppStore((s) => s.myPosition);
  const userId = useAppStore((s) => s.user?.id);
  const destination = useAppStore((s) => s.destination);
  const destRef = useRef<{ pin: L.Marker; ring: L.Circle } | null>(null);
  const [sizeTick, setSizeTick] = useState(0); // bumps when the map box resizes, to re-frame

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [20.5937, 78.9629],
      zoom: 5,
      zoomControl: false,
      attributionControl: true,
      // Draw circles on a canvas: Android WebView sometimes shows SVG shapes stretched after a zoom animation
      // (with room past the edges, so they don't end at the old edge while the map is dragged)
      preferCanvas: true,
      renderer: L.canvas({ padding: 0.5 }),
    });
    L.tileLayer(TILE_URL, { attribution: TILE_ATTR, maxZoom: 19 }).addTo(map);
    map.attributionControl.setPrefix(false);

    // Once the rider moves the map themselves, stop auto-framing until they tap recenter
    const stopFollowing = () => {
      if (!followRef.current) return;
      followRef.current = false;
      followCbRef.current?.(false);
    };
    map.on('dragstart', stopFollowing);
    const el = containerRef.current;
    const onTouch = (e: TouchEvent) => e.touches.length > 1 && stopFollowing();
    el.addEventListener('touchstart', onTouch, { passive: true });

    mapRef.current = map;
    const t = setTimeout(() => map.invalidateSize(), 100);
    const ro = new ResizeObserver(() => { map.invalidateSize({ pan: false }); setSizeTick((n) => n + 1); });
    ro.observe(containerRef.current);
    const markers = markersRef.current;
    const lines = linesRef.current;
    const stops = stopsRef.current;

    // Glide pins between updates. Paused while zooming: Leaflet moves them itself then.
    let zooming = false;
    map.on('zoomstart', () => { zooming = true; });
    map.on('zoomend', () => { zooming = false; fanPins(map, markers); });
    let frame = requestAnimationFrame(function step(now) {
      frame = requestAnimationFrame(step);
      if (zooming) return;
      for (const [id, pin] of markers) {
        if (pin.marker.getLatLng().equals(pin.to)) continue;
        pin.marker.setLatLng(pointAt(pin.from, pin.to, pin.ms ? (now - pin.startedAt) / pin.ms : 1));
        for (const l of lines.values()) if (l.id === id) drawWay(l, pin.marker.getLatLng());
      }
    });
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(t);
      ro.disconnect();
      el.removeEventListener('touchstart', onTouch);
      map.remove();
      mapRef.current = null;
      markers.clear();
      lines.clear();
      stops.clear();
      alarmRef.current = null;
    };
  }, []);

  // Riders: update markers in place
  const members = groupState?.members;
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const seen = new Set<string>();

    for (const m of members ?? []) {
      seen.add(m.userId);
      const isMe = m.userId === userId;
      const pos = L.latLng(m.lat, m.lng);
      const existing = markersRef.current.get(m.userId);
      const next = isMe ? { key: 'me', icon: ME_ICON } : pinIcon(m);

      if (existing) {
        // My own dot follows this phone's GPS (below); the synced copy is older and would pull it back
        if (!isMe) sendTo(existing, pos);
        if (existing.key !== next.key) {
          existing.marker.setIcon(next.icon);
          existing.key = next.key;
        }
      } else {
        const marker = L.marker(pos, { icon: next.icon, zIndexOffset: isMe ? 1000 : 0, keyboard: false })
          .on('click', () => tapRef.current?.(m.userId))
          .addTo(map);
        markersRef.current.set(m.userId, newPin(marker, next.key));
      }
    }
    for (const [id, { marker }] of markersRef.current) {
      if (!seen.has(id) && id !== userId) {
        marker.remove();
        markersRef.current.delete(id);
      }
    }
    fanPins(map, markersRef.current);
  }, [members, userId]);

  // My dot from local GPS (moves even between syncs)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !myPosition || !userId) return;
    const pos = L.latLng(myPosition.lat, myPosition.lng);
    const mine = markersRef.current.get(userId);
    if (mine) sendTo(mine, pos);
    else markersRef.current.set(userId, newPin(L.marker(pos, { icon: ME_ICON, zIndexOffset: 1000, keyboard: false }).addTo(map), 'me'));
  }, [myPosition, userId]);

  // Wake-up stop: pin plus the circle where the alarm rings
  const dLat = destination?.lat, dLng = destination?.lng, dRadius = destination?.alertM;
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    destRef.current?.pin.remove();
    destRef.current?.ring.remove();
    destRef.current = null;
    if (dLat === undefined || dLng === undefined || dRadius === undefined) return;
    const at = L.latLng(dLat, dLng);
    destRef.current = {
      ring: L.circle(at, { ...RING_STYLE, radius: dRadius, interactive: false }).addTo(map),
      pin: L.marker(at, { icon: DEST_ICON, keyboard: false, interactive: false, zIndexOffset: 500 }).addTo(map),
    };
  }, [dLat, dLng, dRadius]);

  // Where the whole ride is going
  const place = useAppStore((s) => (s.place?.roomId === s.activeRoom?.id ? s.place : null));
  const pLat = place?.lat, pLng = place?.lng;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || pLat === undefined || pLng === undefined) return;
    const pin = L.marker([pLat, pLng], { icon: DEST_ICON, keyboard: false, interactive: false, zIndexOffset: UNDER_PEOPLE }).addTo(map);
    return () => { pin.remove(); };
  }, [pLat, pLng]);

  // My friend alerts: the road they're taking and where we meet
  const watch = useAppStore((s) => (s.friendWatch && s.friendWatch.roomId === s.activeRoom?.id ? s.friendWatch : null));
  const meetPoint = useAppStore((s) => s.meetPoint);
  const watching = !!watch, breakpoints = watch?.breakpoints, road = watch?.line;
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !watching) return;
    const layers: L.Layer[] = [];
    if (road && road.length > 1) layers.push(L.polyline(road, { ...ROAD_STYLE, interactive: false }));
    if (meetPoint) layers.push(L.marker(meetPoint, { icon: DEST_ICON, keyboard: false, interactive: false, zIndexOffset: UNDER_PEOPLE }));
    layers.forEach((l) => l.addTo(map));
    return () => layers.forEach((l) => l.remove());
  }, [watching, road, meetPoint]);

  // Their stops: a numbered pin (tap to change it) and the circle that counts as being there.
  // Changed in place, so resizing one doesn't make the rest flicker.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const stops = stopsRef.current;
    let n = 0;
    (breakpoints ?? []).forEach((bp, i, all) => {
      if (!bp.at) return;
      const { color } = TONE_LOOK[toneFor(i, all.length)], key = `${++n}|${color}`, radius = fenceOf(bp), old = stops.get(i);
      if (old) {
        old.pin.setLatLng(bp.at);
        old.fence.setLatLng(bp.at).setRadius(radius);
        if (old.key !== key) { old.pin.setIcon(stopIcon(n, color)); old.fence.setStyle({ color, fillColor: color }); old.key = key; }
        return;
      }
      stops.set(i, {
        key,
        fence: L.circle(bp.at, { color, weight: 1.5, opacity: 0.55, fillColor: color, fillOpacity: 0.07, radius, interactive: false }).addTo(map),
        pin: L.marker(bp.at, { icon: stopIcon(n, color), keyboard: false, zIndexOffset: UNDER_PEOPLE }).on('click', () => stopTapRef.current?.(i)).addTo(map),
      });
    });
    for (const [i, { pin, fence }] of stops) if (!breakpoints?.[i]?.at) { pin.remove(); fence.remove(); stops.delete(i); }
  }, [breakpoints]);

  // The circle where their alarm rings, around the meeting point or else around me: moved, never redrawn
  const last = breakpoints?.[breakpoints.length - 1];
  const alarmM = last && !last.at ? last.m : undefined;
  const ringAt = meetPoint ?? myPosition;
  const rLat = ringAt?.lat, rLng = ringAt?.lng;
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (alarmM === undefined || rLat === undefined || rLng === undefined) {
      alarmRef.current?.remove();
      alarmRef.current = null;
    } else if (alarmRef.current) {
      alarmRef.current.setLatLng([rLat, rLng]).setRadius(alarmM);
    } else {
      const { color } = TONE_LOOK.alarm;
      alarmRef.current = L.circle([rLat, rLng], { ...RING_STYLE, color, fillColor: color, fillOpacity: 0.08, radius: alarmM, interactive: false }).addTo(map);
    }
  }, [alarmM, rLat, rLng]);

  // Lines to where we're going: everyone to the shared place, me to my wake-up stop.
  // The frame loop keeps their near ends on the pins.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const lines = linesRef.current;
    const wanted = new Set<string>();
    const draw = (kind: string, id: string, lat: number, lng: number, color: string) => {
      const pin = markersRef.current.get(id);
      if (!pin) return;
      const key = `${kind}|${id}`, to = L.latLng(lat, lng), old = lines.get(key);
      wanted.add(key);
      if (!old) {
        const way: WayLine = { id, to, road: null, line: L.polyline([pin.marker.getLatLng(), to], { ...LINE_STYLE, color, interactive: false }).addTo(map) };
        lines.set(key, way);
        askRoad(way, pin);
        return;
      }
      if (!old.to.equals(to)) {
        Object.assign(old, { to, road: null, asked: undefined });
        old.line.setStyle(LINE_STYLE);
        drawWay(old, pin.marker.getLatLng());
      }
      if (old.line.options.color !== color) old.line.setStyle({ color });
      askRoad(old, pin);
    };
    if (pLat !== undefined && pLng !== undefined) {
      for (const m of members ?? []) if (m.userId !== userId) draw('place', m.userId, pLat, pLng, m.avatarColor);
      if (userId) draw('place', userId, pLat, pLng, '#0FA56E');
    }
    if (userId && dLat !== undefined && dLng !== undefined) draw('stop', userId, dLat, dLng, '#0FA56E');
    for (const [key, { line }] of lines) if (!wanted.has(key)) { line.remove(); lines.delete(key); }
  }, [members, myPosition, userId, pLat, pLng, dLat, dLng]);

  // Keep the group framed while following
  const lastCountRef = useRef(0);
  const framedRef = useRef(false);
  const lastSignalRef = useRef(recenterSignal);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const pts = (members ?? []).map((m) => L.latLng(m.lat, m.lng));
    if (pts.length === 0 && myPosition) pts.push(L.latLng(myPosition.lat, myPosition.lng));
    // The whole alarm circle, not just the pin, so it's clear where it will ring
    if (frameDestination && dLat !== undefined && dLng !== undefined && dRadius !== undefined) {
      const ring = L.latLng(dLat, dLng).toBounds(dRadius * 2);
      pts.push(ring.getNorthWest(), ring.getSouthEast());
    }
    if (pts.length === 0) return;
    if (pLat !== undefined && pLng !== undefined) pts.push(L.latLng(pLat, pLng));
    if (breakpoints) {
      if (meetPoint) pts.push(L.latLng(meetPoint.lat, meetPoint.lng));
      for (const bp of breakpoints) {
        if (!bp.at) continue;
        const fence = L.latLng(bp.at.lat, bp.at.lng).toBounds(fenceOf(bp) * 2);
        pts.push(fence.getNorthWest(), fence.getSouthEast());
      }
    }
    if (alarmM !== undefined && rLat !== undefined && rLng !== undefined) {
      const ring = L.latLng(rLat, rLng).toBounds(alarmM * 2);
      pts.push(ring.getNorthWest(), ring.getSouthEast());
    }

    // The usable area is what's left between the top overlays and the bottom dock
    const top = Math.max(110, topInset + 40);
    const bottom = pLat === undefined ? 210 : 290;   // the "Going to" card sits above the dock
    const size = map.getSize();
    // Not laid out yet (or too small to frame into): fitting bounds into negative space gives
    // Leaflet an infinite zoom and its tile loop never ends, freezing the app. Wait for a real
    // size (sizeTick re-runs this) without using up the pending re-frame.
    if (size.x < 200 || size.y - top - bottom - 40 < 80) return;

    const recenter = recenterSignal !== lastSignalRef.current;
    lastSignalRef.current = recenterSignal;
    if (recenter && !followRef.current) {
      followRef.current = true;
      followCbRef.current?.(true);
    }
    if (!followRef.current) return;

    const countChanged = pts.length !== lastCountRef.current;
    lastCountRef.current = pts.length;
    const hidden = (p: L.LatLng) => {
      const px = map.latLngToContainerPoint(p);
      return px.x < 40 || px.x > size.x - 40 || px.y < top || px.y > size.y - bottom;
    };
    const padding = { paddingTopLeft: [60, top + 20] as L.PointTuple, paddingBottomRight: [60, bottom + 20] as L.PointTuple, maxZoom: 17 };
    if (!framedRef.current) {
      // First framing: jump straight there. A fly animation here can be cut short by the map
      // re-measuring itself while the screen settles, leaving it zoomed out on the whole country.
      map.fitBounds(L.latLngBounds(pts), { ...padding, animate: false });
      framedRef.current = true;
    } else if (recenter || countChanged || pts.some(hidden)) {
      map.flyToBounds(L.latLngBounds(pts), { ...padding, duration: 0.8 });
    }
  }, [members, myPosition, recenterSignal, topInset, frameDestination, dLat, dLng, dRadius, pLat, pLng, breakpoints, meetPoint, alarmM, rLat, rLng, sizeTick]);

  return <div ref={containerRef} style={{ width: '100%', height: '100%' }} />;
}
