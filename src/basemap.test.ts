import { describe, expect, it } from 'vitest';
import {
  fit,
  mapArea,
  place,
  shown,
  tilesFor,
  tileUrl,
  type Bounds,
} from './basemap';
import { prepare, project } from './route';

describe('fitting a route in its box', () => {
  const xy: [number, number][] = [
    [-93, 50],
    [-92.9, 50.2],
  ];

  it('fills the room left, keeping its shape, north up', () => {
    const v = fit(xy, 1000, 600, 50, 0);
    // 0.2 tall in 500 of room: 2500 units a degree.
    expect(v.scale).toBeCloseTo(2500);
    const [x0, y0] = place(v, xy[0]);
    const [x1, y1] = place(v, xy[1]);
    expect(y0).toBeCloseTo(250);
    expect(y1).toBeCloseTo(-250);
    expect(x1 - x0).toBeCloseTo(250);
  });

  it('leaves room at the foot', () => {
    const v = fit(xy, 1000, 600, 50, 100);
    expect(v.midY).toBe(-50);
    expect(place(v, xy[0])[1]).toBeCloseTo(-50 + 200);
  });

  it('gives a single point a sensible area round it', () => {
    const v = fit([[-93, 50]], 1000, 600, 50, 0);
    expect(v.scale).toBeCloseTo(500 / 0.02);
    const [x, y] = place(v, [-93, 50]);
    expect(x).toBeCloseTo(0);
    expect(y).toBeCloseTo(0);
  });

  it('knows the area the box shows, with a margin', () => {
    const v = fit(xy, 1000, 600, 50, 0);
    const [w, s, e, n] = shown(v, 1000, 600, 0);
    expect(e - w).toBeCloseTo(1000 / 2500);
    expect(n - s).toBeCloseTo(600 / 2500);
    expect((w + e) / 2).toBeCloseTo(-92.95);
    const [w2, , e2] = shown(v, 1000, 600);
    expect(e2 - w2).toBeCloseTo(1.5 * (e - w));
  });
});

describe('tiles', () => {
  it('cover the area at enough detail, in few tiles', () => {
    // Around Ely, Minnesota.
    const [x0, y0] = project([47.85, -92.0]);
    const [x1, y1] = project([47.95, -91.8]);
    const b: Bounds = [x0, y0, x1, y1];
    const t = tilesFor(b, 4000);
    expect(t.z).toBe(13);
    expect(t.bounds[0]).toBeLessThanOrEqual(x0);
    expect(t.bounds[1]).toBeLessThanOrEqual(y0);
    expect(t.bounds[2]).toBeGreaterThanOrEqual(x1);
    expect(t.bounds[3]).toBeGreaterThanOrEqual(y1);
    // At zoom 13, 256 pixels a tile is 256 × 8192 / 360 pixels a degree.
    expect((256 * 2 ** t.z) / 360).toBeGreaterThanOrEqual(4000);
  });

  it('zoom out rather than ask for too many', () => {
    const b: Bounds = [-100, 30, -80, 50];
    const t = tilesFor(b, 1e6, 48);
    expect((t.x1 - t.x0 + 1) * (t.y1 - t.y0 + 1)).toBeLessThanOrEqual(48);
    expect(tilesFor([-180, -85, 180, 85], 1e6, 1).z).toBe(1);
  });

  it('come from OpenStreetMap', () => {
    expect(tileUrl(12, 975, 1450)).toBe(
      'https://tile.openstreetmap.org/12/975/1450.png',
    );
  });
});

describe('a route’s map', () => {
  it('covers more than the box shows, sharp enough for 4K', () => {
    const p = prepare(
      {
        name: '',
        points: [
          [47.9, -91.9],
          [47.95, -91.85],
        ],
        times: null,
        waypoints: [],
      },
      'distance',
    );
    const box = { w: 800, h: 600, pad: 60, below: 0 };
    const v = fit(p.xy, box.w, box.h, box.pad, box.below);
    const a = mapArea(p, box);
    expect(a.perDegree).toBeCloseTo(v.scale * 2);
    expect(a.bounds).toEqual(shown(v, box.w, box.h));
  });
});
