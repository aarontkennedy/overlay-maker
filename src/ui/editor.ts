// The editor: the frame in the middle, tools to the left, the selected layer's settings to the
// right, the timeline below. Changes save themselves.
import { ABOUT_HTML } from '../about';
import { spans, stateAt } from '../anim';
import { download, exportMp4, exportPng, Cancelled } from '../exporter';
import {
  HANDLES,
  hit,
  resize,
  snapCentre,
  toLocal,
  turnTo,
  type Handle,
  type Point,
} from '../geometry';
import {
  GAPS,
  LABELS,
  LAYOUTS,
  labelled,
  type LabelId,
  type LayoutId,
} from '../grid';
import { refit } from '../fit';
import { History } from '../history';
import {
  parseCoords,
  parseGpx,
  prepare,
  RouteError,
  simplify,
  type Route,
} from '../route';
import { copyLink, emailLink, openShareSheet } from '../share';
import { makeMap, MapError } from './maps';
import {
  ASPECTS,
  KEYS,
  SIZES,
  duplicateLayer,
  fileName,
  frameOf,
  isStill,
  newLayer,
  newProject,
  setAspect,
  setDuration,
  uid,
  type AspectId,
  type Kind,
  type Layer,
  type Project,
  type Scale,
} from '../model';
import { drawFrame, drawLayer, layoutText, routeRoom } from '../render';
import {
  CATEGORIES,
  TEMPLATES,
  isUntouched,
  type Template,
} from '../templates';
import {
  deleteProject,
  lastProjectId,
  listProjects,
  loadAsset,
  loadProject,
  saveAsset,
  saveProject,
} from '../store';
import { h, iconFor } from './dom';
import { buildPanel } from './panel';
import { Videos, forgetUnused } from './videos';
import { buildTimeline } from './timeline';

const TOOLS: { kind: Kind; label: string }[] = [
  { kind: 'text', label: 'Text' },
  { kind: 'rect', label: 'Box' },
  { kind: 'ellipse', label: 'Circle' },
  { kind: 'line', label: 'Line' },
  { kind: 'arrow', label: 'Arrow' },
  { kind: 'image', label: 'Image' },
  { kind: 'video', label: 'Video' },
  { kind: 'route', label: 'Route' },
];

const isVideoFile = (f: File) =>
  f.type.startsWith('video/') || /\.(mov|mp4|m4v)$/i.test(f.name);
const isImageFile = (f: File) =>
  f.type.startsWith('image/') || /\.svg$/i.test(f.name);

async function loadImage(
  blob: Blob,
): Promise<CanvasImageSource & { width: number; height: number }> {
  try {
    return await createImageBitmap(blob);
  } catch {
    // SVGs, in some browsers, only load as an image element.
    const img = new Image();
    img.src = URL.createObjectURL(blob);
    await img.decode();
    return img;
  }
}

type Drag =
  | { mode: 'move'; start: Layer; p0: Point; mates: Layer[] }
  | { mode: 'resize'; start: Layer; handle: Handle }
  | { mode: 'rotate'; start: Layer };

export class Editor {
  project: Project;
  selected: string | null = null;
  time = 0;
  playing = false;
  /** Images by asset id, and each video layer's current frame by layer id. */
  images = new Map<string, CanvasImageSource>();
  videos = new Videos(() => this.draw());
  history: History<Project>;

  readonly root: HTMLElement;
  private canvas = h('canvas', {
    class: 'view',
    'aria-label': 'Overlay preview',
  });
  private frameEl = h('div', { class: 'frame' });
  private overlay = h('div', { class: 'overlay' });
  private stageEl = h('div', { class: 'stage' });
  private panelEl = h('aside', {
    class: 'panel',
    'aria-label': 'Layer settings',
  });
  private timelineEl = h('section', {
    class: 'timeline',
    'aria-label': 'Timeline',
  });
  private nameInput = h('input', {
    class: 'project-name',
    'aria-label': 'Project name',
    maxlength: 80,
  });
  private undoBtn = h(
    'button',
    {
      class: 'icon-btn',
      title: 'Undo',
      'aria-label': 'Undo',
      onclick: () => this.undo(),
    },
    iconFor('undo'),
  );
  private redoBtn = h(
    'button',
    {
      class: 'icon-btn',
      title: 'Redo',
      'aria-label': 'Redo',
      onclick: () => this.redo(),
    },
    iconFor('redo'),
  );
  private aspectSel = h('select', { 'aria-label': 'Frame shape' });
  private sizeSel = h('select', { 'aria-label': 'Size' });
  private keySel = h('select', { 'aria-label': 'Key colour' });
  private keyColor = h('input', {
    type: 'color',
    'aria-label': 'Custom key colour',
  });
  private fileInput = h('input', {
    type: 'file',
    accept: 'image/*',
    multiple: true,
    hidden: true,
  });
  private videoInput = h('input', {
    type: 'file',
    // A cell takes a still photo as well as a clip.
    accept: 'video/*,image/*',
    multiple: true,
    hidden: true,
  });
  private gpxInput = h('input', {
    type: 'file',
    accept: '.gpx,application/gpx+xml',
    hidden: true,
  });
  /** The route layer a chosen GPX file goes to (or none, for a new one). */
  private routeTarget: string | null = null;
  /** The video layer a chosen file goes to (or none, to fill empty cells). */
  private videoTarget: string | null = null;
  private css = 1; // CSS pixels per frame unit
  private drag: Drag | null = null;
  private guides = { x: false, y: false };
  private dirty = false;
  private saveTimer = 0;
  private commitTimer = 0;
  private lastTick = 0;
  private panel: { rebuild(): void; sync(): void };
  private timeline: { update(): void };
  private measure = document.createElement('canvas').getContext('2d')!;

  constructor(root: HTMLElement, project: Project) {
    this.root = root;
    this.project = project;
    this.history = new History(project);
    this.time = this.restTime();
    root.replaceChildren(
      this.topBar(),
      h('main', { class: 'work' }, this.tools(), this.stage(), this.panelEl),
      this.timelineEl,
    );
    this.panel = buildPanel(this, this.panelEl);
    this.timeline = buildTimeline(this, this.timelineEl);
    this.bindKeys();
    this.syncTop();
    this.panel.rebuild();
    this.timeline.update();
    this.draw();
  }

