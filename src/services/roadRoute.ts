/**
 * Stops on a friend's way: finding a place by name, the road through the stops,
 * and putting the stops in travel order. Only search text and coordinates are sent
 * out, never who is travelling.
 */
import { CapacitorHttp } from '@capacitor/core';
import { haversineMeters } from '../utils/math';

export type LatLng = { lat: number; lng: number };
export interface PlaceHit extends LatLng { name: string; area: string } // "BSR Mall", "Rajiv Gandhi Salai, Thoraipakkam"

// Free public servers with no uptime promise (the route one is a demo server): replace both here
export const MAP_SERVICES = {
  search: 'https://photon.komoot.io/api/',
  route: 'https://router.project-osrm.org/route/v1/driving/',
};

const TIMEOUT_MS = 6000;
const MAX_HITS = 6;
const MAX_LINE_POINTS = 300;   // the line is saved with the alerts, so keep it small
const CACHE_SIZE = 10;

async function getJson(url: string, params: Record<string, string>): Promise<any> {
  const res = await CapacitorHttp.get({
    url,
    params,
    headers: { 'User-Agent': 'Thodari/1.0 (group ride safety app)' },
    connectTimeout: TIMEOUT_MS,
    readTimeout: TIMEOUT_MS,
  });
  if (res.status < 200 || res.status >= 300) throw new Error(`Map service answered ${res.status}`);
  return res.data;
}

/** Keeps the last few results; the oldest goes first. */
function remember<T>(cache: Map<string, T>, key: string, value: T): T {
  cache.set(key, value);
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value!);
  return value;
}

const isPoint = (p: LatLng) => Number.isFinite(p.lat) && Number.isFinite(p.lng);

// ── Place search ──────────────────────────────────────────────────────────────

const searchCache = new Map<string, PlaceHit[]>();

/** Degrees around `near` to look in: this city first, then the region. Without a limit "WTC" finds Germany. */
const SEARCH_BOXES = [0.5, 5];

/** The map only knows the long name of these. */
const spellOut = (q: string) => q.replace(/\bwtc\b/i, 'World Trade Center');

/** Places matching `q`, near ones first. Throws when the service can't be reached; [] = nothing found. */
export async function searchPlaces(q: string, near: LatLng | null): Promise<PlaceHit[]> {
  const text = spellOut(q.trim());
  if (!text) return [];
  const key = `${text.toLowerCase()}|${near ? `${near.lat.toFixed(2)},${near.lng.toFixed(2)}` : ''}`;
  const known = searchCache.get(key);
  if (known) return known;

  const params = { q: text, limit: '15', lang: 'en' };
  let hits: PlaceHit[] = [];
  if (!near) {
    hits = toHits(await getJson(MAP_SERVICES.search, params));
  } else {
    for (const d of SEARCH_BOXES) {
      hits = toHits(await getJson(MAP_SERVICES.search, {
        ...params,
        lat: String(near.lat),
        lon: String(near.lng),
        bbox: [near.lng - d, near.lat - d, near.lng + d, near.lat + d].join(','),
      }));
      if (hits.length) break;
    }
  }
  return remember(searchCache, key, hits);
}

function toHits(data: any): PlaceHit[] {
  if (!Array.isArray(data?.features)) throw new Error('Place search gave an unreadable answer');
  const seen = new Set<string>();
  const hits: PlaceHit[] = [];
  for (const f of data.features) {
    const p = f?.properties ?? {};
    const hit = { name: p.name, lat: f?.geometry?.coordinates?.[1], lng: f?.geometry?.coordinates?.[0] };
    if (!hit.name || !isPoint(hit)) continue;
    const area = [p.street, p.district, p.city, p.county, p.state]
      .filter((a, i, all) => a && a !== hit.name && all.indexOf(a) === i)
      .slice(0, 2)
      .join(', ');
    // The same place is often mapped twice (a bus stop and its platform)
    const id = `${hit.name}|${area}`.toLowerCase();
    if (seen.has(id)) continue;
    seen.add(id);
    hits.push({ ...hit, area });
  }
  return hits.slice(0, MAX_HITS);
}

// ── Road line ─────────────────────────────────────────────────────────────────

const routeCache = new Map<string, LatLng[]>();

/** The road through the points in order; null = not available, so don't draw it as the road. */
export async function roadRoute(points: LatLng[]): Promise<LatLng[] | null> {
  if (points.length < 2 || !points.every(isPoint)) return null;
  const key = points.map((p) => `${p.lng.toFixed(5)},${p.lat.toFixed(5)}`).join(';');
  const known = routeCache.get(key);
  if (known) return known;
  try {
    const data = await getJson(MAP_SERVICES.route + key, { overview: 'full', geometries: 'geojson' });
    const line: LatLng[] = data.routes[0].geometry.coordinates.map(([lng, lat]: number[]) => ({ lat, lng }));
    if (data.code !== 'Ok' || line.length < 2 || !line.every(isPoint)) return null;
    return remember(routeCache, key, simplify(line));
  } catch {
    return null; // offline, busy or unreadable; not remembered, so the next try asks again
  }
}

