// Maps under a route: OpenStreetMap's standard map pictures (tiles), fetched once for the
// area around the route and kept as one picture with known edges.
import type { Prepared } from './route';

export type MapStyle = 'none' | 'streets';
export const MAPS: Record<MapStyle, string> = {
  none: 'None',
  streets: 'Street map',
};
export const CREDIT = '\u00a9 OpenStreetMap contributors';

/** An area in map coordinates (see `project`): west, south, east, north. */
export type Bounds = [number, number, number, number];

/** A route's place in its box: map point `c` at the box's centre, `scale` units a degree. */
export interface View {
  cx: number;
  cy: number;
  scale: number;
  /** How far up the box's centre the route's centre sits, leaving room for the counter. */
  midY: number;
}

/** Routes smaller than this (degrees across) are shown at this size, so a point has a map. */
const MIN_SPAN = 0.02;

/** Fits a route in a `w` by `h` box, north up, `pad` in from the edges, `below` free at the foot. */
export function fit(
  xy: [number, number][],
  w: number,
  h: number,
  pad: number,
  below: number,
): View {
  let [x0, x1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const [x, y] of xy) {
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y);
  }
  const spanX = Math.max(x1 - x0, MIN_SPAN);
  const spanY = Math.max(y1 - y0, MIN_SPAN);
  const roomW = Math.max(1, w - 2 * pad);
  const roomH = Math.max(1, h - 2 * pad - below);
  return {
    cx: (x0 + x1) / 2,
    cy: (y0 + y1) / 2,
    scale: Math.min(roomW / spanX, roomH / spanY),
    midY: -below / 2,
  };
}

/** Where a map point lands in the box (from its centre, y down). */
export const place = (v: View, [x, y]: [number, number]): [number, number] => [
  (x - v.cx) * v.scale,
  v.midY - (y - v.cy) * v.scale,
];

/** The area a `w` by `h` box shows, and `margin` of its size more on each side. */
export function shown(v: View, w: number, h: number, margin = 0.25): Bounds {
  const hw = (w / 2) * (1 + 2 * margin);
  const hh = (h / 2) * (1 + 2 * margin);
  return [
    v.cx - hw / v.scale,
    v.cy + (v.midY - hh) / v.scale,
    v.cx + hw / v.scale,
    v.cy + (v.midY + hh) / v.scale,
  ];
}

// Tiles: the world is 2^z tiles across at zoom z, each 256 pixels.

const tileX = (x: number, z: number) => ((x + 180) / 360) * 2 ** z;
const tileY = (y: number, z: number) => ((1 - y / 180) / 2) * 2 ** z;
const fromTileX = (t: number, z: number) => (t / 2 ** z) * 360 - 180;
const fromTileY = (t: number, z: number) => 180 * (1 - (2 * t) / 2 ** z);

export interface Tiles {
  z: number;
  /** The first and last tile across and down. */
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  /** The tiles' outer edges. */
  bounds: Bounds;
}

/**
 * The tiles covering an area, at the zoom that gives about `perDegree` pixels a degree, and
 * no more than `most` tiles (the map servers are shared, so this asks for few).
 */
export function tilesFor(b: Bounds, perDegree: number, most = 48): Tiles {
  let z = Math.min(
    17,
    Math.max(1, Math.ceil(Math.log2((perDegree * 360) / 256))),
  );
  for (;;) {
    const n = 2 ** z;
    const clamp = (t: number) => Math.min(n - 1, Math.max(0, Math.floor(t)));
    const t = {
      z,
      x0: clamp(tileX(b[0], z)),
      x1: clamp(tileX(b[2], z)),
      y0: clamp(tileY(b[3], z)),
      y1: clamp(tileY(b[1], z)),
    };
    const count = (t.x1 - t.x0 + 1) * (t.y1 - t.y0 + 1);
    if (count <= most || z === 1)
      return {
        ...t,
        bounds: [
          fromTileX(t.x0, z),
          fromTileY(t.y1 + 1, z),
          fromTileX(t.x1 + 1, z),
          fromTileY(t.y0, z),
        ],
      };
    z--;
  }
}

export const tileUrl = (z: number, x: number, y: number) =>
  `https://tile.openstreetmap.org/${z}/${x}/${y}.png`;

/** The area a route layer's map should cover, and how many pixels a degree it needs. */
export function mapArea(
  p: Prepared,
  box: { w: number; h: number; pad: number; below: number },
): { bounds: Bounds; perDegree: number } {
  const v = fit(p.xy, box.w, box.h, box.pad, box.below);
  // Sharp enough for a 4K export of the box.
  return { bounds: shown(v, box.w, box.h), perDegree: v.scale * 2 };
}