  /** A moment to show while editing: after the transitions in, if there's time. */
  restTime(): number {
    return Math.min(1, this.project.duration / 2);
  }

  get frame() {
    return frameOf(this.project);
  }

  layer(id = this.selected): Layer | undefined {
    return this.project.layers.find((l) => l.id === id);
  }

  /** After any change: redraw, and save and record it for undo once it settles. */
  changed(opts: { structure?: boolean; panel?: boolean } = {}): void {
    this.project.updated = Date.now();
    // Template boxes follow their words.
    refit(this.project.layers, this.measureText);
    this.draw();
    if (opts.structure) this.panel.rebuild();
    else if (opts.panel !== false) this.panel.sync();
    this.timeline.update();
    clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(
      () => void saveProject(this.project),
      400,
    );
    clearTimeout(this.commitTimer);
    this.commitTimer = window.setTimeout(() => this.commit(), 350);
  }

  commit(): void {
    clearTimeout(this.commitTimer);
    this.history.commit(this.project);
    this.syncUndo();
  }

  select(id: string | null): void {
    if (this.selected === id) return;
    this.selected = id;
    this.panel.rebuild();
    this.timeline.update();
    this.draw();
  }

  setTime(t: number): void {
    this.time = Math.min(this.project.duration, Math.max(0, t));
    this.timeline.update();
    this.draw();
  }

  /** Replaces the whole project (open, undo, redo). */
  load(project: Project, fresh: boolean): void {
    this.project = project;
    if (fresh) {
      this.history = new History(project);
      this.selected = null;
      this.time = this.restTime();
      void this.loadImages();
    }
    if (!this.layer()) this.selected = null;
    this.time = Math.min(this.time, project.duration);
    this.syncTop();
    this.syncUndo();
    this.panel.rebuild();
    this.timeline.update();
    this.fit();
    this.draw();
  }

  async loadImages(): Promise<void> {
    await this.videos.restore(this.project);
    for (const l of this.project.layers) {
      if (
        (l.kind !== 'image' && l.kind !== 'route' && !isStill(l)) ||
        !l.asset ||
        this.images.has(l.asset)
      )
        continue;
      const blob = await loadAsset(l.asset);
      if (blob) this.images.set(l.asset, await loadImage(blob));
    }
    this.draw();
  }

  // Layers

  /** A text layer's widest line and height. */
  measureText = (l: Layer) => {
    const { lines, height } = layoutText(this.measure, l);
    const w = Math.max(...lines.map((s) => this.measure.measureText(s).width));
    return { w, h: height };
  };

  /** The other layers in a layer's group. */
  mates(l: Layer): Layer[] {
    return l.group
      ? this.project.layers.filter((m) => m.group === l.group && m !== l)
      : [];
  }

  /** Lets a group's layers move on their own, and their boxes stop following their words. */
  ungroup(group: string): void {
    for (const l of this.project.layers)
      if (l.group === group)
        Object.assign(l, { group: '', wrap: null, stick: null });
    this.changed({ structure: true });
  }

  /**
   * Puts a grid or template in. Over work already there, asks whether to add it on top,
   * replace the work (undo brings it back), or start a new project with it.
   */
  place(apply: () => void): void {
    const p = this.project;
    if (p.layers.length === 0 || isUntouched(p)) return apply();
    const choose = (how: () => Promise<void> | void) => async () => {
      d.close();
      await how();
      apply();
    };
    const d = this.dialog(
      'This video has layers',
      h(
        'div',
        { class: 'row choices' },
        h('button', { class: 'btn', onclick: choose(() => {}) }, 'Add on top'),
        h(
          'button',
          {
            class: 'btn',
            onclick: choose(() => {
              this.project.layers = [];
              this.selected = null;
            }),
          },
          'Replace',
        ),
        h(
          'button',
          { class: 'btn primary', onclick: choose(() => this.newProject()) },
          'New project',
        ),
      ),
    );
  }

  /** Starts an empty project in the same frame shape, size and key colour. */
  async newProject(): Promise<void> {
    const p = newProject();
    setAspect(p, this.project.aspect);
    p.scale = this.project.scale;
    p.key = this.project.key;
    await saveProject(p);
    this.load(p, true);
  }

  /** Adds a template's layers, in place of the starting sample title if it's untouched. */
  addTemplate(t: Template): void {
    const layers = t.build(this.project, this.measureText);
    if (isUntouched(this.project)) this.project.layers = [];
    this.project.layers.push(...layers);
    this.selected = layers.find((l) => l.kind === 'text')?.id ?? layers[0].id;
    // Show it once everything has come in, routes drawn in full.
    const t0 = Math.max(
      ...layers.map((l) =>
        l.kind === 'route'
          ? l.end - spans(l)[1] - l.hold
          : l.start + spans(l)[0],
      ),
    );
    this.time = Math.min(this.project.duration, t0 + 0.05);
    this.changed({ structure: true });
  }

  add(kind: Kind): void {
    if (kind === 'image') {
      this.fileInput.click();
      return;
    }
    if (kind === 'video') {
      this.chooseVideo(null);
      return;
    }
    const l = newLayer(kind, this.project);
    // A route fills the frame, so it takes the untouched sample title's place.
    if (kind === 'route' && isUntouched(this.project)) this.project.layers = [];
    this.insert(l);
  }

  private insert(l: Layer): void {
    this.project.layers.push(l);
    this.selected = l.id;
    if (!stateAt(l, this.time, this.frame).visible)
      this.time = Math.min(
        l.end - 0.01,
        l.start + Math.min(1, (l.end - l.start) / 2),
      );
    this.changed({ structure: true });
  }

  async addImage(blob: Blob, name = 'Image'): Promise<void> {
    const kept = await this.keepImage(blob, name);
    if (!kept) return;
    const { id, img } = kept;
    const l = newLayer('image', this.project);
    const { w, h } = this.frame;
    const k = Math.min((w * 0.6) / img.width, (h * 0.6) / img.height);
    l.w = Math.round(img.width * k);
    l.h = Math.round(img.height * k);
    l.asset = id;
    l.name = name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Image';
    this.insert(l);
  }

