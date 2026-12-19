import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { useAppStore } from '../../stores/appStore';

const TILE_URL = 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTR = '© OpenStreetMap contributors';

export function MapViewLeaflet({ initialLat = 20.5937, initialLng = 78.9629, initialZoom = 13 }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markersRef = useRef<Map<string, L.Marker>>(new Map());

  const myPosition = useAppStore((s) => s.myPosition);
  const groupState = useAppStore((s) => s.groupState);
  const user = useAppStore((s) => s.user);

  // Initialize map
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    try {
      console.log('[MapViewLeaflet] Container:', containerRef.current);
      console.log('[MapViewLeaflet] Container size:', containerRef.current.offsetWidth, 'x', containerRef.current.offsetHeight);

      const map = L.map(containerRef.current, {
        center: [initialLat, initialLng],
        zoom: initialZoom,
        zoomControl: true,
        scrollWheelZoom: true,
      });

      console.log('[MapViewLeaflet] Map object created');

      L.tileLayer(TILE_URL, { attribution: TILE_ATTR, maxZoom: 19 }).addTo(map);

      console.log('[MapViewLeaflet] Tile layer added');

      mapRef.current = map;

      // Force a resize after a short delay
      setTimeout(() => {
        map.invalidateSize();
        console.log('[MapViewLeaflet] Map resized');
      }, 100);

      console.log('[MapViewLeaflet] Map initialized successfully');
    } catch (err) {
      console.error('[MapViewLeaflet] Failed to init map:', err);
    }

    return () => {
      try {
        mapRef.current?.remove();
        mapRef.current = null;
      } catch (e) {
        console.error('[MapViewLeaflet] Cleanup error:', e);
      }
    };
  }, []);

  // Update markers for each member
  useEffect(() => {
    if (!mapRef.current || !groupState) return;

    // Remove old markers
    markersRef.current.forEach((marker) => marker.remove());
    markersRef.current.clear();

    // Add new markers
    groupState.members.forEach((member) => {
      const isMe = member.userId === user?.id;
      const color = isMe ? '#06d6a0' : member.status === 'separated' ? '#ef4444' : '#10b981';

      const markerHtml = `
        <div style="
          background: ${color};
          width: 32px;
          height: 32px;
          border-radius: 50%;
          border: 3px solid white;
          display: flex;
          align-items: center;
          justify-content: center;
          font-size: 16px;
          font-weight: bold;
          box-shadow: 0 2px 8px rgba(0,0,0,0.3);
        ">
          ${isMe ? '📍' : '👤'}
        </div>
      `;

      const el = document.createElement('div');
      el.innerHTML = markerHtml;

      const marker = L.marker([member.lat, member.lng], { icon: L.divIcon({ html: markerHtml, iconSize: [32, 32], className: '' }) })
        .bindPopup(`<strong>${member.displayName}</strong><br/>Status: ${member.status}<br/>Distance: ${(member.distanceFromCenter / 1000).toFixed(2)}km`);

      if (mapRef.current) {
        marker.addTo(mapRef.current);
      }

      markersRef.current.set(member.userId, marker);
    });
  }, [groupState?.members, user?.id]);

  // Auto-fit to show all members
  useEffect(() => {
    if (!mapRef.current || !groupState || groupState.members.length === 0) return;

    const bounds = L.latLngBounds(groupState.members.map((m) => [m.lat, m.lng]));
    mapRef.current.fitBounds(bounds, { padding: [60, 60] });
  }, [groupState?.members.length]);

  return (
    <div
      ref={containerRef}
      style={{
        width: '100%',
        height: '100%',
        background: '#1a1a1a',
      }}
    />
  );
}
