import { describe, expect, it } from 'vitest';
import {
  cover,
  LABELS,
  labelled,
  layout,
  LAYOUTS,
  type Cell,
  type LabelId,
  type LayoutId,
} from './grid';
import { ASPECTS } from './model';

const edges = (c: Cell) => ({
  left: c.x - c.w / 2,
  right: c.x + c.w / 2,
  top: c.y - c.h / 2,
  bottom: c.y + c.h / 2,
});

const overlap = (a: Cell, b: Cell) => {
  const p = edges(a);
  const q = edges(b);
  return (
    p.left < q.right - 1e-6 &&
    q.left < p.right - 1e-6 &&
    p.top < q.bottom - 1e-6 &&
    q.top < p.bottom - 1e-6
  );
};

describe('layouts', () => {
  it('have the expected number of cells', () => {
    const f = ASPECTS['16:9'];
    expect(layout('side', f, 0)).toHaveLength(2);
    expect(layout('stack', f, 0)).toHaveLength(2);
    expect(layout('three', f, 0)).toHaveLength(3);
    expect(layout('quad', f, 0)).toHaveLength(4);
    expect(layout('nine', f, 0)).toHaveLength(9);
    expect(layout('pip', f, 0)).toHaveLength(2);
  });

  it.each(
    Object.keys(ASPECTS).flatMap((a) =>
      (Object.keys(LAYOUTS) as LayoutId[]).flatMap((id) =>
        [0, 12, 32].map((g) => [a, id, g] as const),
      ),
    ),
  )(
    '%s %s with gap %i: inside the frame, the gap apart, never overlapping',
    (a, id, gap) => {
      const f = ASPECTS[a as keyof typeof ASPECTS];
      const cells = layout(id, f, gap);
      for (const c of cells) {
        const e = edges(c);
        expect(e.left).toBeGreaterThanOrEqual(-1e-6);
        expect(e.top).toBeGreaterThanOrEqual(-1e-6);
        expect(e.right).toBeLessThanOrEqual(f.w + 1e-6);
        expect(e.bottom).toBeLessThanOrEqual(f.h + 1e-6);
        expect(c.w).toBeGreaterThan(100);
        expect(c.h).toBeGreaterThan(100);
      }
      // Picture in picture sits on top of the full frame; the others tile.
      if (id !== 'pip')
        for (let i = 0; i < cells.length; i++)
          for (let j = i + 1; j < cells.length; j++)
            expect(overlap(cells[i], cells[j])).toBe(false);
    },
  );

  it('quadrants are equal, and fill the frame but for the gaps', () => {
    const cells = layout('quad', { w: 1920, h: 1080 }, 12);
    expect(new Set(cells.map((c) => `${c.w}x${c.h}`)).size).toBe(1);
    expect(cells[0].w * 2 + 3 * 12).toBeCloseTo(1920);
    expect(cells[0].h * 2 + 3 * 12).toBeCloseTo(1080);
    expect(edges(cells[0]).left).toBe(12);
    expect(edges(cells[1]).left - edges(cells[0]).right).toBeCloseTo(12);
  });

  it('three by three: nine equal cells, across each row then down', () => {
    const cells = layout('nine', { w: 1920, h: 1080 }, 12);
    expect(new Set(cells.map((c) => `${c.w}x${c.h}`)).size).toBe(1);
    expect(cells[0].w * 3 + 4 * 12).toBeCloseTo(1920);
    expect(cells[0].h * 3 + 4 * 12).toBeCloseTo(1080);
    expect(edges(cells[0])).toMatchObject({ left: 12, top: 12 });
    expect(edges(cells[8]).right).toBeCloseTo(1920 - 12);
    expect(edges(cells[8]).bottom).toBeCloseTo(1080 - 12);
    // The first row, left to right, then the next.
    expect(cells.slice(0, 3).map((c) => c.y)).toEqual([
      cells[0].y,
      cells[0].y,
      cells[0].y,
    ]);
    expect(cells[1].x).toBeGreaterThan(cells[0].x);
    expect(cells[3].x).toBeCloseTo(cells[0].x);
    expect(cells[3].y).toBeGreaterThan(cells[0].y);
  });

  it('one big, two small puts the big one along the long side', () => {
    const wide = layout('three', { w: 1920, h: 1080 }, 0);
    expect(wide[0].h).toBe(1080);
    expect(wide[0].w).toBeGreaterThan(wide[1].w);
    const tall = layout('three', { w: 1080, h: 1920 }, 0);
    expect(tall[0].w).toBe(1080);
    expect(tall[0].h).toBeGreaterThan(tall[1].h);
  });

  it('picture in picture fills the frame, with an inset of the same shape in a corner', () => {
    const [full, inset] = layout('pip', { w: 1920, h: 1080 }, 12);
    expect(full).toEqual({ x: 960, y: 540, w: 1920, h: 1080 });
    expect(inset.w / inset.h).toBeCloseTo(16 / 9, 1);
    expect(edges(inset).right).toBeLessThan(1920);
    expect(edges(inset).bottom).toBeLessThan(1080);
    expect(inset.x).toBeGreaterThan(960);
  });
});

