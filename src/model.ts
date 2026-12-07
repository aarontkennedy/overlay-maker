// A project: a frame of a chosen shape on a key colour, and the layers drawn on it. Layers
// are in frame units (the frame's short side is 1080), positioned by their centre, and drawn
// in order: the first is at the back.
import type { Bounds, MapStyle } from './basemap';
import type { Pacing, Route, Units } from './route';

export const ASPECTS = {
  '16:9': { w: 1920, h: 1080, label: '16:9 Landscape' },
  '9:16': { w: 1080, h: 1920, label: '9:16 Vertical' },
  '1:1': { w: 1080, h: 1080, label: '1:1 Square' },
  '4:5': { w: 1080, h: 1350, label: '4:5 Portrait' },
  '4:3': { w: 1440, h: 1080, label: '4:3 Classic' },
} as const;
export type AspectId = keyof typeof ASPECTS;

/** Export sizes: how many pixels per frame unit. */
export const SIZES = { 1: '1080p', 2: '4K' } as const;
export type Scale = keyof typeof SIZES;

export const KEYS = [
  { name: 'Green', value: '#00ff00' },
  { name: 'Blue', value: '#0000ff' },
] as const;

export type Kind =
  'text' | 'rect' | 'ellipse' | 'line' | 'arrow' | 'image' | 'video' | 'route';

/** A video file a layer plays: what it is, to find it again, and its size and length. */
export interface Media {
  name: string;
  size: number;
  /** Seconds. */
  duration: number;
  width: number;
  height: number;
}

export const EFFECTS = {
  none: 'None',
  fade: 'Fade',
  'slide-left': 'Slide from left',
  'slide-right': 'Slide from right',
  'slide-up': 'Slide from top',
  'slide-down': 'Slide from bottom',
  pop: 'Pop',
  grow: 'Grow',
  wipe: 'Wipe',
  typewriter: 'Typewriter',
} as const;
export type Effect = keyof typeof EFFECTS;

export const EASES = {
  'ease-out': 'Smooth',
  'ease-in-out': 'Gentle',
  linear: 'Steady',
  back: 'Bounce',
} as const;
export type Ease = keyof typeof EASES;

export interface Transition {
  effect: Effect;
  /** Seconds. */
  duration: number;
  ease: Ease;
}

export type Align = 'left' | 'center' | 'right';

/**
 * A box that fits round some text (in templates): the text layers it holds, stacked
 * `gaps` apart; padding (left, top, right, bottom); the edges that stay put when it
 * resizes; the widest the text may grow; whether its width is fixed; and the words it was
 * last fitted to.
 */
export interface Wrap {
  texts: string[];
  gaps: number[];
  pad: [number, number, number, number];
  anchor: ['left' | 'center' | 'right', 'top' | 'center' | 'bottom'];
  maxW: number;
  fixedW: boolean;
  sig: string;
}

/**
 * A layer kept at a place on another (a bar's stripe, a tag beside a card): `at` is the
 * point on that layer's box (0 to 1 across and down), `dx` and `dy` the distance from it to
 * this layer's centre, and `matchH` keeps the two the same height.
 */
export interface Stick {
  to: string;
  at: [number, number];
  dx: number;
  dy: number;
  matchH: boolean;
}

export interface Layer {
  id: string;
  kind: Kind;
  name: string;
  hidden: boolean;
  /** Centre, size and turn (degrees clockwise). */
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  opacity: number;
  /** '' for none. Lines and arrows draw in `stroke`. */
  fill: string;
  stroke: string;
  strokeWidth: number;
  /** Rounded corners on boxes. */
  radius: number;
  /** A hard drop shadow (no blur, so the key colour never shows through it). */
  shadow: boolean;
  shadowColor: string;
  shadowX: number;
  shadowY: number;
  text: string;
  font: string;
  size: number;
  weight: number;
  italic: boolean;
  align: Align;
  lineHeight: number;
  /** The image's id in the store. */
  asset: string;
  /** Layers with the same group move together on the frame ('' for none). */
  group: string;
  /** Template boxes that fit round their text, and layers kept beside them. */
  wrap: Wrap | null;
  stick: Stick | null;
  /** Video: the file, the point in it shown at the layer's start (seconds), and how it fills
   * its box (zoom 1 or more, pan -1 to 1 across and down). A video layer can hold a still
   * photo instead: then it has no `media`, and the photo is in `asset`. */
  media: Media | null;
  clipIn: number;
  zoom: number;
  panX: number;
  panY: number;
  /** Route: the track, drawn in `stroke` at `strokeWidth` over `fill`; how it's paced; the
   * distance counter's units; whether the route ahead shows faintly and waypoints are named;
   * how long it holds once drawn (seconds); and the colour of its words. */
  route: Route | null;
  pacing: Pacing;
  units: Units;
  ghost: boolean;
  labels: boolean;
  hold: number;
  ink: string;
  /** Route: the map under it; the area its picture (in `asset`) covers, and which map that
   * picture is. */
  map: MapStyle;
  mapBounds: Bounds | null;
  mapOf: MapStyle;
  /** Seconds from the start of the video. */
  start: number;
  end: number;
  enter: Transition;
  exit: Transition;
}

export interface Project {
  id: string;
  name: string;
  aspect: AspectId;
  scale: Scale;
  key: string;
  /** Seconds. */
  duration: number;
  fps: 30 | 60;
  layers: Layer[];
  updated: number;
}

export const uid = () =>
  Math.random().toString(36).slice(2, 10) + Date.now().toString(36);

export const frameOf = (p: Pick<Project, 'aspect'>) => ASPECTS[p.aspect];

const NAMES: Record<Kind, string> = {
  text: 'Text',
  rect: 'Box',
  ellipse: 'Circle',
  line: 'Line',
  arrow: 'Arrow',
  image: 'Image',
  video: 'Video',
  route: 'Route',
};