/** Drops points that hardly bend the line, more and more until at most MAX_LINE_POINTS are left. */
function simplify(line: LatLng[]): LatLng[] {
  let out = line;
  for (let tolerance = 3; out.length > MAX_LINE_POINTS; tolerance *= 2) out = dropStraight(line, tolerance);
  return out;
}

/** Douglas-Peucker: keeps the points further than `tolerance` metres from the simpler line. */
function dropStraight(line: LatLng[], tolerance: number): LatLng[] {
  const keep = new Set([0, line.length - 1]);
  const todo: [number, number][] = [[0, line.length - 1]];
  while (todo.length) {
    const [a, b] = todo.pop()!;
    let far = -1;
    let most = tolerance;
    for (let i = a + 1; i < b; i++) {
      const d = metersFromLine(line[i], line[a], line[b]);
      if (d > most) { most = d; far = i; }
    }
    if (far < 0) continue;
    keep.add(far);
    todo.push([a, far], [far, b]);
  }
  return line.filter((_, i) => keep.has(i));
}

const metersFromLine = (p: LatLng, a: LatLng, b: LatLng) => nearestOn(p, a, b).off;

/** The point of a–b nearest to p, and how many metres away it is. */
function nearestOn(p: LatLng, a: LatLng, b: LatLng): { at: LatLng; off: number } {
  const perLat = 111_195;
  const perLng = perLat * Math.cos((a.lat * Math.PI) / 180);
  const [bx, by] = [(b.lng - a.lng) * perLng, (b.lat - a.lat) * perLat];
  const [px, py] = [(p.lng - a.lng) * perLng, (p.lat - a.lat) * perLat];
  const len2 = bx * bx + by * by;
  const t = len2 ? Math.min(1, Math.max(0, (px * bx + py * by) / len2)) : 0;
  return {
    at: { lat: a.lat + t * (b.lat - a.lat), lng: a.lng + t * (b.lng - a.lng) },
    off: Math.hypot(px - t * bx, py - t * by),
  };
}

/** What's left of a road for someone at p, and how many metres they are from it. */
export function roadAhead(road: LatLng[], p: LatLng): { line: LatLng[]; off: number } {
  let best = { at: road[0], off: Infinity }, next = 1;
  for (let i = 1; i < road.length; i++) {
    const near = nearestOn(p, road[i - 1], road[i]);
    if (near.off < best.off) { best = near; next = i; }
  }
  return { line: [best.at, ...road.slice(next)], off: best.off };
}

// ── Travel order ──────────────────────────────────────────────────────────────

const EXACT_UP_TO = 10; // the work doubles with each stop; MAX_STOPS is below this

/**
 * Stops in travel order: the order that makes start → stops → end shortest, so a detour
 * off the direct line still lands where it is least out of the way. Equal orders keep
 * the order given.
 */
export function sortStops<T extends LatLng>(start: LatLng, stops: T[], end: LatLng): T[] {
  const n = stops.length;
  if (n < 2) return [...stops];
  const dist = (a: LatLng, b: LatLng) => haversineMeters(a.lat, a.lng, b.lat, b.lng);
  if (n > EXACT_UP_TO) {
    // Too many to try every order: how far along from start to end each one is
    const along = (p: LatLng) => dist(start, p) - dist(p, end);
    return [...stops].sort((a, b) => along(a) - along(b));
  }

  // rest(left, at) = shortest way from `at` through the stops in `left` (one bit each) to the end
  const known = new Map<number, { m: number; next: number }>();
  const rest = (left: number, at: number): { m: number; next: number } => {
    const from = at < 0 ? start : stops[at];
    if (!left) return { m: dist(from, end), next: -1 };
    const key = left * n + at;
    let best = known.get(key);
    if (best) return best;
    best = { m: Infinity, next: -1 };
    for (let i = 0; i < n; i++) {
      if (!(left & (1 << i))) continue;
      const m = dist(from, stops[i]) + rest(left & ~(1 << i), i).m;
      if (best.next < 0 || m < best.m - 0.01) best = { m, next: i };
    }
    known.set(key, best);
    return best;
  };

  const out: T[] = [];
  for (let left = (1 << n) - 1, at = -1; left;) {
    at = rest(left, at).next;
    out.push(stops[at]);
    left &= ~(1 << at);
  }
  return out;
}
