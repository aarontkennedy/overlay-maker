import { describe, expect, it } from 'vitest';
import {
  contains,
  hit,
  resize,
  rotate,
  snapCentre,
  toLocal,
  toWorld,
  turnTo,
} from './geometry';
import { newLayer, newProject, type Layer } from './model';

const box = { x: 100, y: 100, w: 200, h: 100, rotation: 0 };

function layers(): Layer[] {
  const p = newProject();
  const a = { ...newLayer('rect', p), id: 'a', x: 100, y: 100, w: 200, h: 100 };
  const b = { ...newLayer('rect', p), id: 'b', x: 150, y: 100, w: 100, h: 100 };
  return [a, b];
}

describe('points', () => {
  it('turn about the origin, clockwise on screen', () => {
    const p = rotate({ x: 1, y: 0 }, 90);
    expect(p.x).toBeCloseTo(0);
    expect(p.y).toBeCloseTo(1);
  });

  it('go into a layer’s own frame and back', () => {
    const l = { ...box, rotation: 30 };
    const w = toWorld(l, toLocal(l, { x: 140, y: 75 }));
    expect(w.x).toBeCloseTo(140);
    expect(w.y).toBeCloseTo(75);
  });
});

describe('picking', () => {
  it('finds a point inside a box, turned or not', () => {
    expect(contains(box, { x: 199, y: 149 })).toBe(true);
    expect(contains(box, { x: 201, y: 100 })).toBe(false);
    expect(contains({ ...box, rotation: 90 }, { x: 100, y: 199 })).toBe(true);
    expect(contains({ ...box, rotation: 90 }, { x: 199, y: 100 })).toBe(false);
  });

  it('lets thin layers be picked up a little way either side', () => {
    expect(contains({ ...box, h: 2 }, { x: 100, y: 110 })).toBe(true);
  });

  it('takes the topmost shown layer', () => {
    const ls = layers();
    expect(hit(ls, { x: 150, y: 100 })?.id).toBe('b');
    expect(hit(ls, { x: 20, y: 100 })?.id).toBe('a');
    ls[1].hidden = true;
    expect(hit(ls, { x: 150, y: 100 })?.id).toBe('a');
    expect(hit(ls, { x: 900, y: 900 })).toBeUndefined();
  });
});

describe('resizing', () => {
  it('a corner moves while the opposite corner stays put', () => {
    const b = resize(box, { sx: 1, sy: 1 }, { x: 300, y: 250 }, false);
    expect(b).toMatchObject({ w: 300, h: 200, x: 150, y: 150 });
  });

  it('a side changes one size only', () => {
    const b = resize(box, { sx: -1, sy: 0 }, { x: -50, y: 999 }, false);
    expect(b).toMatchObject({ w: 250, h: 100, x: 75, y: 100 });
  });

  it('keeps proportions at a corner when asked', () => {
    const b = resize(box, { sx: 1, sy: 1 }, { x: 400, y: 160 }, true);
    expect(b.w).toBeCloseTo(400);
    expect(b.h).toBeCloseTo(200);
  });

  it('never goes below the smallest size', () => {
    const b = resize(box, { sx: 1, sy: 1 }, { x: -500, y: -500 }, false);
    expect([b.w, b.h]).toEqual([8, 8]);
  });

  it('works along a turned layer’s own sides', () => {
    const l = { ...box, rotation: 90 };
    // Turned a quarter, the layer's right side faces down the screen, its left side at y 0.
    const b = resize(l, { sx: 1, sy: 0 }, { x: 100, y: 250 }, false);
    expect(b.w).toBeCloseTo(250);
    expect(b.x).toBeCloseTo(100);
    expect(b.y).toBeCloseTo(125);
  });
});

describe('turning', () => {
  it('points the top at the pointer', () => {
    expect(turnTo(box, { x: 100, y: 0 }, false)).toBe(0);
    expect(turnTo(box, { x: 200, y: 100 }, false)).toBe(90);
    expect(turnTo(box, { x: 0, y: 100 }, false)).toBe(-90);
    expect(Math.abs(turnTo(box, { x: 100, y: 200 }, false))).toBe(180);
  });

  it('snaps to 15 degrees', () => {
    expect(turnTo(box, { x: 120, y: 0 }, true)).toBe(15);
    expect(turnTo(box, { x: 120, y: 0 }, false)).toBeCloseTo(11.3);
  });
});

describe('snapping', () => {
  it('pulls the centre onto the middle lines when near', () => {
    const f = { w: 1920, h: 1080 };
    expect(snapCentre({ x: 965, y: 300 }, f, 8)).toEqual({
      p: { x: 960, y: 300 },
      x: true,
      y: false,
    });
    expect(snapCentre({ x: 900, y: 545 }, f, 8)).toEqual({
      p: { x: 900, y: 540 },
      x: false,
      y: true,
    });
  });
});
