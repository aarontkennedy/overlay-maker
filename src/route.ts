// Routes: a track read from a GPX file or typed as coordinates, and how far along it the
// animation has got at each moment.

export interface Waypoint {
  name: string;
  lat: number;
  lon: number;
}

export interface Route {
  name: string;
  /** [latitude, longitude] in degrees. */
  points: [number, number][];
  /** Seconds from the first point, where every point has a time. */
  times: number[] | null;
  waypoints: Waypoint[];
}

/** How the animation moves along the route: steadily by distance, or by the clock. */
export type Pacing = 'distance' | 'time';
export const PACINGS: Record<Pacing, string> = {
  distance: 'By distance',
  time: 'By time',
};
/** The distance counter's units ('' for none). */
export type Units = '' | 'km' | 'mi';
export const UNITS: Record<Units, string> = {
  '': 'None',
  km: 'Kilometres',
  mi: 'Miles',
};

export class RouteError extends Error {}

const valid = (lat: number, lon: number) =>
  Number.isFinite(lat) &&
  Number.isFinite(lon) &&
  Math.abs(lat) <= 90 &&
  Math.abs(lon) <= 180;

/** Reads a GPX file's track (or route), and its waypoints. */
export function parseGpx(text: string, fallbackName = 'Route'): Route {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length)
    throw new RouteError('This isn’t a GPX file.');
  const all = (parent: Document | Element, tag: string) =>
    Array.from(parent.getElementsByTagNameNS('*', tag));
  const child = (parent: Element, tag: string) =>
    all(parent, tag)[0]?.textContent?.trim() ?? '';
  const read = (e: Element) => ({
    lat: parseFloat(e.getAttribute('lat') ?? ''),
    lon: parseFloat(e.getAttribute('lon') ?? ''),
  });

  let pts = all(doc, 'trkpt');
  if (!pts.length) pts = all(doc, 'rtept');
  const points: [number, number][] = [];
  const stamps: number[] = [];
  for (const p of pts) {
    const { lat, lon } = read(p);
    if (!valid(lat, lon)) continue;
    points.push([lat, lon]);
    stamps.push(Date.parse(child(p, 'time')));
  }
  if (!points.length) throw new RouteError('The GPX file has no track in it.');
  const timed = stamps.every((s) => Number.isFinite(s));
  const waypoints = all(doc, 'wpt')
    .map((w) => ({ name: child(w, 'name'), ...read(w) }))
    .filter((w) => w.name && valid(w.lat, w.lon));
  const trk = all(doc, 'trk')[0] ?? all(doc, 'rte')[0];
  const name =
    (trk && child(trk, 'name')) ||
    (all(doc, 'metadata')[0] && child(all(doc, 'metadata')[0], 'name')) ||
    fallbackName;
  return {
    name,
    points,
    times: timed ? stamps.map((s) => (s - stamps[0]) / 1000) : null,
    waypoints,
  };
}

/**
 * Reads coordinates typed or pasted in: pairs of numbers, latitude first, in any punctuation
 * (`[[44.9, -93.3], [44.8, -93.2]]`, or a pair a line). Pairs that can only be longitude
 * first (as GeoJSON writes them) are turned round.
 */
export function parseCoords(text: string): [number, number][] {
  const nums = (text.match(/-?\d+(?:\.\d+)?(?:e[-+]?\d+)?/gi) ?? []).map(
    Number,
  );
  if (!nums.length) throw new RouteError('No coordinates found.');
  if (nums.length % 2)
    throw new RouteError(
      'The numbers don’t pair up: each point needs a latitude and a longitude.',
    );
  const pairs: [number, number][] = [];
  for (let i = 0; i < nums.length; i += 2) pairs.push([nums[i], nums[i + 1]]);
  const latFirst = pairs.every(([a]) => Math.abs(a) <= 90);
  const lonFirst = pairs.every(([, b]) => Math.abs(b) <= 90);
  const points =
    !latFirst && lonFirst
      ? pairs.map(([a, b]) => [b, a] as [number, number])
      : pairs;
  if (!points.every(([lat, lon]) => valid(lat, lon)))
    throw new RouteError(
      'Some numbers aren’t coordinates: latitudes run from −90 to 90, longitudes from −180 to 180.',
    );
  return points;
}

const R = 6_371_000;
const rad = (d: number) => (d * Math.PI) / 180;

