// Points and boxes in frame units: finding the layer under the pointer, and moving, resizing
// and turning layers by their handles.
import type { Layer } from './model';

export type Point = { x: number; y: number };
type Box = Pick<Layer, 'x' | 'y' | 'w' | 'h' | 'rotation'>;

const rad = (deg: number) => (deg * Math.PI) / 180;

/** A point turned about the origin. */
export function rotate(p: Point, deg: number): Point {
  const c = Math.cos(rad(deg));
  const s = Math.sin(rad(deg));
  return { x: p.x * c - p.y * s, y: p.x * s + p.y * c };
}

/** A frame point in the layer's own frame: its centre at 0,0, unturned. */
export function toLocal(l: Box, p: Point): Point {
  return rotate({ x: p.x - l.x, y: p.y - l.y }, -l.rotation);
}

export function toWorld(l: Box, p: Point): Point {
  const r = rotate(p, l.rotation);
  return { x: l.x + r.x, y: l.y + r.y };
}

/** Thin layers can still be picked up a little way either side. */
const MIN_HIT = 24;

export function contains(l: Box, p: Point): boolean {
  const q = toLocal(l, p);
  return (
    Math.abs(q.x) <= Math.max(l.w, MIN_HIT) / 2 &&
    Math.abs(q.y) <= Math.max(l.h, MIN_HIT) / 2
  );
}

/** The topmost shown layer under a point. */
export function hit(layers: readonly Layer[], p: Point): Layer | undefined {
  for (let i = layers.length - 1; i >= 0; i--)
    if (!layers[i].hidden && contains(layers[i], p)) return layers[i];
  return undefined;
}

/** A handle: which side of the box, -1, 0 or 1 across and down. */
export type Handle = { sx: -1 | 0 | 1; sy: -1 | 0 | 1 };

export const HANDLES: Handle[] = [
  { sx: -1, sy: -1 },
  { sx: 0, sy: -1 },
  { sx: 1, sy: -1 },
  { sx: 1, sy: 0 },
  { sx: 1, sy: 1 },
  { sx: 0, sy: 1 },
  { sx: -1, sy: 1 },
  { sx: -1, sy: 0 },
];

export const MIN_SIZE = 8;

/**
 * The box after dragging a handle to `p`, the opposite side staying put. With `keep`, a corner
 * keeps the box's proportions.
 */
export function resize(
  start: Box,
  handle: Handle,
  p: Point,
  keep: boolean,
): Box {
  const { sx, sy } = handle;
  const anchor = toWorld(start, {
    x: (-sx * start.w) / 2,
    y: (-sy * start.h) / 2,
  });
  const d = rotate({ x: p.x - anchor.x, y: p.y - anchor.y }, -start.rotation);
  let w = sx ? Math.max(MIN_SIZE, d.x * sx) : start.w;
  let h = sy ? Math.max(MIN_SIZE, d.y * sy) : start.h;
  if (keep && sx && sy) {
    const k = Math.max(w / start.w, h / start.h);
    w = Math.max(MIN_SIZE, start.w * k);
    h = Math.max(MIN_SIZE, start.h * k);
  }
  const c = rotate({ x: (sx * w) / 2, y: (sy * h) / 2 }, start.rotation);
  return {
    x: anchor.x + c.x,
    y: anchor.y + c.y,
    w,
    h,
    rotation: start.rotation,
  };
}

/** The turn that points the top of the box at `p`, snapped to 15 degrees with `snap`. */
export function turnTo(l: Box, p: Point, snap: boolean): number {
  let deg = (Math.atan2(p.y - l.y, p.x - l.x) * 180) / Math.PI + 90;
  if (snap) deg = Math.round(deg / 15) * 15;
  deg = (((deg % 360) + 540) % 360) - 180;
  return Math.round(deg * 10) / 10 || 0;
}

/** Pulls a centre onto the frame's middle lines when it's within `near`. Says which it caught. */
export function snapCentre(
  p: Point,
  frame: { w: number; h: number },
  near: number,
): { p: Point; x: boolean; y: boolean } {
  const x = Math.abs(p.x - frame.w / 2) <= near;
  const y = Math.abs(p.y - frame.h / 2) <= near;
  return { p: { x: x ? frame.w / 2 : p.x, y: y ? frame.h / 2 : p.y }, x, y };
}
