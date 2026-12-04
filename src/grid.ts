// Multi-clip layouts: where each video cell goes in the frame, and which part of a clip shows
// in a cell (filling it, zoomed and panned).

export interface Cell {
  /** Centre and size, in frame units. */
  x: number;
  y: number;
  w: number;
  h: number;
}

export const LAYOUTS = {
  side: 'Side by side',
  stack: 'Stacked',
  three: 'One big, two small',
  quad: 'Four quadrants',
  nine: 'Three by three',
  pip: 'Picture in picture',
} as const;
export type LayoutId = keyof typeof LAYOUTS;

/** Gap sizes between cells (and around the edge), in frame units. */
export const GAPS = { 0: 'None', 12: 'Thin', 32: 'Wide' } as const;

const rect = (left: number, top: number, w: number, h: number): Cell => ({
  x: left + w / 2,
  y: top + h / 2,
  w,
  h,
});

/** `n` by `n` equal cells, across each row then down, `g` apart and from the edges. */
function tiles(n: number, frame: { w: number; h: number }, g: number): Cell[] {
  const w = (frame.w - (n + 1) * g) / n;
  const h = (frame.h - (n + 1) * g) / n;
  const cells: Cell[] = [];
  for (let row = 0; row < n; row++)
    for (let col = 0; col < n; col++)
      cells.push(rect(g + col * (w + g), g + row * (h + g), w, h));
  return cells;
}

/** The cells of a layout in a frame, `gap` apart and from the edges. */
export function layout(
  id: LayoutId,
  frame: { w: number; h: number },
  gap: number,
): Cell[] {
  const { w: W, h: H } = frame;
  const g = gap;
  const halfW = (W - 3 * g) / 2;
  const halfH = (H - 3 * g) / 2;
  switch (id) {
    case 'side':
      return [
        rect(g, g, halfW, H - 2 * g),
        rect(2 * g + halfW, g, halfW, H - 2 * g),
      ];
    case 'stack':
      return [
        rect(g, g, W - 2 * g, halfH),
        rect(g, 2 * g + halfH, W - 2 * g, halfH),
      ];
    case 'three': {
      // The big one takes the longer side of the frame.
      if (W >= H) {
        const big = (W - 3 * g) * 0.6;
        const small = W - 3 * g - big;
        return [
          rect(g, g, big, H - 2 * g),
          rect(2 * g + big, g, small, halfH),
          rect(2 * g + big, 2 * g + halfH, small, halfH),
        ];
      }
      const big = (H - 3 * g) * 0.6;
      const small = H - 3 * g - big;
      return [
        rect(g, g, W - 2 * g, big),
        rect(g, 2 * g + big, halfW, small),
        rect(2 * g + halfW, 2 * g + big, halfW, small),
      ];
    }
    case 'quad':
      return tiles(2, frame, g);
    case 'nine':
      return tiles(3, frame, g);
    case 'pip': {
      // The inset keeps the frame's shape, a third of its width, in from the corner.
      const m = Math.round(Math.min(W, H) * 0.05);
      const w = Math.round(W * 0.32);
      const h = Math.round((w * H) / W);
      return [rect(0, 0, W, H), rect(W - m - w, H - m - h, w, h)];
    }
  }
}

/** Where a grid's words go: a name on each clip, a caption under each, or a title on top. */
export const LABELS = {
  none: 'None',
  on: 'On each clip',
  under: 'Under each clip',
  title: 'Title above',
} as const;
export type LabelId = keyof typeof LABELS;

/** A place for a line of words: centre, size, alignment and text size, in frame units. */
export interface Slot extends Cell {
  align: 'left' | 'center';
  size: number;
}

/** A layout's cells with room made for its words, and where the words go. */
export function labelled(
  id: LayoutId,
  frame: { w: number; h: number },
  gap: number,
  labels: LabelId,
): { cells: Cell[]; slots: Slot[] } {
  const { w: W, h: H } = frame;
  const u = Math.min(W, H);
  if (labels === 'title') {
    const band = Math.round(u * 0.14);
    const cells = layout(id, { w: W, h: H - band }, gap).map((c) => ({
      ...c,
      y: c.y + band,
    }));
    const pad = Math.max(gap, Math.round(u * 0.03));
    const top = Math.max(gap, Math.round(band * 0.1));
    return {
      cells,
      slots: [
        {
          ...rect(pad, top, W - 2 * pad, band - top),
          align: 'center',
          size: Math.round(u * 0.075),
        },
      ],
    };
  }
  const cells = layout(id, frame, gap);
  // Picture in picture has no room under its big clip, so it names them on the clips.
  if (labels === 'under' && id !== 'pip') {
    const strip = Math.round(u * 0.075);
    return {
      cells: cells.map((c) => ({ ...c, y: c.y - strip / 2, h: c.h - strip })),
      slots: cells.map((c) => ({
        ...rect(c.x - c.w / 2, c.y + c.h / 2 - strip, c.w, strip),
        align: 'center',
        size: Math.round(strip * 0.5),
      })),
    };
  }
  if (labels === 'none') return { cells, slots: [] };
  return {
    cells,
    slots: cells.map((c, i) => {
      const size = Math.round(Math.min(u * 0.045, c.h * 0.09));
      const pad = Math.round(size * 0.6);
      const h = Math.round(size * 1.3);
      const left = c.x - c.w / 2 + pad;
      // The big clip's name stops short of the inset.
      const right =
        id === 'pip' && i === 0
          ? cells[1].x - cells[1].w / 2 - pad
          : c.x + c.w / 2 - pad;
      return {
        ...rect(left, c.y + c.h / 2 - pad - h, right - left, h),
        align: 'left',
        size,
      };
    }),
  };
}

/** The part of a clip to draw so it fills a cell. */
export interface Crop {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
}

/**
 * The part of a `srcW` by `srcH` clip that fills a `w` by `h` cell, cropping what doesn't fit.
 * `zoom` (1 or more) crops further; `panX` and `panY` (-1 to 1) slide the crop from one edge
 * of the clip to the other.
 */
export function cover(
  srcW: number,
  srcH: number,
  w: number,
  h: number,
  zoom = 1,
  panX = 0,
  panY = 0,
): Crop {
  const k = Math.max(w / srcW, h / srcH) * Math.max(1, zoom);
  const sw = Math.min(srcW, w / k);
  const sh = Math.min(srcH, h / k);
  const clamp = (n: number) => Math.min(1, Math.max(-1, n));
  return {
    sx: ((srcW - sw) / 2) * (1 + clamp(panX)),
    sy: ((srcH - sh) / 2) * (1 + clamp(panY)),
    sw,
    sh,
  };
}
