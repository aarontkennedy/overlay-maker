// Ready-made overlays for canoe trip videos: titles, lower thirds, callouts, maps and end
// cards.
// Each is built for the project's frame, inside a safe margin, from ordinary layers that share
// a group so they move together. The words are examples to type over.
import {
  frameOf,
  newLayer,
  uid,
  type Ease,
  type Effect,
  type Kind,
  type Layer,
  type Project,
  type Wrap,
} from './model';
import type { Route } from './route';
import { signature } from './fit';

export type Category =
  'Titles' | 'Lower thirds' | 'Callouts' | 'Maps' | 'Endings';
export const CATEGORIES: Category[] = [
  'Titles',
  'Lower thirds',
  'Callouts',
  'Maps',
  'Endings',
];

/** A text layer's size once its words are laid out: its widest line, and its height. */
export type Measure = (l: Layer) => { w: number; h: number };

export interface Template {
  id: string;
  name: string;
  category: Category;
  build(project: Project, measure: Measure): Layer[];
}

// Colours that key cleanly on green or blue: near-black, white, a soft grey and a canoe orange.
export const INK = '#15181c';
export const WHITE = '#ffffff';
export const SOFT = '#d6dae0';
export const ACCENT = '#ff8a00';
const SANS = 'Helvetica Neue';
const DISPLAY = 'Futura';

/** The tools each template builds with. */
function kit(project: Project, measure: Measure) {
  const { w: W, h: H } = frameOf(project);
  const m = Math.round(Math.min(W, H) * 0.06);
  const d = project.duration;
  const group = uid();

  const make = (kind: Kind, over: Partial<Layer>): Layer => {
    const l: Layer = { ...newLayer(kind, project), group, ...over };
    if (kind === 'text') l.h = measure(l).h;
    return l;
  };
  /** Narrows text to its widest line, so boxes can fit the words. */
  const fit = (l: Layer) => {
    l.w = Math.ceil(measure(l).w) + 4;
    l.h = measure(l).h;
    return l;
  };
  const text = (over: Partial<Layer>) =>
    make('text', {
      name: 'Text',
      fill: WHITE,
      font: SANS,
      weight: 700,
      align: 'left',
      lineHeight: 1.1,
      ...over,
    });
  const box = (over: Partial<Layer>) =>
    make('rect', { name: 'Box', fill: INK, radius: 0, ...over });
  const shadow = { shadow: true, shadowColor: INK, shadowX: 5, shadowY: 5 };

  /** Places a layer by its top-left corner, or its top-right with `fromRight`. */
  const at = (l: Layer, left: number, top: number, fromRight = false) => {
    l.x = fromRight ? left - l.w / 2 : left + l.w / 2;
    l.y = top + l.h / 2;
    return l;
  };
  /** Places a layer by its top edge, centred across the frame. */
  const centred = (l: Layer, top: number) => {
    l.x = W / 2;
    l.y = top + l.h / 2;
    return l;
  };
  /** When a layer comes in (after `delay`) and how; every layer fades out together. */
  const when = (
    l: Layer,
    delay: number,
    effect: Effect,
    duration = 0.6,
    ease: Ease = 'ease-out',
  ) => {
    l.start = Math.min(0.3 + delay, d / 2);
    l.end = Math.max(l.start + 0.5, d - 0.3);
    l.enter = { effect, duration, ease };
    l.exit = { effect: 'fade', duration: 0.4, ease: 'ease-out' };
    return l;
  };

  /** Makes a box fit round its text from now on (see fit.ts). */
  const wrap = (
    b: Layer,
    texts: Layer[],
    o: Pick<Wrap, 'pad' | 'anchor'> &
      Partial<Pick<Wrap, 'gaps' | 'maxW' | 'fixedW'>>,
  ) => {
    b.wrap = {
      texts: texts.map((t) => t.id),
      gaps: o.gaps ?? [],
      pad: o.pad,
      anchor: o.anchor,
      maxW: o.maxW ?? W - 2 * m,
      fixedW: o.fixedW ?? false,
      sig: signature(texts),
    };
  };
  /** Keeps a layer where it is now on another, as that one resizes. */
  const stick = (l: Layer, to: Layer, at: [number, number], matchH = false) => {
    l.stick = {
      to: to.id,
      at,
      dx: l.x - (to.x - to.w / 2 + at[0] * to.w),
      dy: l.y - (to.y - to.h / 2 + at[1] * to.h),
      matchH,
    };
  };

  return {
    W,
    H,
    m,
    text,
    box,
    make,
    fit,
    shadow,
    at,
    centred,
    when,
    wrap,
    stick,
  };
}