/** A new layer of a kind, in the middle of the frame, showing for the whole video. */
export function newLayer(kind: Kind, project: Project): Layer {
  const { w: fw, h: fh } = frameOf(project);
  const base: Layer = {
    id: uid(),
    kind,
    name: NAMES[kind],
    hidden: false,
    x: fw / 2,
    y: fh / 2,
    w: 400,
    h: 240,
    rotation: 0,
    opacity: 1,
    fill: '#ffffff',
    stroke: '#111111',
    strokeWidth: 0,
    radius: 0,
    shadow: false,
    shadowColor: '#000000',
    shadowX: 6,
    shadowY: 6,
    text: '',
    font: 'Helvetica Neue',
    size: 96,
    weight: 700,
    italic: false,
    align: 'center',
    lineHeight: 1.15,
    asset: '',
    group: '',
    wrap: null,
    stick: null,
    media: null,
    clipIn: 0,
    zoom: 1,
    panX: 0,
    panY: 0,
    route: null,
    pacing: 'distance',
    units: 'km',
    ghost: true,
    labels: true,
    hold: 1,
    ink: '#ffffff',
    map: 'none',
    mapBounds: null,
    mapOf: 'none',
    start: 0,
    end: project.duration,
    enter: { effect: 'fade', duration: 0.5, ease: 'ease-out' },
    exit: { effect: 'fade', duration: 0.5, ease: 'ease-out' },
  };
  switch (kind) {
    case 'text':
      return { ...base, text: 'Your title', w: 900, h: 110, strokeWidth: 0 };
    case 'rect':
      return { ...base, fill: '#111111', radius: 16 };
    case 'ellipse':
      return { ...base, w: 240, fill: '#ffcc00' };
    case 'line':
      return { ...base, h: 40, stroke: '#ffffff', strokeWidth: 10 };
    case 'arrow':
      return { ...base, h: 80, stroke: '#ffcc00', strokeWidth: 14 };
    case 'image':
      return {
        ...base,
        fill: '',
        enter: { ...base.enter },
        exit: { ...base.exit },
      };
    case 'video': {
      // Fills the frame, cutting in and out; the dark fill shows until it has a clip.
      const { w, h } = frameOf(project);
      return {
        ...base,
        w,
        h,
        fill: '#1d2027',
        stroke: '#ffffff',
        enter: { effect: 'none', duration: 0.5, ease: 'ease-out' },
        exit: { effect: 'none', duration: 0.5, ease: 'ease-out' },
      };
    }
    case 'route': {
      // Fills the frame on the key colour; resize it for an inset.
      const { w, h } = frameOf(project);
      return {
        ...base,
        w,
        h,
        fill: '',
        stroke: '#ff8a00',
        strokeWidth: 10,
        size: 56,
        shadow: true,
        shadowColor: '#15181c',
        shadowX: 3,
        shadowY: 3,
      };
    }
  }
}

export function newProject(name = 'Untitled'): Project {
  const project: Project = {
    id: uid(),
    name,
    aspect: '16:9',
    scale: 1,
    key: KEYS[0].value,
    duration: 5,
    fps: 30,
    layers: [],
    updated: Date.now(),
  };
  const title = newLayer('text', project);
  title.y = 820;
  project.layers.push(title);
  return project;
}

/** Changes the frame's shape, keeping each layer the same distance from the centre. */
export function setAspect(project: Project, aspect: AspectId): void {
  const a = frameOf(project);
  const b = ASPECTS[aspect];
  for (const l of project.layers) {
    l.x += (b.w - a.w) / 2;
    l.y += (b.h - a.h) / 2;
  }
  project.aspect = aspect;
}

/** How long a video layer can play: its clip from where it starts in it (no limit, for others). */
/** A video layer holding a still photo rather than a clip. */
export const isStill = (l: Layer) =>
  l.kind === 'video' && !l.media && !!l.asset;

export function clipRoom(l: Layer): number {
  return l.media ? l.media.duration - l.clipIn : Infinity;
}

/** When a video layer's clip runs out, on the timeline (never, for other layers). */
export function clipEnds(l: Layer): number {
  return l.start + clipRoom(l);
}

/**
 * Changes the video's length. Layers that ran to the end still do, except that a clip grows
 * no further than its file; nothing runs past the end.
 */
export function setDuration(project: Project, seconds: number): void {
  const d = Math.min(600, Math.max(0.5, Math.round(seconds * 10) / 10));
  for (const l of project.layers) {
    const toEnd = Math.abs(l.end - project.duration) < 1e-6;
    if (toEnd && d > l.end) l.end = Math.max(l.end, Math.min(d, clipEnds(l)));
    if (l.end > d) l.end = d;
    if (l.start > l.end - 0.1) l.start = Math.max(0, l.end - 0.1);
  }
  project.duration = d;
}

/** A copy of a layer, a little down and to the right, on its own. */
export function duplicateLayer(l: Layer): Layer {
  return {
    ...structuredClone(l),
    id: uid(),
    group: '',
    wrap: null,
    stick: null,
    x: l.x + 30,
    y: l.y + 30,
    name: `${l.name} copy`,
  };
}

/** Fills in anything a project saved by an older version lacks. */
export function upgrade(p: Project): Project {
  const blank = newProject();
  const project: Project = { ...blank, ...p, layers: [] };
  project.layers = p.layers.map((l) => ({
    ...newLayer(l.kind, project),
    ...l,
  }));
  return project;
}

/** A layer's file-name-safe name. */
export const fileName = (name: string) =>
  name
    .trim()
    .replace(/[^\w\- ]+/g, '')
    .replace(/\s+/g, '-') || 'overlay';
