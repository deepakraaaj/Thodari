import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useAppStore } from '../../stores/appStore';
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

interface Props {
  /** Bump to re-frame the whole group and resume following. */
  recenterSignal?: number;
  onFollowChange?: (following: boolean) => void;
  onMemberTap?: (userId: string) => void;
  /** Pixels from the top covered by overlays (status chip, alert card): keep pins below it. */
  topInset?: number;
}

export function MapViewLeaflet({ recenterSignal = 0, onFollowChange, onMemberTap, topInset = 0 }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersRef = useRef<Map<string, { marker: L.Marker; key: string }>>(new Map());
  const followRef = useRef(true);
  const tapRef = useRef(onMemberTap);
  tapRef.current = onMemberTap;
  const followCbRef = useRef(onFollowChange);
  followCbRef.current = onFollowChange;

  const groupState = useAppStore((s) => s.groupState);
  const myPosition = useAppStore((s) => s.myPosition);
  const userId = useAppStore((s) => s.user?.id);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const map = L.map(containerRef.current, {
      center: [20.5937, 78.9629],
      zoom: 5,
      zoomControl: false,
      attributionControl: true,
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
    const markers = markersRef.current;
    return () => {
      clearTimeout(t);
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
        existing.marker.setLatLng(pos);
        if (existing.key !== next.key) {
          existing.marker.setIcon(next.icon);
          existing.key = next.key;
        }
      } else {
        const marker = L.marker(pos, { icon: next.icon, zIndexOffset: isMe ? 1000 : 0, keyboard: false })
          .on('click', () => tapRef.current?.(m.userId))
          .addTo(map);
        markersRef.current.set(m.userId, { marker, key: next.key });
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
    if (mine) mine.marker.setLatLng(pos);
    else markersRef.current.set(userId, { marker: L.marker(pos, { icon: ME_ICON, zIndexOffset: 1000, keyboard: false }).addTo(map), key: 'me' });
  }, [myPosition, userId]);

  // Keep the group framed while following
  const lastCountRef = useRef(0);
  const lastSignalRef = useRef(recenterSignal);
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const pts = (members ?? []).map((m) => L.latLng(m.lat, m.lng));
    if (pts.length === 0 && myPosition) pts.push(L.latLng(myPosition.lat, myPosition.lng));
    if (pts.length === 0) return;

    const recenter = recenterSignal !== lastSignalRef.current;
    lastSignalRef.current = recenterSignal;
    if (recenter && !followRef.current) {
      followRef.current = true;
      followCbRef.current?.(true);
    }
    if (!followRef.current) return;

    const countChanged = pts.length !== lastCountRef.current;
    lastCountRef.current = pts.length;
    // The usable area is what's left between the top overlays and the bottom dock
    const top = Math.max(110, topInset + 40);
    const bottom = 210;
    const size = map.getSize();
    const hidden = (p: L.LatLng) => {
      const px = map.latLngToContainerPoint(p);
      return px.x < 40 || px.x > size.x - 40 || px.y < top || px.y > size.y - bottom;
    };
    if (recenter || countChanged || pts.some(hidden)) {
      map.flyToBounds(L.latLngBounds(pts), {
        paddingTopLeft: [60, top + 20],
        paddingBottomRight: [60, bottom + 20],
        maxZoom: 17,
        duration: countChanged && lastCountRef.current <= 1 ? 0.01 : 0.8,
      });
    }
  }, [members, myPosition, recenterSignal, topInset]);

  return <div ref={containerRef} style={{ width: '100%', height: '100%' }} />;
}