/** A bar with an accent stripe and two lines, in the lower left or right. */
function placeBar(
  project: Project,
  measure: Measure,
  side: 'left' | 'right',
): Layer[] {
  const { W, H, m, text, box, fit, at, when, wrap, stick } = kit(
    project,
    measure,
  );
  const right = side === 'right';
  const stripeW = 14;
  const pad = 36;
  const textW = Math.min(W - 2 * m, 1000) - stripeW - 2 * pad;
  const align = right ? 'right' : 'left';
  const title = text({
    name: 'Place',
    text: 'Lake of Two Rivers',
    size: 64,
    w: textW,
    align,
  });
  const sub = text({
    name: 'Region',
    text: 'Algonquin Park, Ontario',
    size: 40,
    weight: 400,
    fill: SOFT,
    w: textW,
    align,
  });
  fit(title);
  fit(sub);
  title.w = sub.w = Math.max(title.w, sub.w);
  const width = Math.max(title.w, sub.w) + stripeW + 2 * pad;
  const barH = Math.round(title.h + 8 + sub.h + 56);
  const top = H - m - barH;
  const edge = right ? W - m : m;
  const bar = at(box({ name: 'Bar', w: width, h: barH }), edge, top, right);
  const stripe = at(
    box({ name: 'Stripe', w: stripeW, h: barH, fill: ACCENT }),
    edge,
    top,
    right,
  );
  const textEdge = right ? edge - stripeW - pad : edge + stripeW + pad;
  at(title, textEdge, top + 28, right);
  at(sub, textEdge, top + 28 + title.h + 8, right);
  wrap(bar, [title, sub], {
    pad: right ? [pad, 28, stripeW + pad, 28] : [stripeW + pad, 28, pad, 28],
    gaps: [8],
    anchor: [right ? 'right' : 'left', 'bottom'],
    maxW: textW,
  });
  stick(stripe, bar, [right ? 1 : 0, 0.5], true);
  const slide = right ? 'slide-right' : 'slide-left';
  return [
    when(bar, 0, slide),
    when(stripe, 0, slide),
    when(title, 0.35, 'wipe', 0.5),
    when(sub, 0.55, 'fade', 0.5),
  ];
}

/** A rounded label with one line of words, at a corner. */
function pill(
  project: Project,
  measure: Measure,
  words: string,
  size: number,
  corner: 'bottom-left' | 'top-right',
): Layer[] {
  const { W, H, m, text, box, fit, at, when, wrap } = kit(project, measure);
  const padX = Math.round(size * 0.9);
  const label = fit(
    text({
      name: 'Info',
      text: words,
      size,
      w: W - 2 * m - 2 * padX,
      align: 'center',
      weight: 600,
    }),
  );
  const bg = box({
    name: 'Pill',
    w: label.w + 2 * padX,
    h: Math.round(label.h + size * 0.8),
    radius: 999,
  });
  const top = corner === 'top-right' ? m : H - m - bg.h;
  const fromRight = corner === 'top-right';
  const edge = fromRight ? W - m : m;
  at(bg, edge, top, fromRight);
  label.x = bg.x;
  label.y = bg.y;
  const padY = (bg.h - label.h) / 2;
  wrap(bg, [label], {
    pad: [padX, padY, padX, padY],
    anchor: fromRight ? ['right', 'top'] : ['left', 'bottom'],
    maxW: W - 2 * m - 2 * padX,
  });
  return [when(bg, 0, 'grow', 0.5, 'back'), when(label, 0.2, 'fade', 0.4)];
}

