// Video clips: kept in the browser's private file storage so they're there after a reload,
// played in step with the timeline while editing, and stepped through frame by frame when
// exporting.
import { uid, type Layer, type Media, type Project } from '../model';
import { FrameReader } from './decoder';

/** Where video elements live: they decode more reliably on the page, out of sight. */
function holder(): HTMLElement {
  let el = document.getElementById('video-holder');
  if (!el) {
    el = document.createElement('div');
    el.id = 'video-holder';
    el.setAttribute('aria-hidden', 'true');
    el.style.cssText =
      'position:fixed;left:-10000px;top:0;width:16px;height:16px;overflow:hidden;';
    document.body.append(el);
  }
  return el;
}

const once = (el: HTMLElement, ok: string, timeout = 10_000) =>
  new Promise<void>((resolve, reject) => {
    const done = () => {
      clearTimeout(timer);
      el.removeEventListener(ok, done);
      el.removeEventListener('error', fail);
      resolve();
    };
    const fail = () => {
      clearTimeout(timer);
      el.removeEventListener(ok, done);
      reject(new Error('The video couldn’t be read.'));
    };
    const timer = setTimeout(fail, timeout);
    el.addEventListener(ok, done);
    el.addEventListener('error', fail, { once: true });
  });

/** A clip in a video element, which can be sought to an exact moment. */
export class Clip {
  readonly el = document.createElement('video');
  private url: string;

  constructor(file: Blob) {
    this.url = URL.createObjectURL(file);
    this.el.muted = true;
    this.el.playsInline = true;
    this.el.preload = 'auto';
    this.el.src = this.url;
    holder().append(this.el);
  }

  /** Waits until the clip's first frame can be drawn. */
  async ready(): Promise<Clip> {
    if (this.el.readyState < 2) await once(this.el, 'loadeddata');
    return this;
  }

  get duration() {
    return Number.isFinite(this.el.duration) ? this.el.duration : 0;
  }

  /** Shows the frame at `t` seconds into the clip. */
  async seek(t: number): Promise<void> {
    const to = Math.min(Math.max(0, t), Math.max(0, this.duration - 0.001));
    if (Math.abs(this.el.currentTime - to) < 1e-4 && this.el.readyState >= 2)
      return;
    const seeked = once(this.el, 'seeked');
    this.el.currentTime = to;
    await seeked;
  }

  close(): void {
    this.el.pause();
    this.el.removeAttribute('src');
    this.el.load();
    this.el.remove();
    URL.revokeObjectURL(this.url);
  }
}

// Storage: the browser's private file system, which keeps big files without holding them in
// memory. Where it isn't available, clips last until the page is closed.

async function mediaDir(): Promise<FileSystemDirectoryHandle> {
  const root = await navigator.storage.getDirectory();
  return root.getDirectoryHandle('media', { create: true });
}

async function keep(id: string, file: Blob): Promise<boolean> {
  void navigator.storage?.persist?.();
  try {
    const handle = await (await mediaDir()).getFileHandle(id, { create: true });
    if ('createWritable' in handle) {
      const out = await handle.createWritable();
      await file.stream().pipeTo(out);
      return true;
    }
  } catch {
    // Try the worker below.
  }
  // Safari writes to private storage only from a worker.
  try {
    const worker = new Worker(new URL('./keep-worker.ts', import.meta.url), {
      type: 'module',
    });
    const ok = await new Promise<boolean>((resolve) => {
      worker.onmessage = (e: MessageEvent<{ ok: boolean }>) =>
        resolve(e.data.ok);
      worker.onerror = () => resolve(false);
      worker.postMessage({ id, file });
    });
    worker.terminate();
    return ok;
  } catch {
    return false;
  }
}

async function find(id: string): Promise<File | undefined> {
  try {
    return await (await (await mediaDir()).getFileHandle(id)).getFile();
  } catch {
    return undefined;
  }
}

/** Deletes kept clips no project uses. */
export async function forgetUnused(used: Set<string>): Promise<void> {
  try {
    const dir = await mediaDir();
    const names: string[] = [];
    for await (const name of (
      dir as unknown as { keys(): AsyncIterable<string> }
    ).keys())
      names.push(name);
    for (const name of names) if (!used.has(name)) await dir.removeEntry(name);
  } catch {
    // Nothing kept, or no private file system.
  }
}

// A video layer holding a still photo has no clip (its photo is kept with the images).
const isVideo = (l: Layer) => l.kind === 'video' && !!l.media;

/** The clips a project uses: their files, and a player for each video layer. */
export class Videos {
  /** Files by asset id. */
  private files = new Map<string, Blob>();
  /** Players by layer id, with the asset each was made for. */
  private players = new Map<string, { asset: string; clip: Clip }>();

