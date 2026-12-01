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
      return [
        rect(g, g, halfW, halfH),
        rect(2 * g + halfW, g, halfW, halfH),
        rect(g, 2 * g + halfH, halfW, halfH),
        rect(2 * g + halfW, 2 * g + halfH, halfW, halfH),
      ];
    case 'pip': {
      // The inset keeps the frame's shape, a third of its width, in from the corner.
      const m = Math.round(Math.min(W, H) * 0.05);
      const w = Math.round(W * 0.32);
      const h = Math.round((w * H) / W);
      return [rect(0, 0, W, H), rect(W - m - w, H - m - h, w, h)];
    }
  }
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