  /** Keeps an image and loads it for drawing: its asset id and picture, or null if it can't be read. */
  private async keepImage(blob: Blob, name: string) {
    // Some browsers give SVG files no type, and won't draw them without it.
    const file =
      !blob.type && /\.svg$/i.test(name)
        ? new Blob([blob], { type: 'image/svg+xml' })
        : blob;
    const id = uid();
    let img;
    try {
      img = await loadImage(file);
    } catch {
      alert(`“${name}” couldn’t be opened as an image.`);
      return null;
    }
    await saveAsset(id, file);
    this.images.set(id, img);
    return { id, img };
  }

  /** Asks for a GPX file: for one route layer, or for a new one. */
  chooseGpx(layerId: string | null): void {
    this.routeTarget = layerId;
    this.gpxInput.click();
  }

  async loadGpx(file: File, target?: Layer): Promise<void> {
    let route: Route;
    try {
      const name = file.name.replace(/\.[^.]+$/, '');
      route = simplify(parseGpx(await file.text(), name));
    } catch (e) {
      alert(
        `“${file.name}” couldn’t be read. ${e instanceof RouteError ? e.message : ''}`,
      );
      return;
    }
    this.setRoute(route, target);
  }

  /** Puts a route in a route layer, or in a new one. */
  setRoute(route: Route, target?: Layer): void {
    const l = target ?? newLayer('route', this.project);
    if (!target || l.name === 'Route' || l.name === l.route?.name)
      l.name = route.name.slice(0, 40) || 'Route';
    l.route = route;
    if (!route.times) l.pacing = 'distance';
    if (l.map !== 'none') void this.refreshMap(l.id);
    if (!target) {
      if (isUntouched(this.project)) this.project.layers = [];
      return this.insert(l);
    }
    this.selected = l.id;
    this.changed({ structure: true });
  }

  /** What's happening with each route layer's map, while it loads or if it couldn't. */
  mapStatus = new Map<string, string>();

  /** Fetches the map under a route layer, for the area its box shows now. */
  async refreshMap(id: string): Promise<void> {
    const l = this.layer(id);
    if (!l?.route || l.map === 'none') return;
    const style = l.map;
    this.mapStatus.set(id, 'Loading map…');
    this.panel.rebuild();
    try {
      const { blob, bounds } = await makeMap(prepare(l.route, l.pacing), {
        w: l.w,
        h: l.h,
        ...routeRoom(l),
      });
      const asset = uid();
      await saveAsset(asset, blob);
      this.images.set(asset, await loadImage(blob));
      // Undo may have swapped the layer for a copy meanwhile.
      const now = this.layer(id);
      if (now && now.map === style) {
        now.asset = asset;
        now.mapBounds = bounds;
        now.mapOf = style;
      }
      this.mapStatus.delete(id);
      this.changed({ structure: true });
    } catch (e) {
      this.mapStatus.set(
        id,
        e instanceof MapError ? e.message : 'Couldn’t load the map.',
      );
      this.panel.rebuild();
    }
  }

  /** Coordinates typed or pasted in, latitude first, as a route. */
  pasteRoute(layerId: string): void {
    const box = h('textarea', {
      rows: 8,
      'aria-label': 'Coordinates',
      placeholder: '[[44.928, -93.304], [44.925, -93.299]]',
      spellcheck: false,
    });
    const status = h('p', { class: 'status', role: 'status' });
    const use = () => {
      const l = this.layer(layerId);
      if (!l) return d.close();
      try {
        const points = parseCoords(box.value);
        this.setRoute(
          {
            name: l.route?.name ?? 'Route',
            points,
            times: null,
            waypoints: [],
          },
          l,
        );
        d.close();
      } catch (e) {
        status.textContent =
          e instanceof RouteError ? e.message : 'Those couldn’t be read.';
      }
    };
    const d = this.dialog(
      'Paste a route',
      box,
      status,
      h(
        'div',
        { class: 'row' },
        h('button', { class: 'btn primary', onclick: use }, 'Use'),
      ),
    );
    d.classList.add('coords');
    box.focus();
  }

  /** Asks for video files or photos: for one layer, or to fill the empty cells. */
  chooseVideo(layerId: string | null): void {
    this.videoTarget = layerId;
    this.videoInput.click();
  }

  /**
   * Puts a clip in a video layer, and lengthens the video to show it if need be; or a still
   * photo, which shows for as long as the layer does.
   */
  async setVideo(l: Layer, file: File): Promise<void> {
    if (isImageFile(file)) {
      const kept = await this.keepImage(file, file.name);
      if (!kept) return;
      l.asset = kept.id;
      l.media = null;
      l.clipIn = 0;
      l.name = file.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Photo';
      this.changed({ structure: true });
      return;
    }
    let got;
    try {
      got = await this.videos.add(file);
    } catch {
      alert(`“${file.name}” couldn’t be opened as a video.`);
      return;
    }
    l.asset = got.asset;
    l.media = got.media;
    l.clipIn = 0;
    l.name = file.name.replace(/\.[^.]+$/, '').slice(0, 40) || 'Video';
    const length = Math.min(600, Math.round(got.media.duration * 10) / 10);
    if (length > this.project.duration) setDuration(this.project, length);
    l.end = Math.min(this.project.duration, l.start + got.media.duration);
    this.changed({ structure: true });
  }

  /**
   * Places video files: one dropped on a cell goes in it; otherwise they fill the empty cells
   * in order, and any left over get a cell of their own filling the frame.
   */
  async placeVideos(files: File[], target?: Layer): Promise<void> {
    if (!files.length) return;
    if (target) {
      await this.setVideo(target, files[0]);
      files = files.slice(1);
    }
    const empty = this.project.layers.filter(
      (l) => l.kind === 'video' && !l.media && !l.asset,
    );
    for (const f of files) {
      let l = empty.shift();
      if (!l) {
        l = newLayer('video', this.project);
        this.project.layers.push(l);
      }
      await this.setVideo(l, f);
      this.selected = l.id;
    }
    this.changed({ structure: true });
  }