/** A made-up route for the map templates to show until a real one is loaded. */
export const SAMPLE_ROUTE: Route = {
  name: 'Sample route',
  points: [
    [47.9, -91.95],
    [47.912, -91.93],
    [47.918, -91.905],
    [47.935, -91.9],
    [47.942, -91.875],
    [47.958, -91.868],
    [47.962, -91.84],
    [47.978, -91.83],
  ],
  times: null,
  waypoints: [
    { name: 'Put-in', lat: 47.9, lon: -91.95 },
    { name: 'Camp', lat: 47.978, lon: -91.83 },
  ],
};

export const TEMPLATES: Template[] = [
  {
    id: 'trip-title',
    name: 'Trip title',
    category: 'Titles',
    build(project, measure) {
      const { W, H, m, text, make, shadow, centred, when } = kit(
        project,
        measure,
      );
      const width = Math.min(W - 2 * m, 1500);
      const title = text({
        name: 'Title',
        text: 'Paddling the Boundary Waters',
        font: DISPLAY,
        size: 120,
        w: width,
        align: 'center',
        ...shadow,
        shadowX: 6,
        shadowY: 6,
      });
      const rule = make('line', {
        name: 'Rule',
        w: 240,
        h: 20,
        stroke: ACCENT,
        strokeWidth: 8,
      });
      const sub = text({
        name: 'Subtitle',
        text: 'Five days, three lakes, one canoe',
        size: 52,
        weight: 500,
        w: width,
        align: 'center',
        ...shadow,
        shadowX: 3,
        shadowY: 3,
      });
      const total = title.h + 30 + rule.h + 30 + sub.h;
      const top = (H - total) / 2;
      centred(title, top);
      centred(rule, top + title.h + 30);
      centred(sub, top + title.h + 30 + rule.h + 30);
      return [
        when(title, 0, 'grow', 0.8),
        when(rule, 0.5, 'wipe', 0.5),
        when(sub, 0.8, 'fade', 0.6),
      ];
    },
  },
  {
    id: 'episode-band',
    name: 'Episode band',
    category: 'Titles',
    build(project, measure) {
      const { W, H, m, text, box, at, when, wrap } = kit(project, measure);
      const pad = Math.round(m * 1.5);
      const label = text({
        name: 'Episode',
        text: 'EPISODE 12',
        size: 40,
        weight: 900,
        fill: ACCENT,
        w: W - 2 * pad,
      });
      const title = text({
        name: 'Title',
        text: 'Day 1: Put-in at Lake One',
        size: 96,
        w: W - 2 * pad,
      });
      const bandH = Math.round(label.h + 10 + title.h + 80);
      const top = Math.round(H * 0.62 - bandH / 2);
      const band = at(box({ name: 'Band', w: W, h: bandH }), 0, top);
      at(label, pad, top + 40);
      at(title, pad, top + 40 + label.h + 10);
      wrap(band, [label, title], {
        pad: [pad, 40, pad, 40],
        gaps: [10],
        anchor: ['left', 'center'],
        fixedW: true,
      });
      return [
        when(band, 0, 'wipe', 0.6, 'ease-in-out'),
        when(label, 0.4, 'fade', 0.4),
        when(title, 0.5, 'slide-left', 0.7),
      ];
    },
  },
  {
    id: 'chapter',
    name: 'Chapter heading',
    category: 'Titles',
    build(project, measure) {
      const { W, H, m, text, shadow, centred, when } = kit(project, measure);
      const width = Math.min(W - 2 * m, 1500);
      const part = text({
        name: 'Part',
        text: 'PART 2',
        size: 52,
        weight: 900,
        fill: ACCENT,
        w: width,
        align: 'center',
        ...shadow,
        shadowX: 3,
        shadowY: 3,
      });
      const title = text({
        name: 'Chapter',
        text: 'The Big Crossing',
        font: DISPLAY,
        size: 130,
        w: width,
        align: 'center',
        ...shadow,
        shadowX: 6,
        shadowY: 6,
      });
      const top = (H - part.h - 16 - title.h) / 2;
      centred(part, top);
      centred(title, top + part.h + 16);
      return [when(part, 0, 'fade', 0.5), when(title, 0.3, 'typewriter', 1.1)];
    },
  },
  {
    id: 'place-left',
    name: 'Place, lower left',
    category: 'Lower thirds',
    build: (p, measure) => placeBar(p, measure, 'left'),
  },
  {
    id: 'place-right',
    name: 'Place, lower right',
    category: 'Lower thirds',
    build: (p, measure) => placeBar(p, measure, 'right'),
  },
  {
    id: 'name-left',
    name: 'Name, lower left',
    category: 'Lower thirds',
    build(project, measure) {
      const { W, H, m, text, make, shadow, at, when } = kit(project, measure);
      const width = Math.min(W - 2 * m, 800);
      const name = text({
        name: 'Name',
        text: 'Your Name',
        size: 72,
        w: width,
        ...shadow,
      });
      const rule = make('line', {
        name: 'Underline',
        w: 200,
        h: 16,
        stroke: ACCENT,
        strokeWidth: 8,
      });
      const role = text({
        name: 'Role',
        text: 'Solo canoe tripper',
        size: 40,
        weight: 500,
        w: width,
        ...shadow,
        shadowX: 3,
        shadowY: 3,
      });
      const top = H - m - (name.h + 10 + rule.h + 10 + role.h);
      at(name, m, top);
      at(rule, m, top + name.h + 10);
      at(role, m, top + name.h + 10 + rule.h + 10);
      return [
        when(name, 0, 'slide-left', 0.7),
        when(rule, 0.4, 'wipe', 0.4),
        when(role, 0.6, 'fade', 0.5),
      ];
    },
  },
  {
    id: 'trip-stats',
    name: 'Trip stats, lower left',
    category: 'Lower thirds',
    build: (p, measure) =>
      pill(p, measure, 'DAY 3  ·  18 km  ·  4 portages', 44, 'bottom-left'),
  },
  {
    id: 'conditions',
    name: 'Conditions, top right',
    category: 'Lower thirds',
    build: (p, measure) =>
      pill(p, measure, 'Sept 14  ·  8°C  ·  Wind NW 15 km/h', 36, 'top-right'),
  },
  {
    id: 'portage',
    name: 'Portage tag',
    category: 'Callouts',
    build(project, measure) {
      const { W, H, m, text, box, fit, at, when, wrap } = kit(project, measure);
      const label = text({
        name: 'Label',
        text: 'PORTAGE',
        size: 40,
        weight: 900,
        fill: INK,
        w: W / 2,
      });
      const length = text({
        name: 'Length',
        text: '640 m',
        size: 80,
        weight: 700,
        fill: INK,
        w: W / 2,
      });
      fit(label);
      fit(length);
      label.w = length.w = Math.max(label.w, length.w);
      const width = label.w + 60;
      const tagH = Math.round(label.h + 4 + length.h + 56);
      const top = H - m - tagH;
      const tag = at(
        box({ name: 'Tag', w: width, h: tagH, fill: ACCENT, radius: 14 }),
        W - m,
        top,
        true,
      );
      at(label, tag.x - width / 2 + 30, top + 28);
      at(length, tag.x - width / 2 + 30, top + 28 + label.h + 4);
      wrap(tag, [label, length], {
        pad: [30, 28, 30, 28],
        gaps: [4],
        anchor: ['right', 'bottom'],
        maxW: W / 2,
      });
      return [
        when(tag, 0, 'pop', 0.5, 'back'),
        when(label, 0.25, 'fade', 0.3),
        when(length, 0.35, 'fade', 0.3),
      ];
    },
  },
  {
    id: 'gear',
    name: 'Gear callout',
    category: 'Callouts',
    build(project, measure) {
      const { W, H, m, text, box, make, fit, at, when, wrap, stick } = kit(
        project,
        measure,
      );
      const pad = 28;
      const most = Math.min(W - 2 * m, 640);
      const title = text({
        name: 'Item',
        text: 'Kevlar solo canoe',
        size: 48,
        w: most - 2 * pad,
      });
      const detail = text({
        name: 'Detail',
        text: '15 kg  ·  4.9 m',
        size: 36,
        weight: 400,
        fill: SOFT,
        w: most - 2 * pad,
      });
      fit(title);
      fit(detail);
      title.w = detail.w = Math.max(title.w, detail.w);
      const width = title.w + 2 * pad;
      const cardH = Math.round(title.h + 6 + detail.h + 2 * pad);
      const left = Math.min(W - m - width, Math.round(W * 0.52));
      const top = Math.round(H * 0.22);
      const card = at(
        box({ name: 'Card', w: width, h: cardH, radius: 14 }),
        left,
        top,
      );
      at(title, left + pad, top + pad);
      at(detail, left + pad, top + pad + title.h + 6);
      // The arrow leaves the card's lower-left corner, pointing down and to the left.
      const len = 260;
      const dir = (135 * Math.PI) / 180;
      const tail = { x: left + 50, y: top + cardH + 16 };
      const arrow = make('arrow', {
        name: 'Arrow',
        w: len,
        h: 64,
        stroke: ACCENT,
        strokeWidth: 12,
        rotation: 135,
        x: tail.x + (Math.cos(dir) * len) / 2,
        y: tail.y + (Math.sin(dir) * len) / 2,
      });
      wrap(card, [title, detail], {
        pad: [pad, pad, pad, pad],
        gaps: [6],
        anchor: ['left', 'top'],
        maxW: most - 2 * pad,
      });
      stick(arrow, card, [0, 1]);
      return [
        when(card, 0, 'grow', 0.5, 'back'),
        when(title, 0.15, 'fade', 0.3),
        when(detail, 0.25, 'fade', 0.3),
        when(arrow, 0.45, 'wipe', 0.4),
      ];
    },
  },
  {
    id: 'tip',
    name: 'Paddling tip',
    category: 'Callouts',
    build(project, measure) {
      const { W, m, text, box, fit, at, when, wrap, stick } = kit(
        project,
        measure,
      );
      const tagW = 130;
      const pad = 28;
      const words = fit(
        text({
          name: 'Tip',
          text: 'Kneel low in rough water: it keeps the canoe steady.',
          size: 44,
          weight: 500,
          w: Math.min(W - 2 * m - tagW, 900) - 2 * pad,
        }),
      );
      const width = words.w + 2 * pad;
      const h = Math.round(words.h + 2 * pad);
      const tag = at(box({ name: 'Tag', w: tagW, h, fill: ACCENT }), m, m);
      const label = text({
        name: 'Label',
        text: 'TIP',
        size: 44,
        weight: 900,
        fill: INK,
        w: tagW,
        align: 'center',
      });
      label.x = tag.x;
      label.y = tag.y;
      const card = at(box({ name: 'Card', w: width, h }), m + tagW, m);
      at(words, m + tagW + pad, m + pad);
      wrap(card, [words], {
        pad: [pad, pad, pad, pad],
        anchor: ['left', 'top'],
        maxW: Math.min(W - 2 * m - tagW, 900) - 2 * pad,
      });
      stick(tag, card, [0, 0.5], true);
      stick(label, tag, [0.5, 0.5]);
      return [
        when(tag, 0, 'pop', 0.45, 'back'),
        when(label, 0.15, 'fade', 0.3),
        when(card, 0.3, 'wipe', 0.5),
        when(words, 0.6, 'fade', 0.4),
      ];
    },
  },
  {
    id: 'caption',
    name: 'Caption',
    category: 'Callouts',
    build(project, measure) {
      const { W, H, m, text, centred, when } = kit(project, measure);
      const caption = text({
        name: 'Caption',
        text: 'The wind picked up just after lunch.',
        size: 56,
        w: W - 4 * m,
        align: 'center',
        stroke: INK,
        strokeWidth: 5,
      });
      centred(caption, H - Math.round(m * 1.6) - caption.h);
      return [when(caption, 0, 'fade', 0.25)];
    },
  },
  {
    id: 'route-inset',
    name: 'Route, lower right',
    category: 'Maps',
    build(project, measure) {
      const { W, H, m, text, make, shadow, at, when } = kit(project, measure);
      const w = Math.round(Math.min(W, H * 1.6) * 0.3);
      const h = Math.round(w * 0.75);
      const route = at(
        make('route', {
          name: 'Route',
          route: structuredClone(SAMPLE_ROUTE),
          w,
          h,
          fill: INK,
          radius: 16,
          size: 34,
          strokeWidth: 7,
        }),
        W - m,
        H - m - h,
        true,
      );
      const label = text({
        name: 'Label',
        text: 'TODAY\u2019S ROUTE',
        size: 30,
        weight: 900,
        fill: ACCENT,
        w,
        ...shadow,
        shadowX: 3,
        shadowY: 3,
      });
      at(label, W - m - w, H - m - h - 10 - label.h);
      return [when(route, 0, 'fade', 0.6), when(label, 0.2, 'fade', 0.5)];
    },
  },
  {
    id: 'day-map',
    name: 'Day map',
    category: 'Maps',
    build(project, measure) {
      const { W, H, m, text, make, shadow, at, when } = kit(project, measure);
      const title = text({
        name: 'Title',
        text: 'Day 2: Lake One to Lake Four',
        font: DISPLAY,
        size: 88,
        w: W - 2 * m,
        ...shadow,
        shadowX: 5,
        shadowY: 5,
      });
      at(title, m, m);
      const top = m + title.h + 20;
      const route = at(
        make('route', {
          name: 'Route',
          route: structuredClone(SAMPLE_ROUTE),
          w: W - 2 * m,
          h: H - m - top,
          strokeWidth: 12,
          size: 56,
        }),
        m,
        top,
      );
      return [when(title, 0, 'fade', 0.6), when(route, 0.3, 'fade', 0.6)];
    },
  },
  {
    id: 'thanks',
    name: 'Thanks for watching',
    category: 'Endings',
    build(project, measure) {
      const { W, H, m, text, box, fit, shadow, centred, when, wrap } = kit(
        project,
        measure,
      );
      const title = text({
        name: 'Thanks',
        text: 'Thanks for paddling along',
        font: DISPLAY,
        size: 104,
        w: Math.min(W - 2 * m, 1500),
        align: 'center',
        ...shadow,
        shadowX: 6,
        shadowY: 6,
      });
      const ask = fit(
        text({
          name: 'Ask',
          text: 'Subscribe for the next trip',
          size: 48,
          fill: INK,
          w: W - 2 * m - 100,
          align: 'center',
        }),
      );
      const button = box({
        name: 'Button',
        w: ask.w + 100,
        h: Math.round(ask.h + 44),
        fill: ACCENT,
        radius: 999,
      });
      const top = Math.round(H * 0.3);
      centred(title, top);
      centred(button, top + title.h + 50);
      ask.x = button.x;
      ask.y = button.y;
      const padY = (button.h - ask.h) / 2;
      wrap(button, [ask], {
        pad: [50, padY, 50, padY],
        anchor: ['center', 'top'],
        maxW: W - 2 * m - 100,
      });
      return [
        when(title, 0, 'fade', 0.7),
        when(button, 0.6, 'pop', 0.5, 'back'),
        when(ask, 0.8, 'fade', 0.3),
      ];
    },
  },
  {
    id: 'next',
    name: 'Next episode',
    category: 'Endings',
    build(project, measure) {
      // At the top, leaving the lower part free for YouTube's end screen.
      const { W, m, text, shadow, at, when } = kit(project, measure);
      const width = Math.min(W - 2 * m, 1400);
      const label = text({
        name: 'Label',
        text: 'NEXT TIME',
        size: 44,
        weight: 900,
        fill: ACCENT,
        w: width,
        ...shadow,
        shadowX: 3,
        shadowY: 3,
      });
      const title = text({
        name: 'Title',
        text: 'Day 2: The Portage Trail',
        font: DISPLAY,
        size: 96,
        w: width,
        ...shadow,
        shadowX: 6,
        shadowY: 6,
      });
      const top = Math.round(m * 1.2);
      at(label, m, top);
      at(title, m, top + label.h + 10);
      return [
        when(label, 0, 'fade', 0.4),
        when(title, 0.25, 'slide-left', 0.7),
      ];
    },
  },
];

/** Whether the project is as it started: just the sample title, untouched. */
export function isUntouched(project: Project): boolean {
  const [l] = project.layers;
  return (
    project.layers.length === 1 && l.kind === 'text' && l.text === 'Your title'
  );
}
