import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useAppStore } from '../../stores/appStore';
import { glideMs, pointAt } from '../../utils/glide';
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

const ME_ICON = L.divIcon({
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
  iconAnchor: [20, 46],
});
export const RING_STYLE: L.CircleMarkerOptions = { color: '#0FA56E', weight: 2.5, opacity: 0.9, fillColor: '#0FA56E', fillOpacity: 0.12, dashArray: '6 6' };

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

interface Props {
  /** Bump to re-frame the whole group and resume following. */
  recenterSignal?: number;
  onFollowChange?: (following: boolean) => void;
  onMemberTap?: (userId: string) => void;
  /** Pixels from the top covered by overlays (status chip, alert card): keep pins below it. */
  topInset?: number;
  /** Keep the wake-up stop in view along with me (solo trip screen). */
  frameDestination?: boolean;
}

export function MapViewLeaflet({ recenterSignal = 0, onFollowChange, onMemberTap, topInset = 0, frameDestination = false }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersRef = useRef<Map<string, Pin>>(new Map());
  const followRef = useRef(true);
  const tapRef = useRef(onMemberTap);
  tapRef.current = onMemberTap;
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
      preferCanvas: true,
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

    // Glide pins between updates. Paused while zooming: Leaflet moves them itself then.
    let zooming = false;
    map.on('zoomstart', () => { zooming = true; });
    map.on('zoomend', () => { zooming = false; });
    let frame = requestAnimationFrame(function step(now) {
      frame = requestAnimationFrame(step);
      if (zooming) return;
      for (const pin of markers.values()) {
        if (pin.marker.getLatLng().equals(pin.to)) continue;
        pin.marker.setLatLng(pointAt(pin.from, pin.to, pin.ms ? (now - pin.startedAt) / pin.ms : 1));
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

    // The usable area is what's left between the top overlays and the bottom dock
    const top = Math.max(110, topInset + 40);
    const bottom = 210;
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
  }, [members, myPosition, recenterSignal, topInset, frameDestination, dLat, dLng, dRadius, sizeTick]);

  return <div ref={containerRef} style={{ width: '100%', height: '100%' }} />;
}