describe('filling a cell', () => {
  it('crops a wide clip at the sides to fill a square', () => {
    expect(cover(1920, 1080, 500, 500)).toEqual({
      sx: 420,
      sy: 0,
      sw: 1080,
      sh: 1080,
    });
  });

  it('crops a tall clip top and bottom to fill a wide cell', () => {
    const c = cover(1080, 1920, 960, 540);
    expect(c.sw).toBe(1080);
    expect(c.sh).toBeCloseTo(607.5);
    expect(c.sy).toBeCloseTo((1920 - 607.5) / 2);
  });

  it('shows all of a clip the cell’s shape', () => {
    expect(cover(1920, 1080, 960, 540)).toEqual({
      sx: 0,
      sy: 0,
      sw: 1920,
      sh: 1080,
    });
  });

  it('zooms in on the middle', () => {
    expect(cover(1920, 1080, 960, 540, 2)).toEqual({
      sx: 480,
      sy: 270,
      sw: 960,
      sh: 540,
    });
    // Zooming out past filling isn't allowed: it would leave gaps.
    expect(cover(1920, 1080, 960, 540, 0.5)).toEqual(
      cover(1920, 1080, 960, 540, 1),
    );
  });

  it('pans from one edge of the clip to the other', () => {
    expect(cover(1920, 1080, 500, 500, 1, -1).sx).toBe(0);
    expect(cover(1920, 1080, 500, 500, 1, 1).sx).toBe(840);
    expect(cover(1920, 1080, 960, 540, 2, 1, -1)).toMatchObject({
      sx: 960,
      sy: 0,
    });
    expect(cover(1920, 1080, 500, 500, 1, 5).sx).toBe(840);
  });
});

describe('labels', () => {
  const inside = (c: Cell, f: { w: number; h: number }) => {
    const e = edges(c);
    return (
      e.left >= -1e-6 &&
      e.top >= -1e-6 &&
      e.right <= f.w + 1e-6 &&
      e.bottom <= f.h + 1e-6
    );
  };

  it.each(
    Object.keys(ASPECTS).flatMap((a) =>
      (Object.keys(LAYOUTS) as LayoutId[]).flatMap((id) =>
        (Object.keys(LABELS) as LabelId[]).flatMap((lb) =>
          [0, 32].map((g) => [a, id, lb, g] as const),
        ),
      ),
    ),
  )('%s %s %s with gap %i: everything in the frame', (a, id, lb, g) => {
    const f = ASPECTS[a as keyof typeof ASPECTS];
    const { cells, slots } = labelled(id, f, g, lb);
    expect(cells).toHaveLength(layout(id, f, g).length);
    for (const c of [...cells, ...slots]) {
      expect(inside(c, f)).toBe(true);
      expect(c.w).toBeGreaterThan(0);
      expect(c.h).toBeGreaterThan(0);
    }
    for (const s of slots) expect(s.size).toBeGreaterThan(10);
    // Words beside the clips never cover them.
    if (lb === 'title' || (lb === 'under' && id !== 'pip'))
      for (const s of slots)
        for (const c of cells) expect(overlap(s, c)).toBe(false);
    // Words on the clips sit inside their clip.
    if (lb === 'on')
      slots.forEach((s, i) => {
        const p = edges(s);
        const q = edges(cells[i]);
        expect(p.left).toBeGreaterThan(q.left);
        expect(p.bottom).toBeLessThan(q.bottom);
      });
  });

  it('give no words with none, one title, or one per clip', () => {
    const f = ASPECTS['16:9'];
    expect(labelled('quad', f, 12, 'none')).toEqual({
      cells: layout('quad', f, 12),
      slots: [],
    });
    expect(labelled('quad', f, 12, 'title').slots).toHaveLength(1);
    expect(labelled('quad', f, 12, 'under').slots).toHaveLength(4);
    expect(labelled('pip', f, 12, 'under').slots[0].align).toBe('left');
    expect(labelled('quad', f, 12, 'under').slots[0].align).toBe('center');
    const pip = labelled('pip', f, 12, 'on');
    expect(overlap(pip.slots[0], pip.cells[1])).toBe(false);
  });

  it('put a caption right under its clip, the same width', () => {
    const { cells, slots } = labelled('side', ASPECTS['16:9'], 12, 'under');
    slots.forEach((s, i) => {
      expect(s.w).toBe(cells[i].w);
      expect(edges(s).top).toBeCloseTo(edges(cells[i]).bottom);
    });
  });
});