  /** Adds a layout's cells, empty and grouped, behind everything else. */
  addGrid(
    id: LayoutId,
    gap: number,
    background: string | null,
    labels: LabelId = 'none',
  ): void {
    const group = uid();
    const { cells: boxes, slots } = labelled(id, this.frame, gap, labels);
    const cells = boxes.map((c, i) => ({
      ...newLayer('video', this.project),
      ...c,
      name: `Video ${i + 1}`,
      group,
      radius: gap ? 8 : 0,
    }));
    // Words on the clips are white with a shadow; words beside them take the background's
    // opposite.
    const onClips = labels === 'on' || (labels === 'under' && id === 'pip');
    const ink = background === '#ffffff' && !onClips ? '#15181c' : '#ffffff';
    const words = slots.map((s, i) => {
      const drop = Math.max(2, Math.round(s.size / 16));
      const l: Layer = {
        ...newLayer('text', this.project),
        name: labels === 'title' ? 'Title' : `Label ${i + 1}`,
        text: labels === 'title' ? 'Title' : `Clip ${i + 1}`,
        x: s.x,
        y: s.y,
        w: s.w,
        size: s.size,
        align: s.align,
        lineHeight: 1.1,
        fill: ink,
        shadow: onClips,
        shadowColor: '#000000',
        shadowX: drop,
        shadowY: drop,
        group,
        enter: { effect: 'none', duration: 0.5, ease: 'ease-out' },
        exit: { effect: 'none', duration: 0.5, ease: 'ease-out' },
      };
      l.h = this.measureText(l).h;
      // Words on a clip sit on its bottom edge.
      if (s.align === 'left') l.y = s.y + s.h / 2 - l.h / 2;
      return l;
    });
    if (isUntouched(this.project)) this.project.layers = [];
    this.project.layers.unshift(...cells);
    this.project.layers.push(...words);
    if (background) this.project.key = background;
    this.selected = cells[0].id;
    this.syncTop();
    this.changed({ structure: true });
  }

  remove(id = this.selected): void {
    const i = this.project.layers.findIndex((l) => l.id === id);
    if (i < 0) return;
    this.project.layers.splice(i, 1);
    this.selected = null;
    this.changed({ structure: true });
  }

  duplicate(id = this.selected): void {
    const l = this.layer(id);
    if (!l) return;
    const copy = duplicateLayer(l);
    const i = this.project.layers.indexOf(l);
    this.project.layers.splice(i + 1, 0, copy);
    this.selected = copy.id;
    this.changed({ structure: true });
  }

  /** Moves a layer up (toward the front) or down the stack. */
  restack(id: string, by: 1 | -1): void {
    const layers = this.project.layers;
    const i = layers.findIndex((l) => l.id === id);
    const j = i + by;
    if (i < 0 || j < 0 || j >= layers.length) return;
    [layers[i], layers[j]] = [layers[j], layers[i]];
    this.changed({ structure: true });
  }

  undo(): void {
    this.commit();
    const p = this.history.undo();
    if (p) (this.load(p, false), void saveProject(this.project));
  }

  redo(): void {
    const p = this.history.redo();
    if (p) (this.load(p, false), void saveProject(this.project));
  }

  private syncUndo(): void {
    this.undoBtn.disabled = !this.history.canUndo;
    this.redoBtn.disabled = !this.history.canRedo;
  }

  // Playing

  togglePlay(): void {
    this.playing = !this.playing;
    if (this.playing) {
      if (this.time >= this.project.duration - 1e-3) this.time = 0;
      this.lastTick = performance.now();
      requestAnimationFrame(this.tick);
    }
    this.timeline.update();
    this.draw();
  }

  private tick = (now: number) => {
    if (!this.playing) return;
    const t = this.time + (now - this.lastTick) / 1000;
    this.lastTick = now;
    if (t >= this.project.duration) {
      this.playing = false;
      this.setTime(this.project.duration);
      return;
    }
    this.setTime(t);
    requestAnimationFrame(this.tick);
  };

  // Drawing

  draw(): void {
    if (this.dirty) return;
    this.dirty = true;
    requestAnimationFrame(() => {
      this.dirty = false;
      this.paint();
    });
  }

  private paint(): void {
    // Text boxes are as tall as their lines.
    for (const l of this.project.layers)
      if (l.kind === 'text')
        l.h = Math.max(1, layoutText(this.measure, l).height);
    const ctx = this.canvas.getContext('2d');
    if (!ctx) return;
    const k = this.canvas.width / this.frame.w;
    this.videos.sync(this.project, this.time, this.playing, this.images);
    drawFrame(
      ctx,
      this.project,
      { time: this.time, background: this.project.key, scale: k },
      this.images,
    );
    // While editing, the selected layer shows faintly even when it's out at this moment.
    const sel = this.layer();
    if (
      sel &&
      !this.playing &&
      !sel.hidden &&
      !stateAt(sel, this.time, this.frame).visible
    ) {
      ctx.save();
      ctx.globalAlpha = 0.35;
      drawLayer(ctx, sel, stateAt(sel, null, this.frame), k, this.images);
      ctx.restore();
    }
    this.paintOverlay();
  }

  private paintOverlay(): void {
    const c = this.css;
    const l = this.layer();
    const parts: Node[] = [];
    if (this.guides.x)
      parts.push(
        h('div', {
          class: 'guide v',
          style: `left:${(this.frame.w / 2) * c}px`,
        }),
      );
    if (this.guides.y)
      parts.push(
        h('div', {
          class: 'guide hz',
          style: `top:${(this.frame.h / 2) * c}px`,
        }),
      );
    if (l && !l.hidden && !this.playing) {
      for (const m of this.mates(l))
        parts.push(
          h('div', {
            class: 'mate',
            style: `left:${(m.x - m.w / 2) * c}px;top:${(m.y - m.h / 2) * c}px;width:${m.w * c}px;height:${m.h * c}px;transform:rotate(${m.rotation}deg)`,
          }),
        );
      const box = h('div', {
        class: `sel${this.drag ? ' dragging' : ''}`,
        style: `left:${(l.x - l.w / 2) * c}px;top:${(l.y - l.h / 2) * c}px;width:${l.w * c}px;height:${l.h * c}px;transform:rotate(${l.rotation}deg)`,
      });
      for (const hd of HANDLES) {
        if (l.kind === 'text' && hd.sx === 0) continue; // text is as tall as its lines
        box.append(
          h('div', {
            class: `handle h${hd.sx}${hd.sy}`,
            'data-sx': hd.sx,
            'data-sy': hd.sy,
          }),
        );
      }
      box.append(
        h('div', { class: 'rot-stem' }),
        h('div', { class: 'handle rot', 'data-rot': '1', title: 'Turn' }),
      );
      parts.push(box);
    }
    this.overlay.replaceChildren(...parts);
  }

