// Drawing a project onto a canvas: the key colour (or nothing, for a see-through still), then
// each layer as it is at a moment.
import { stateAt, type State } from './anim';
import { cover } from './grid';
import { frameOf, type Layer, type Project } from './model';
import { CREDIT, fit, place } from './basemap';
import {
  along,
  formatDistance,
  prepare,
  type Pacing,
  type Prepared,
  type Route,
} from './route';

export type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
/** What to draw for images (by their asset id) and videos (by their layer id, this moment's frame). */
export type Images = ReadonlyMap<string, CanvasImageSource>;

export interface DrawOptions {
  /** Seconds, or null for a still with every layer fully shown. */
  time: number | null;
  /** The background colour, or null for see-through. */
  background: string | null;
  /** Pixels per frame unit. */
  scale: number;
}

const FALLBACK = '"Helvetica Neue", Helvetica, Arial, sans-serif';

export const fontOf = (l: Pick<Layer, 'italic' | 'weight' | 'size' | 'font'>) =>
  `${l.italic ? 'italic ' : ''}${l.weight} ${l.size}px "${l.font.replace(/"/g, '')}", ${FALLBACK}`;

/** Breaks text into lines no wider than `width`, at its own line breaks and between words. */
export function wrap(
  measure: (s: string) => number,
  text: string,
  width: number,
): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let line = '';
    for (const word of para.split(' ')) {
      const next = line ? `${line} ${word}` : word;
      if (!line || measure(next) <= width) {
        line = next;
        continue;
      }
      out.push(line);
      line = word;
    }
    // A word too long for the line on its own is broken between letters.
    while (measure(line) > width && Array.from(line).length > 1) {
      const chars = Array.from(line);
      let n = chars.length - 1;
      while (n > 1 && measure(chars.slice(0, n).join('')) > width) n--;
      out.push(chars.slice(0, n).join(''));
      line = chars.slice(n).join('');
    }
    out.push(line);
  }
  return out;
}

export interface TextLayout {
  lines: string[];
  height: number;
}

export function layoutText(ctx: Ctx, l: Layer): TextLayout {
  ctx.font = fontOf(l);
  const lines = wrap(
    (s) => ctx.measureText(s).width,
    l.text,
    Math.max(l.w, l.size * 0.6),
  );
  return { lines, height: lines.length * l.size * l.lineHeight };
}

/** The lines cut to the first `chars` characters, a line break counting as one. */
export function typed(lines: string[], chars: number): string[] {
  let left = chars;
  return lines.map((line) => {
    const c = Array.from(line);
    const shown = c.slice(0, Math.max(0, left)).join('');
    left -= c.length + 1;
    return shown;
  });
}

function drawText(ctx: Ctx, l: Layer, s: State, shadow: () => void) {
  const { lines, height } = layoutText(ctx, l);
  const shown = s.chars === Infinity ? lines : typed(lines, s.chars);
  const lh = l.size * l.lineHeight;
  ctx.textAlign = l.align;
  ctx.textBaseline = 'middle';
  const x = l.align === 'left' ? -l.w / 2 : l.align === 'right' ? l.w / 2 : 0;
  const y0 = -height / 2 + lh / 2;
  const outline = l.strokeWidth > 0 && l.stroke;
  if (outline) {
    // The outline sits outside the letters: draw it twice as wide, and the letters over it.
    ctx.lineWidth = l.strokeWidth * 2;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = l.stroke;
    shadow();
    shown.forEach((t, i) => ctx.strokeText(t, x, y0 + i * lh));
    ctx.shadowColor = 'transparent';
  }
  if (l.fill) {
    ctx.fillStyle = l.fill;
    if (!outline) shadow();
    shown.forEach((t, i) => ctx.fillText(t, x, y0 + i * lh));
  }
}