  constructor(private onFrame: () => void) {}

  /** Takes in a file: keeps it, and reads its size and length. */
  async add(file: File): Promise<{ asset: string; media: Media }> {
    const clip = await new Clip(file).ready();
    const media: Media = {
      name: file.name,
      size: file.size,
      duration: clip.duration,
      width: clip.el.videoWidth,
      height: clip.el.videoHeight,
    };
    clip.close();
    const asset = uid();
    this.files.set(asset, file);
    await keep(asset, file);
    return { asset, media };
  }

  /** Finds the kept files for a project's videos. */
  async restore(project: Project): Promise<void> {
    for (const l of project.layers.filter(isVideo)) {
      if (!l.asset || this.files.has(l.asset)) continue;
      const f = await find(l.asset);
      if (f) this.files.set(l.asset, f);
    }
  }

  has(l: Layer): boolean {
    return !!l.asset && this.files.has(l.asset);
  }

  /** The video layers whose clips can't be found. */
  missing(project: Project): Layer[] {
    return project.layers.filter((l) => isVideo(l) && l.media && !this.has(l));
  }

  /** Where in its clip a video layer is at `t` on the timeline. */
  static clipTime(l: Layer, t: number): number {
    return l.clipIn + (t - l.start);
  }

  /**
   * Keeps each layer's player in step with the timeline, and puts its frame in `frames`:
   * sought exactly while paused, playing along (and caught up if it drifts) while playing.
   */
  sync(
    project: Project,
    time: number,
    playing: boolean,
    frames: Map<string, CanvasImageSource>,
  ): void {
    const live = new Set<string>();
    for (const l of project.layers.filter(isVideo)) {
      const file = this.files.get(l.asset);
      if (!file) continue;
      live.add(l.id);
      let p = this.players.get(l.id);
      if (p && p.asset !== l.asset) {
        p.clip.close();
        p = undefined;
      }
      if (!p) {
        const clip = new Clip(file);
        clip.el.addEventListener('seeked', this.onFrame);
        clip.el.addEventListener('loadeddata', this.onFrame);
        p = { asset: l.asset, clip };
        this.players.set(l.id, p);
      }
      const el = p.clip.el;
      const on = time >= l.start && time < l.end && !l.hidden;
      // Just past the moment, so rounding never lands on the frame before.
      const want = Math.max(0, Videos.clipTime(l, time)) + 0.001;
      if (playing && on) {
        if (el.paused) {
          el.currentTime = want;
          void el.play().catch(() => {});
        } else if (Math.abs(el.currentTime - want) > 0.2) el.currentTime = want;
      } else {
        if (!el.paused) el.pause();
        if (Math.abs(el.currentTime - want) > 0.01 && !el.seeking)
          el.currentTime = want;
      }
      if (el.readyState >= 2) frames.set(l.id, el);
    }
    for (const [id, p] of this.players)
      if (!live.has(id)) {
        p.clip.close();
        this.players.delete(id);
        frames.delete(id);
      }
  }

  /**
   * Players for an export, apart from the ones on screen: `prepare` seeks each to the moment
   * being drawn and puts its frame in `frames`.
   */
  async forExport(project: Project, frames: Map<string, CanvasImageSource>) {
    // Each clip is decoded exactly where the browser can; otherwise it's sought in a player.
    type Source = {
      frameAt(t: number): Promise<CanvasImageSource | null>;
      close(): void;
    };
    const sources: { l: Layer; src: Source }[] = [];
    for (const l of project.layers.filter(isVideo)) {
      const file = this.files.get(l.asset);
      if (!file || l.hidden) continue;
      let src: Source | null = await FrameReader.open(file);
      if (!src) {
        const clip = await new Clip(file).ready();
        src = {
          async frameAt(t) {
            // Just past the moment, so rounding never lands on the frame before.
            await clip.seek(t + 0.001);
            return clip.el;
          },
          close: () => clip.close(),
        };
      }
      sources.push({ l, src });
    }
    return {
      async prepare(t: number) {
        await Promise.all(
          sources.map(async ({ l, src }) => {
            if (t < l.start || t >= l.end) return;
            const frame = await src.frameAt(Videos.clipTime(l, t));
            if (frame) frames.set(l.id, frame);
          }),
        );
      },
      close() {
        for (const { src } of sources) src.close();
      },
    };
  }

  /** The asset ids in use, for clearing out the rest. */
  static used(projects: Project[]): Set<string> {
    return new Set(
      projects.flatMap((p) => p.layers.filter(isVideo).map((l) => l.asset)),
    );
  }
}