  /** Sizes the frame to fit the space it has, keeping its shape. */
  fit(): void {
    const { w, h: fh } = this.frame;
    const r = this.stageEl.getBoundingClientRect();
    const k = Math.max(
      0.05,
      Math.min((r.width - 48) / w, (r.height - 48) / fh),
    );
    this.css = k;
    this.frameEl.style.width = `${Math.round(w * k)}px`;
    this.frameEl.style.height = `${Math.round(fh * k)}px`;
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(w * k * dpr);
    this.canvas.height = Math.round(fh * k * dpr);
    this.draw();
  }

  // Building the page

  private topBar(): HTMLElement {
    this.nameInput.addEventListener('input', () => {
      this.project.name = this.nameInput.value;
      this.changed({ panel: false });
    });
    for (const [id, a] of Object.entries(ASPECTS))
      this.aspectSel.append(h('option', { value: id }, a.label));
    this.aspectSel.addEventListener('change', () => {
      setAspect(this.project, this.aspectSel.value as AspectId);
      this.fit();
      this.changed();
    });
    for (const [s, label] of Object.entries(SIZES))
      this.sizeSel.append(h('option', { value: s }, label));
    this.sizeSel.addEventListener('change', () => {
      this.project.scale = Number(this.sizeSel.value) as Scale;
      this.changed();
    });
    for (const k of KEYS)
      this.keySel.append(h('option', { value: k.value }, k.name));
    this.keySel.append(h('option', { value: 'custom' }, 'Custom'));
    this.keySel.addEventListener('change', () => {
      if (this.keySel.value !== 'custom') this.project.key = this.keySel.value;
      else this.keyColor.click();
      this.syncTop();
      this.changed();
    });
    this.keyColor.addEventListener('input', () => {
      this.project.key = this.keyColor.value;
      this.syncTop();
      this.changed();
    });
    return h(
      'header',
      { class: 'top' },
      h('span', { class: 'brand' }, 'Overlay Maker'),
      h(
        'button',
        { class: 'btn ghost', onclick: () => void this.openProjects() },
        iconFor('folder'),
        'Projects',
      ),
      this.nameInput,
      h('div', { class: 'spacer' }),
      h(
        'label',
        { class: 'field inline' },
        h('span', {}, 'Frame'),
        this.aspectSel,
      ),
      h(
        'label',
        { class: 'field inline' },
        h('span', {}, 'Size'),
        this.sizeSel,
      ),
      h(
        'label',
        { class: 'field inline' },
        h('span', {}, 'Key'),
        this.keySel,
        this.keyColor,
      ),
      h('div', { class: 'spacer' }),
      this.undoBtn,
      this.redoBtn,
      h(
        'button',
        {
          class: 'icon-btn',
          title: 'Share',
          'aria-label': 'Share',
          onclick: () => void this.share(),
        },
        iconFor('share'),
      ),
      h(
        'button',
        {
          class: 'icon-btn',
          title: 'About',
          'aria-label': 'About',
          onclick: () => this.openAbout(),
        },
        iconFor('info'),
      ),
      h(
        'button',
        { class: 'btn primary', onclick: () => this.openExport() },
        iconFor('download'),
        'Export',
      ),
    );
  }

  syncTop(): void {
    const p = this.project;
    if (document.activeElement !== this.nameInput)
      this.nameInput.value = p.name;
    this.aspectSel.value = p.aspect;
    this.sizeSel.value = String(p.scale);
    this.keySel.value = KEYS.some((k) => k.value === p.key) ? p.key : 'custom';
    this.keyColor.value = p.key;
    document.title = `${p.name || 'Untitled'} - Overlay Maker`;
  }

  private tools(): HTMLElement {
    this.fileInput.addEventListener('change', async () => {
      for (const f of Array.from(this.fileInput.files ?? []))
        await this.addImage(f, f.name);
      this.fileInput.value = '';
    });
    this.gpxInput.addEventListener('change', async () => {
      const file = this.gpxInput.files?.[0];
      this.gpxInput.value = '';
      const target = this.routeTarget
        ? this.layer(this.routeTarget)
        : undefined;
      if (file) await this.loadGpx(file, target);
    });
    this.videoInput.addEventListener('change', async () => {
      const files = Array.from(this.videoInput.files ?? []);
      this.videoInput.value = '';
      const target = this.videoTarget
        ? this.layer(this.videoTarget)
        : undefined;
      await this.placeVideos(files, target);
    });
    return h(
      'nav',
      { class: 'tools', 'aria-label': 'Add' },
      h(
        'button',
        {
          class: 'tool',
          title: 'Templates',
          onclick: () => this.openTemplates(),
        },
        iconFor('templates'),
        h('span', {}, 'Templates'),
      ),
      h(
        'button',
        { class: 'tool', title: 'Grid', onclick: () => this.openGrid() },
        iconFor('grid'),
        h('span', {}, 'Grid'),
      ),
      h('hr'),
      ...TOOLS.map((t) =>
        h(
          'button',
          {
            class: 'tool',
            title: t.label,
            'data-kind': t.kind,
            onclick: () => this.add(t.kind),
          },
          iconFor(t.kind),
          h('span', {}, t.label),
        ),
      ),
      this.fileInput,
      this.videoInput,
      this.gpxInput,
    );
  }