/** Metres between two points, over the earth's surface. */
export function distance(a: [number, number], b: [number, number]): number {
  const dLat = rad(b[0] - a[0]);
  const dLon = rad(b[1] - a[1]);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(a[0])) * Math.cos(rad(b[0])) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Metres from the start to each point. */
export function cumulative(points: [number, number][]): number[] {
  const out = [0];
  for (let i = 1; i < points.length; i++)
    out.push(out[i - 1] + distance(points[i - 1], points[i]));
  return out;
}

/**
 * Drops points that make no visible difference (within `tolerance` metres of the line
 * through their neighbours), so a watch's point a second becomes a few hundred.
 */
export function simplify(route: Route, tolerance = 2): Route {
  const pts = route.points;
  if (pts.length < 3) return route;
  const lat0 = rad(pts[0][0]);
  const xy = pts.map(([lat, lon]) => [
    lon * 111_320 * Math.cos(lat0),
    lat * 110_540,
  ]);
  const keep = new Uint8Array(pts.length);
  keep[0] = keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = xy[a];
    const [bx, by] = xy[b];
    const len = Math.hypot(bx - ax, by - ay);
    let far = -1;
    let most = tolerance;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = xy[i];
      const d = len
        ? Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / len
        : Math.hypot(px - ax, py - ay);
      if (d > most) {
        most = d;
        far = i;
      }
    }
    if (far < 0) continue;
    keep[far] = 1;
    stack.push([a, far], [far, b]);
  }
  const idx = [...keep.keys()].filter((i) => keep[i]);
  return {
    ...route,
    points: idx.map((i) => pts[i]),
    times: route.times ? idx.map((i) => route.times![i]) : null,
  };
}

/** Below this speed (metres a second), time stood still counts as no time at all. */
const MOVING = 0.5;

/**
 * How far along the route each point is, as the animation counts it: metres, or seconds
 * spent moving (stops squeezed out).
 */
export function paced(route: Route, pacing: Pacing, dist: number[]): number[] {
  const t = route.times;
  if (pacing === 'distance' || !t) return dist;
  const out = [0];
  for (let i = 1; i < t.length; i++) {
    const dt = Math.max(0, t[i] - t[i - 1]);
    out.push(out[i - 1] + Math.min(dt, (dist[i] - dist[i - 1]) / MOVING));
  }
  return out;
}

/** Where `target` falls along `cum`: segment `i`, `f` of the way to the next point. */
export function along(cum: number[], target: number): { i: number; f: number } {
  const n = cum.length;
  if (n < 2 || target <= cum[0]) return { i: 0, f: 0 };
  if (target >= cum[n - 1]) return { i: n - 2, f: 1 };
  let lo = 0;
  let hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (cum[mid] <= target) lo = mid;
    else hi = mid;
  }
  const span = cum[lo + 1] - cum[lo];
  return { i: lo, f: span > 0 ? (target - cum[lo]) / span : 0 };
}

/** Web map (Mercator) coordinates: x east and y north, in degrees at the equator. */
export function project([lat, lon]: [number, number]): [number, number] {
  const phi = rad(Math.max(-85, Math.min(85, lat)));
  return [lon, (Math.log(Math.tan(Math.PI / 4 + phi / 2)) * 180) / Math.PI];
}

export function formatDistance(metres: number, units: 'km' | 'mi'): string {
  const n = units === 'km' ? metres / 1000 : metres / 1609.344;
  return `${n < 100 ? n.toFixed(1) : Math.round(n)} ${units}`;
}

/** A route ready to draw: map coordinates, and distances and pacing at each point. */
export interface Prepared {
  xy: [number, number][];
  dist: number[];
  pace: number[];
  /** Waypoints, each at the point of the route nearest it. */
  marks: { name: string; xy: [number, number]; at: number }[];
}

export function prepare(route: Route, pacing: Pacing): Prepared {
  const xy = route.points.map(project);
  const dist = cumulative(route.points);
  const pace = paced(route, pacing, dist);
  const marks = route.waypoints.map((w) => {
    const p = project([w.lat, w.lon]);
    let best = 0;
    let bestD = Infinity;
    xy.forEach(([x, y], i) => {
      const d = (x - p[0]) ** 2 + (y - p[1]) ** 2;
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    return { name: w.name, xy: p, at: pace[best] };
  });
  return { xy, dist, pace, marks };
}
