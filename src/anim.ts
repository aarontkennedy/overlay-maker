// How a layer looks at a moment: transitions in after its start and out before its end.
import type { Ease, Effect, Layer, Transition } from './model';

export interface State {
  visible: boolean;
  opacity: number;
  /** Moved by this much (frame units). */
  dx: number;
  dy: number;
  scale: number;
  /** How much of the layer shows, from its left edge (wipes). */
  reveal: number;
  /** How many of the text's characters show (typewriter); Infinity for all. */
  chars: number;
  /** How much of a route is drawn (0 to 1). */
  drawn: number;
}

const SHOWN: State = {
  visible: true,
  opacity: 1,
  dx: 0,
  dy: 0,
  scale: 1,
  reveal: 1,
  chars: Infinity,
  drawn: 1,
};
const HIDDEN: State = { ...SHOWN, visible: false, opacity: 0 };

export function ease(kind: Ease, t: number): number {
  const x = Math.min(1, Math.max(0, t));
  switch (kind) {
    case 'linear':
      return x;
    case 'ease-out':
      return 1 - (1 - x) ** 3;
    case 'ease-in-out':
      return x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2;
    case 'back': {
      const c = 1.70158;
      return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2;
    }
  }
}

/** The layer's box once turned: how far it reaches from its centre across and down. */
export function reach(
  l: Pick<Layer, 'w' | 'h' | 'rotation'>,
): [number, number] {
  const a = (l.rotation * Math.PI) / 180;
  const c = Math.abs(Math.cos(a));
  const s = Math.abs(Math.sin(a));
  return [(l.w * c + l.h * s) / 2, (l.w * s + l.h * c) / 2];
}

/** Applies one transition, `p` of the way in (0 hidden, 1 fully shown). */
function apply(
  state: State,
  effect: Effect,
  p: number,
  l: Layer,
  frame: { w: number; h: number },
): State {
  const [rx, ry] = reach(l);
  // Slides start just outside the frame, plus the shadow's width so none of it shows.
  const pad =
    2 +
    (l.shadow ? Math.max(Math.abs(l.shadowX), Math.abs(l.shadowY)) : 0) +
    l.strokeWidth;
  const off = 1 - p;
  switch (effect) {
    case 'none':
      return state;
    case 'fade':
      return { ...state, opacity: state.opacity * Math.min(1, Math.max(0, p)) };
    case 'slide-left':
      return { ...state, dx: state.dx - off * (l.x + rx + pad) };
    case 'slide-right':
      return { ...state, dx: state.dx + off * (frame.w - l.x + rx + pad) };
    case 'slide-up':
      return { ...state, dy: state.dy - off * (l.y + ry + pad) };
    case 'slide-down':
      return { ...state, dy: state.dy + off * (frame.h - l.y + ry + pad) };
    case 'pop':
      return { ...state, scale: state.scale * Math.max(0, p) };
    case 'grow':
      return {
        ...state,
        scale: state.scale * Math.max(0, 0.6 + 0.4 * p),
        opacity: state.opacity * Math.min(1, Math.max(0, p)),
      };
    case 'wipe':
      return {
        ...state,
        reveal: Math.min(state.reveal, Math.min(1, Math.max(0, p))),
      };
    case 'typewriter': {
      if (l.kind !== 'text') return apply(state, 'wipe', p, l, frame);
      const count = Array.from(l.text).length;
      return {
        ...state,
        chars: Math.min(
          state.chars,
          Math.floor(Math.min(1, Math.max(0, p)) * count + 1e-9),
        ),
      };
    }
  }
}

/** The transitions' lengths, shortened if together they'd run longer than the layer shows. */
export function spans(l: Layer): [number, number] {
  const len = Math.max(0, l.end - l.start);
  const a = l.enter.effect === 'none' ? 0 : Math.max(0, l.enter.duration);
  const b = l.exit.effect === 'none' ? 0 : Math.max(0, l.exit.duration);
  if (a + b <= len || a + b === 0) return [a, b];
  const k = len / (a + b);
  return [a * k, b * k];
}

/** The layer at `t` seconds. Without a time, as a still: fully shown. */
export function stateAt(
  l: Layer,
  t: number | null,
  frame: { w: number; h: number },
): State {
  if (l.hidden) return HIDDEN;
  if (t === null) return SHOWN;
  if (t < l.start || t >= l.end) return HIDDEN;
  const [a, b] = spans(l);
  let s = SHOWN;
  if (a > 0 && t < l.start + a)
    s = progress(s, l.enter, (t - l.start) / a, l, frame);
  if (b > 0 && t > l.end - b)
    s = progress(s, l.exit, (l.end - t) / b, l, frame);
  if (l.kind === 'route') {
    // A route draws once it's in, and is whole `hold` seconds before it starts out.
    const from = l.start + a;
    const to = l.end - b - Math.max(0, l.hold);
    const drawn =
      to > from ? Math.min(1, Math.max(0, (t - from) / (to - from))) : 1;
    s = { ...s, drawn };
  }
  return s;
}

function progress(
  s: State,
  tr: Transition,
  f: number,
  l: Layer,
  frame: { w: number; h: number },
): State {
  // Typewriters and wipes run steadily: easing them looks like a stall.
  const p = tr.effect === 'typewriter' ? f : ease(tr.ease, f);
  return apply(s, tr.effect, p, l, frame);
}