  private stage(): HTMLElement {
    this.frameEl.append(this.canvas, this.overlay);
    this.stageEl.append(this.frameEl);
    new ResizeObserver(() => this.fit()).observe(this.stageEl);
    this.overlay.addEventListener('pointerdown', (e) => this.pointerDown(e));
    this.overlay.addEventListener('pointermove', (e) => this.pointerMove(e));
    this.overlay.addEventListener('pointerup', () => this.pointerUp());
    this.overlay.addEventListener('pointercancel', () => this.pointerUp());
    this.overlay.addEventListener('dblclick', (e) => {
      const l = hit(this.project.layers, this.point(e));
      if (l?.kind === 'text') {
        this.select(l.id);
        const ta = this.panelEl.querySelector<HTMLTextAreaElement>('textarea');
        ta?.focus();
        ta?.select();
      }
    });
    // Images can be dropped on the frame, or pasted.
    this.stageEl.addEventListener('dragover', (e) => {
      e.preventDefault();
      this.stageEl.classList.add('drop');
    });
    this.stageEl.addEventListener('dragleave', () =>
      this.stageEl.classList.remove('drop'),
    );
    this.stageEl.addEventListener('drop', async (e) => {
      e.preventDefault();
      this.stageEl.classList.remove('drop');
      let files = Array.from(e.dataTransfer?.files ?? []);
      // A clip or photo dropped on a cell goes in that cell, and a track on a route goes in it.
      const under = hit(this.project.layers, this.point(e));
      const first = files.find((f) => isVideoFile(f) || isImageFile(f));
      if (under?.kind === 'video' && first) {
        await this.setVideo(under, first);
        files = files.filter((f) => f !== first);
      }
      // Other photos go on the frame, and other clips fill the empty cells.
      const videos = files.filter(isVideoFile);
      for (const f of files.filter(isImageFile)) await this.addImage(f, f.name);
      for (const f of files)
        if (/\.gpx$/i.test(f.name))
          await this.loadGpx(f, under?.kind === 'route' ? under : undefined);
      await this.placeVideos(videos);
    });
    document.addEventListener('paste', async (e) => {
      if (isTyping(e.target)) return;
      for (const item of Array.from(e.clipboardData?.items ?? [])) {
        const f = item.type.startsWith('image/') ? item.getAsFile() : null;
        if (f) await this.addImage(f, 'Pasted image');
      }
    });
    return this.stageEl;
  }

