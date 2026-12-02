// Keeping template boxes round their text: when the words in a box change, the box resizes
// to fit them (its anchored edges staying put), the text is set back inside it, and the
// layers kept beside it follow.
import type { Layer } from './model';

/** A text layer's widest line and height, wrapping at its width. */
export type Measure = (l: Layer) => { w: number; h: number };

/** What, about a box's text, changes its size. */
export function signature(texts: Layer[]): string {
  return texts
    .map((t) =>
      [t.text, t.size, t.font, t.weight, t.italic, t.lineHeight].join('|'),
    )
    .join('\n');
}

/** Resizes one box to fit its text. */
function fitBox(box: Layer, texts: Layer[], measure: Measure): void {
  const w = box.wrap!;
  const [pl, pt, pr, pb] = w.pad;
  const inner = w.fixedW ? box.w - pl - pr : w.maxW;
  const sizes = texts.map((t) => {
    const m = measure({ ...t, w: inner });
    return { w: Math.ceil(m.w) + 4, h: m.h };
  });
  const contentW = w.fixedW ? inner : Math.max(...sizes.map((s) => s.w));
  const gaps = texts.slice(1).reduce((n, _, i) => n + (w.gaps[i] ?? 0), 0);
  const contentH = sizes.reduce((n, s) => n + s.h, 0) + gaps;
  const bw = w.fixedW ? box.w : contentW + pl + pr;
  const bh = contentH + pt + pb;

  const [ax, ay] = w.anchor;
  const left =
    ax === 'left'
      ? box.x - box.w / 2
      : ax === 'right'
        ? box.x + box.w / 2 - bw
        : box.x - bw / 2;
  const top =
    ay === 'top'
      ? box.y - box.h / 2
      : ay === 'bottom'
        ? box.y + box.h / 2 - bh
        : box.y - bh / 2;
  Object.assign(box, { w: bw, h: bh, x: left + bw / 2, y: top + bh / 2 });

  let y = top + pt;
  texts.forEach((t, i) => {
    Object.assign(t, {
      w: contentW,
      h: sizes[i].h,
      x: left + pl + contentW / 2,
      y: y + sizes[i].h / 2,
    });
    y += sizes[i].h + (w.gaps[i] ?? 0);
  });
}

/** Puts a stuck layer back at its place on the layer it's stuck to. */
function follow(l: Layer, to: Layer): void {
  const s = l.stick!;
  if (s.matchH) l.h = to.h;
  l.x = to.x - to.w / 2 + s.at[0] * to.w + s.dx;
  l.y = to.y - to.h / 2 + s.at[1] * to.h + s.dy;
}

/**
 * Fits every box whose words changed since it was last fitted. Returns whether anything
 * moved. Turned boxes are left alone.
 */
export function refit(layers: Layer[], measure: Measure): boolean {
  const byId = new Map(layers.map((l) => [l.id, l]));
  let moved = false;
  for (const box of layers) {
    if (!box.wrap) continue;
    const texts = box.wrap.texts
      .map((id) => byId.get(id))
      .filter((t): t is Layer => t?.kind === 'text');
    if (!texts.length) continue;
    const sig = signature(texts);
    if (sig === box.wrap.sig) continue;
    box.wrap.sig = sig;
    if (box.rotation) continue;
    fitBox(box, texts, measure);
    moved = true;
  }
  if (!moved) return false;
  // Stuck layers can be stuck to stuck layers (a tag's word to the tag beside a card).
  for (let pass = 0; pass < 3; pass++)
    for (const l of layers) {
      const to = l.stick && byId.get(l.stick.to);
      if (to) follow(l, to);
    }
  return true;
}