function drawShape(ctx: Ctx, l: Layer, images: Images, shadow: () => void) {
  const { w, h } = l;
  shadow();
  switch (l.kind) {
    case 'rect':
    case 'ellipse': {
      ctx.beginPath();
      if (l.kind === 'rect')
        ctx.roundRect(-w / 2, -h / 2, w, h, Math.min(l.radius, w / 2, h / 2));
      else ctx.ellipse(0, 0, w / 2, h / 2, 0, 0, Math.PI * 2);
      if (l.fill) {
        ctx.fillStyle = l.fill;
        ctx.fill();
        if (l.strokeWidth > 0) ctx.shadowColor = 'transparent';
      }
      if (l.strokeWidth > 0 && l.stroke) {
        ctx.lineWidth = l.strokeWidth;
        ctx.strokeStyle = l.stroke;
        ctx.stroke();
      }
      return;
    }
    case 'line':
    case 'arrow': {
      const t = l.strokeWidth;
      const head =
        l.kind === 'arrow' ? Math.min(w * 0.5, Math.max(h * 0.9, t * 2)) : 0;
      ctx.strokeStyle = ctx.fillStyle = l.stroke;
      ctx.beginPath();
      ctx.moveTo(-w / 2 + t / 2, 0);
      ctx.lineTo(w / 2 - (head ? head * 0.7 : t / 2), 0);
      ctx.lineWidth = t;
      ctx.lineCap = 'round';
      if (t > 0) ctx.stroke();
      if (head) {
        if (t > 0) ctx.shadowColor = 'transparent';
        ctx.beginPath();
        ctx.moveTo(w / 2, 0);
        ctx.lineTo(w / 2 - head, -Math.max(h / 2, t));
        ctx.lineTo(w / 2 - head, Math.max(h / 2, t));
        ctx.closePath();
        ctx.fill();
      }
      return;
    }
    case 'image': {
      const img = images.get(l.asset);
      if (img) ctx.drawImage(img, -w / 2, -h / 2, w, h);
      return;
    }
    case 'video': {
      // A cell: its fill, the clip cropped to fill it, then its border.
      ctx.beginPath();
      ctx.roundRect(-w / 2, -h / 2, w, h, Math.min(l.radius, w / 2, h / 2));
      if (l.fill) {
        ctx.fillStyle = l.fill;
        ctx.fill();
      }
      ctx.shadowColor = 'transparent';
      // A clip's frame is kept by the layer's id; a still photo by its asset's.
      const still = !l.media && l.asset ? images.get(l.asset) : undefined;
      const frame = l.media ? images.get(l.id) : still;
      const size = l.media ?? (still && sizeOf(still));
      if (frame && size) {
        const c = cover(size.width, size.height, w, h, l.zoom, l.panX, l.panY);
        ctx.save();
        ctx.clip();
        ctx.drawImage(frame, c.sx, c.sy, c.sw, c.sh, -w / 2, -h / 2, w, h);
        ctx.restore();
      }
      if (l.strokeWidth > 0 && l.stroke) {
        ctx.lineWidth = l.strokeWidth;
        ctx.strokeStyle = l.stroke;
        ctx.stroke();
      }
      return;
    }
  }
}

/** A picture's own size (an SVG image element's `width` is the size it's shown at). */
function sizeOf(img: CanvasImageSource): { width: number; height: number } {
  const i = img as {
    width: number;
    height: number;
    naturalWidth?: number;
    naturalHeight?: number;
  };
  return {
    width: i.naturalWidth || i.width,
    height: i.naturalHeight || i.height,
  };
}

// Preparing a route takes a moment: keep it while the route and its pacing stay the same.
const prepared = new WeakMap<Route, Map<Pacing, Prepared>>();
function prepped(route: Route, pacing: Pacing): Prepared {
  let byPacing = prepared.get(route);
  if (!byPacing) prepared.set(route, (byPacing = new Map()));
  let p = byPacing.get(pacing);
  if (!p) byPacing.set(pacing, (p = prepare(route, pacing)));
  return p;
}

/** Room a route leaves round it in its box, and at its foot for the distance counter. */
export const routeRoom = (l: Layer) => ({
  pad: Math.min(l.w, l.h) * 0.08 + l.strokeWidth,
  below: l.units ? l.size * 1.4 : 0,
});

/**
 * A route in its box: its map, drawn as far as `s.drawn`, with a dot at its head, the rest
 * faintly ahead, waypoints named as they're reached, and the distance so far.
 */