  private point(e: MouseEvent): Point {
    const r = this.frameEl.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) / this.css,
      y: (e.clientY - r.top) / this.css,
    };
  }

  private pointerDown(e: PointerEvent): void {
    if (e.button !== 0) return;
    if (this.playing) this.togglePlay();
    const p = this.point(e);
    const t = e.target as HTMLElement;
    const sel = this.layer();
    if (sel && t.dataset.rot) {
      this.drag = { mode: 'rotate', start: structuredClone(sel) };
    } else if (sel && t.dataset.sx !== undefined) {
      this.drag = {
        mode: 'resize',
        start: structuredClone(sel),
        handle: {
          sx: Number(t.dataset.sx),
          sy: Number(t.dataset.sy),
        } as Handle,
      };
    } else {
      // The selected layer stays under the pointer even if another is on top of it.
      const l =
        sel &&
        !sel.hidden &&
        Math.abs(toLocal(sel, p).x) <= sel.w / 2 &&
        Math.abs(toLocal(sel, p).y) <= sel.h / 2
          ? sel
          : hit(this.project.layers, p);
      this.select(l?.id ?? null);
      if (!l) return;
      this.drag = {
        mode: 'move',
        start: structuredClone(l),
        p0: p,
        mates: structuredClone(this.mates(l)),
      };
    }
    this.overlay.setPointerCapture(e.pointerId);
    e.preventDefault();
  }

  private pointerMove(e: PointerEvent): void {
    const d = this.drag;
    const l = this.layer();
    if (!d || !l) return;
    const p = this.point(e);
    if (d.mode === 'move') {
      const next = { x: d.start.x + p.x - d.p0.x, y: d.start.y + p.y - d.p0.y };
      const s = e.altKey
        ? { p: next, x: false, y: false }
        : snapCentre(next, this.frame, 8 / this.css);
      l.x = Math.round(s.p.x * 10) / 10;
      l.y = Math.round(s.p.y * 10) / 10;
      // The rest of its group comes along.
      for (const start of d.mates) {
        const mate = this.layer(start.id);
        if (!mate) continue;
        mate.x = Math.round((start.x + l.x - d.start.x) * 10) / 10;
        mate.y = Math.round((start.y + l.y - d.start.y) * 10) / 10;
      }
      this.guides = { x: s.x, y: s.y };
    } else if (d.mode === 'resize') {
      // Corners keep text and images in proportion; Shift frees them (or locks shapes).
      const proportional =
        d.start.kind === 'text' || d.start.kind === 'image'
          ? !e.shiftKey
          : e.shiftKey;
      const b = resize(d.start, d.handle, p, proportional);
      if (d.start.kind === 'text') {
        // Corners scale the text; the sides rewrap it. Its height follows its lines.
        if (d.handle.sy)
          l.size = Math.max(
            4,
            Math.round(d.start.size * (b.w / d.start.w) * 10) / 10,
          );
        Object.assign(l, { x: b.x, y: b.y, w: Math.round(b.w) });
      } else Object.assign(l, b, { w: Math.round(b.w), h: Math.round(b.h) });
    } else {
      l.rotation = turnTo(d.start, p, e.shiftKey);
    }
    this.changed();
  }

  private pointerUp(): void {
    if (!this.drag) return;
    this.drag = null;
    this.guides = { x: false, y: false };
    this.draw();
    this.commit();
  }

  private bindKeys(): void {
    document.addEventListener('keydown', (e) => {
      const mod = e.metaKey || e.ctrlKey;
      if (mod && e.key.toLowerCase() === 'z') {
        if (isTyping(e.target)) return;
        e.preventDefault();
        if (e.shiftKey) this.redo();
        else this.undo();
        return;
      }
      if (isTyping(e.target) || document.querySelector('dialog[open]')) return;
      const l = this.layer();
      if (e.key === ' ') {
        e.preventDefault();
        this.togglePlay();
      } else if (l && (e.key === 'Delete' || e.key === 'Backspace')) {
        e.preventDefault();
        this.remove();
      } else if (l && mod && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        this.duplicate();
      } else if (e.key === 'Escape') {
        this.select(null);
      } else if (l && e.key.startsWith('Arrow')) {
        e.preventDefault();
        const n = e.shiftKey ? 10 : 1;
        for (const m of [l, ...this.mates(l)]) {
          if (e.key === 'ArrowLeft') m.x -= n;
          if (e.key === 'ArrowRight') m.x += n;
          if (e.key === 'ArrowUp') m.y -= n;
          if (e.key === 'ArrowDown') m.y += n;
        }
        this.changed();
      }
    });
  }

  // Dialogs

  private openGrid(): void {
    this.commit();
    const { w, h: fh } = this.frame;
    let gap = 12;
    let background: string | null = '#000000';
    const gapSel = h(
      'select',
      { 'aria-label': 'Gap' },
      ...Object.entries(GAPS).map(([v, label]) =>
        h('option', { value: v, selected: Number(v) === gap }, label),
      ),
    );
    gapSel.addEventListener('change', () => {
      gap = Number(gapSel.value);
      draw();
    });
    const bgSel = h(
      'select',
      { 'aria-label': 'Background' },
      h('option', { value: '#000000' }, 'Black'),
      h('option', { value: '#ffffff' }, 'White'),
      h('option', { value: '' }, 'Key colour'),
    );
    bgSel.addEventListener('change', () => {
      background = bgSel.value || null;
      draw();
    });
    let labels: LabelId = 'none';
    const labelSel = h(
      'select',
      { 'aria-label': 'Labels' },
      ...Object.entries(LABELS).map(([v, label]) =>
        h('option', { value: v }, label),
      ),
    );
    labelSel.addEventListener('change', () => {
      labels = labelSel.value as LabelId;
      draw();
    });
    const k = 200 / Math.max(w, fh);
    const cards = (Object.keys(LAYOUTS) as LayoutId[]).map((id) => {
      const canvas = h('canvas', {
        width: Math.round(w * k * 2),
        height: Math.round(fh * k * 2),
      });
      canvas.style.aspectRatio = `${w} / ${fh}`;
      return {
        id,
        canvas,
        el: h(
          'button',
          {
            class: 'tpl',
            'data-layout': id,
            onclick: () => {
              d.close();
              this.place(() => this.addGrid(id, gap, background, labels));
            },
          },
          canvas,
          h('span', {}, LAYOUTS[id]),
        ),
      };
    });
    const draw = () => {
      for (const c of cards) {
        const ctx = c.canvas.getContext('2d');
        if (!ctx) continue;
        ctx.setTransform(k * 2, 0, 0, k * 2, 0, 0);
        ctx.fillStyle = background ?? this.project.key;
        ctx.fillRect(0, 0, w, fh);
        const { cells, slots } = labelled(c.id, this.frame, gap, labels);
        cells.forEach((cell, i) => {
          ctx.fillStyle = ['#3d6fb6', '#c7663a', '#4e8f5a', '#8a5bb0'][i % 4];
          ctx.fillRect(
            cell.x - cell.w / 2,
            cell.y - cell.h / 2,
            cell.w,
            cell.h,
          );
        });
        // Words show as bars, as wide as a short label.
        ctx.fillStyle = background === '#ffffff' ? '#15181c' : '#ffffff';
        for (const s of slots) {
          const bw = Math.min(s.w, s.size * (labels === 'title' ? 6 : 4));
          const bh = s.size * 0.7;
          const left = s.align === 'left' ? s.x - s.w / 2 : s.x - bw / 2;
          ctx.fillRect(left, s.y - bh / 2, bw, bh);
        }
      }
    };
    draw();
    const d = this.dialog(
      'Grid',
      h(
        'div',
        { class: 'row grid-options' },
        h('label', { class: 'field inline' }, h('span', {}, 'Gap'), gapSel),
        h(
          'label',
          { class: 'field inline' },
          h('span', {}, 'Background'),
          bgSel,
        ),
        h(
          'label',
          { class: 'field inline' },
          h('span', {}, 'Labels'),
          labelSel,
        ),
      ),
      h('div', { class: 'tpl-grid' }, ...cards.map((c) => c.el)),
    );
    d.classList.add('wide');
  }

  private openTemplates(): void {
    this.commit();
    const { w, h: fh } = this.frame;
    const k = 240 / w;
    const measure = this.measureText;
    const sections = CATEGORIES.map((cat) =>
      h(
        'section',
        { class: 'tpl-group' },
        h('h3', {}, cat),
        h(
          'div',
          { class: 'tpl-grid' },
          ...TEMPLATES.filter((t) => t.category === cat).map((t) => {
            const canvas = h('canvas', {
              width: Math.round(w * k * 2),
              height: Math.round(fh * k * 2),
            });
            canvas.style.aspectRatio = `${w} / ${fh}`;
            const ctx = canvas.getContext('2d');
            if (ctx)
              drawFrame(
                ctx,
                { ...this.project, layers: t.build(this.project, measure) },
                { time: null, background: this.project.key, scale: k * 2 },
                this.images,
              );
            return h(
              'button',
              {
                class: 'tpl',
                'data-template': t.id,
                onclick: () => {
                  d.close();
                  this.place(() => this.addTemplate(t));
                },
              },
              canvas,
              h('span', {}, t.name),
            );
          }),
        ),
      ),
    );
    const d = this.dialog('Templates', ...sections);
    d.classList.add('wide');
  }

  private dialog(title: string, ...body: Node[]): HTMLDialogElement {
    const d = h(
      'dialog',
      { class: 'dialog', 'aria-label': title },
      h(
        'div',
        { class: 'dialog-head' },
        h('h2', {}, title),
        h(
          'button',
          {
            class: 'icon-btn',
            'aria-label': 'Close',
            onclick: () => d.close(),
          },
          iconFor('close'),
        ),
      ),
      ...body,
    );
    d.addEventListener('close', () => d.remove());
    document.body.append(d);
    d.showModal();
    return d;
  }

  /** The browser's share sheet, or a link to copy and an email where there isn't one. */
  private async share(): Promise<void> {
    if (await openShareSheet()) return;
    const status = h('p', { class: 'status', role: 'status' });
    this.dialog(
      'Share',
      h(
        'div',
        { class: 'row' },
        h(
          'button',
          {
            class: 'btn primary',
            onclick: async () => {
              status.textContent = (await copyLink())
                ? 'Link copied.'
                : 'Couldn’t copy the link.';
            },
          },
          'Copy link',
        ),
        h('a', { class: 'btn', href: emailLink() }, 'Send an email'),
      ),
      status,
    );
  }

  private openAbout(): void {
    const body = h('div', { class: 'about' });
    body.innerHTML = ABOUT_HTML;
    this.dialog('About Overlay Maker', body);
  }

  private openExport(): void {
    this.commit();
    const p = this.project;
    const { w, h: fh } = this.frame;
    const name = fileName(p.name);
    const missing = this.videos.missing(p);
    const status = h('p', { class: 'status', role: 'status' });
    const bar = h('progress', { max: 1, value: 0, hidden: true });
    const still = async (transparent: boolean) => {
      const blob = await exportPng(p, this.images, transparent);
      download(blob, `${name}${transparent ? '-clear' : ''}.png`);
      status.textContent = 'Saved to Downloads.';
    };
    let abort: AbortController | null = null;
    const videoBtn = h(
      'button',
      { class: 'btn primary', 'data-action': 'video' },
      'Make video',
    );
    videoBtn.addEventListener('click', async () => {
      if (abort) {
        abort.abort();
        return;
      }
      abort = new AbortController();
      videoBtn.textContent = 'Cancel';
      bar.hidden = false;
      status.textContent = 'Making video…';
      // Its own players and frames, so the preview carries on undisturbed.
      const frames = new Map(this.images);
      let clips: Awaited<ReturnType<Videos['forExport']>> | null = null;
      try {
        clips = await this.videos.forExport(p, frames);
        const blob = await exportMp4(
          p,
          frames,
          (f) => (bar.value = f),
          abort.signal,
          clips.prepare,
        );
        download(blob, `${name}.mp4`);
        status.textContent = 'Saved to Downloads.';
      } catch (err) {
        status.textContent =
          err instanceof Cancelled
            ? 'Cancelled.'
            : err instanceof Error
              ? err.message
              : String(err);
      } finally {
        clips?.close();
        abort = null;
        bar.hidden = true;
        videoBtn.textContent = 'Make video';
      }
    });
    const d = this.dialog(
      'Export',
      h(
        'section',
        { class: 'export-part' },
        h('h3', {}, 'Still image'),
        h('p', { class: 'meta' }, `PNG, ${w * p.scale} × ${fh * p.scale}`),
        missing.length
          ? h(
              'p',
              { class: 'warn' },
              `Missing ${missing.length === 1 ? 'video' : 'videos'}: ${missing.map((l) => l.media!.name).join(', ')}`,
            )
          : null,
        h(
          'div',
          { class: 'row' },
          h(
            'button',
            {
              class: 'btn',
              'data-action': 'png',
              onclick: () => void still(false),
            },
            'On key colour',
          ),
          h(
            'button',
            {
              class: 'btn',
              'data-action': 'png-clear',
              onclick: () => void still(true),
            },
            'See-through',
          ),
        ),
      ),
      h(
        'section',
        { class: 'export-part' },
        h('h3', {}, 'Video'),
        h(
          'p',
          { class: 'meta' },
          `MP4, ${w * p.scale} × ${fh * p.scale}, ${p.fps} fps, ${p.duration.toFixed(1)} s`,
        ),
        h('div', { class: 'row' }, videoBtn),
        bar,
      ),
      status,
    );
    d.addEventListener('close', () => abort?.abort());
  }

  private async openProjects(): Promise<void> {
    this.commit();
    // Saved now, so the save waiting on the last change isn't needed: left waiting, it could
    // write a project back after it's deleted here.
    clearTimeout(this.saveTimer);
    await saveProject(this.project);
    const list = h('ul', { class: 'projects' });
    const render = async () => {
      const all = await listProjects();
      list.replaceChildren(
        ...all.map((p) =>
          h(
            'li',
            { class: p.id === this.project.id ? 'current' : '' },
            h(
              'button',
              { class: 'project-open', onclick: () => void open(p.id) },
              h('span', { class: 'p-name' }, p.name || 'Untitled'),
              h(
                'span',
                { class: 'meta' },
                `${ASPECTS[p.aspect].label.split(' ')[0]} · ${new Date(p.updated).toLocaleString()}`,
              ),
            ),
            h(
              'button',
              {
                class: 'icon-btn',
                title: 'Duplicate',
                'aria-label': `Duplicate ${p.name}`,
                onclick: () => void copy(p),
              },
              iconFor('copy'),
            ),
            h(
              'button',
              {
                class: 'icon-btn',
                title: 'Delete',
                'aria-label': `Delete ${p.name}`,
                onclick: () => void del(p),
              },
              iconFor('trash'),
            ),
          ),
        ),
      );
    };
    const open = async (id: string) => {
      const p = await loadProject(id);
      if (p) this.load(p, true);
      d.close();
    };
    const copy = async (p: Project) => {
      await saveProject({
        ...structuredClone(p),
        id: uid(),
        name: `${p.name} copy`,
        updated: Date.now(),
      });
      await saveProject(this.project);
      await render();
    };
    const del = async (p: Project) => {
      const last = (await listProjects()).length === 1;
      const name = p.name || 'Untitled';
      const ask = last
        ? `Delete “${name}”? A blank project will take its place.`
        : `Delete “${name}”?`;
      if (!confirm(ask)) return;
      clearTimeout(this.saveTimer);
      await deleteProject(p.id);
      if (last) await this.newProject();
      else if (p.id === this.project.id) {
        const next = (await listProjects())[0];
        this.load(next, true);
        await saveProject(next);
      }
      void forgetUnused(Videos.used(await listProjects()));
      await render();
    };
    const fresh = async () => {
      await this.newProject();
      d.close();
    };
    const d = this.dialog(
      'Projects',
      h(
        'button',
        { class: 'btn primary', onclick: () => void fresh() },
        'New project',
      ),
      list,
    );
    await render();
  }
}

const isTyping = (t: EventTarget | null) =>
  t instanceof HTMLElement &&
  (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/** Opens the last project, or starts one. */
export async function start(root: HTMLElement): Promise<Editor> {
  const id = lastProjectId();
  let project = id ? await loadProject(id) : undefined;
  project ??= (await listProjects())[0];
  if (!project) {
    project = newProject();
    await saveProject(project);
  }
  const ed = new Editor(root, project);
  await ed.loadImages();
  return ed;
}