function drawRoute(
  ctx: Ctx,
  l: Layer,
  s: State,
  images: Images,
  shadow: () => void,
) {
  const { w, h } = l;
  const box = () => {
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, Math.min(l.radius, w / 2, h / 2));
  };
  if (l.fill) {
    box();
    ctx.fillStyle = l.fill;
    ctx.fill();
  }
  if (!l.route?.points.length) return;
  const p = prepped(l.route, l.pacing);
  const n = p.xy.length;
  const sw = l.strokeWidth;
  const { pad, below } = routeRoom(l);
  const view = fit(p.xy, w, h, pad, below);
  const at = (q: [number, number]) => place(view, q);
  const pts = p.xy.map(at);

  const map =
    l.map !== 'none' && l.mapOf === l.map ? images.get(l.asset) : null;
  if (map && l.mapBounds) {
    const [x0, y0, x1, y1] = l.mapBounds;
    const [left, top] = at([x0, y1]);
    const [right, bottom] = at([x1, y0]);
    ctx.save();
    box();
    ctx.clip();
    ctx.drawImage(map, left, top, right - left, bottom - top);
    // The map's credit, small in the corner.
    const size = Math.max(12, Math.round(Math.min(w, h) * 0.028));
    ctx.font = `500 ${size}px ${FALLBACK}`;
    const tw = ctx.measureText(CREDIT).width;
    const m = size * 0.4;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.fillRect(
      w / 2 - tw - 3 * m,
      h / 2 - size - 2 * m,
      tw + 3 * m,
      size + 2 * m,
    );
    ctx.fillStyle = '#333333';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    ctx.fillText(CREDIT, w / 2 - 1.5 * m, h / 2 - size / 2 - m);
    ctx.restore();
  }

  const total = p.pace[n - 1];
  const target = s.drawn * total;
  const { i, f } = along(p.pace, target);
  const head: [number, number] =
    n > 1
      ? [
          pts[i][0] + (pts[i + 1][0] - pts[i][0]) * f,
          pts[i][1] + (pts[i + 1][1] - pts[i][1]) * f,
        ]
      : pts[0];
  const metres = n > 1 ? p.dist[i] + (p.dist[i + 1] - p.dist[i]) * f : 0;

  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.lineWidth = sw;
  ctx.strokeStyle = l.stroke;
  const path = (to: number, end?: [number, number]) => {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let j = 1; j <= to; j++) ctx.lineTo(pts[j][0], pts[j][1]);
    if (end) ctx.lineTo(end[0], end[1]);
  };
  if (l.ghost && n > 1 && sw > 0) {
    ctx.save();
    // Faint white on the key colour or a background; faint route colour on a light map.
    ctx.globalAlpha *= map ? 0.45 : 0.4;
    ctx.strokeStyle = map ? l.stroke : l.ink;
    path(n - 1);
    ctx.stroke();
    ctx.restore();
  }
  shadow();
  if (n > 1 && sw > 0) {
    path(i, head);
    ctx.stroke();
  }
  const dot = ([x, y]: [number, number], r: number, ring = 0) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = l.ink;
    ctx.fill();
    if (ring) {
      ctx.lineWidth = ring;
      ctx.strokeStyle = l.stroke;
      ctx.stroke();
    }
  };
  const r = Math.max(4, sw);
  dot(pts[0], r * 0.7);

  ctx.fillStyle = l.ink;
  ctx.textBaseline = 'middle';
  if (l.labels) {
    const small = { ...l, size: Math.round(l.size * 0.7) };
    for (const m of p.marks) {
      if (m.at > target + 1e-6) continue;
      const [mx, my] = at(m.xy);
      dot([mx, my], r * 0.6);
      ctx.font = fontOf(small);
      ctx.textAlign = 'left';
      ctx.fillStyle = l.ink;
      ctx.fillText(m.name, mx + r * 1.4, my);
    }
  }
  dot(head, r * 1.2, Math.max(2, sw * 0.4));
  if (l.units) {
    ctx.font = fontOf(l);
    ctx.textAlign = 'left';
    ctx.fillStyle = l.ink;
    ctx.fillText(
      formatDistance(metres, l.units),
      -w / 2 + pad - sw,
      h / 2 - pad + sw - l.size * 0.5,
    );
  }
}

export function drawLayer(
  ctx: Ctx,
  l: Layer,
  s: State,
  k: number,
  images: Images,
): void {
  if (
    !s.visible ||
    s.opacity <= 0 ||
    s.scale <= 0 ||
    s.reveal <= 0 ||
    s.chars <= 0
  )
    return;
  ctx.save();
  ctx.globalAlpha = Math.min(1, l.opacity * s.opacity);
  ctx.translate((l.x + s.dx) * k, (l.y + s.dy) * k);
  ctx.rotate((l.rotation * Math.PI) / 180);
  ctx.scale(k * s.scale, k * s.scale);
  if (s.reveal < 1) {
    // Wipes reveal from the left edge, with room for the outline and shadow either side.
    const m =
      l.strokeWidth * 2 +
      (l.shadow ? Math.abs(l.shadowX) + Math.abs(l.shadowY) : 0) +
      4;
    ctx.beginPath();
    ctx.rect(-l.w / 2 - m, -l.h / 2 - m, s.reveal * (l.w + 2 * m), l.h + 2 * m);
    ctx.clip();
  }
  const shadow = () => {
    if (!l.shadow) return;
    // Shadow offsets are in pixels, untouched by the turn and scale above.
    ctx.shadowColor = l.shadowColor;
    ctx.shadowBlur = 0;
    ctx.shadowOffsetX = l.shadowX * k * s.scale;
    ctx.shadowOffsetY = l.shadowY * k * s.scale;
  };
  if (l.kind === 'text') drawText(ctx, l, s, shadow);
  else if (l.kind === 'route') drawRoute(ctx, l, s, images, shadow);
  else drawShape(ctx, l, images, shadow);
  ctx.restore();
}

/** The whole frame, `scale` pixels per unit. */
export function drawFrame(
  ctx: Ctx,
  project: Project,
  opts: DrawOptions,
  images: Images,
): void {
  const { w, h } = frameOf(project);
  const k = opts.scale;
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, w * k, h * k);
  if (opts.background) {
    ctx.fillStyle = opts.background;
    ctx.fillRect(0, 0, w * k, h * k);
  }
  for (const l of project.layers)
    drawLayer(ctx, l, stateAt(l, opts.time, { w, h }), k, images);
  ctx.restore();
}
