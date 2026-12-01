// Exact frames from a clip, for exporting: decodes the clip in order with the browser's video
// decoder (WebCodecs), and hands back the frame showing at each moment asked for.
import { readIndex, type FrameInfo, type VideoTrack } from '../demux';

/** How many frames to read from the file at once. */
const BATCH = 8;

export class FrameReader {
  private decoder!: VideoDecoder;
  /** Decoded frames, in show order, waiting to be used. */
  private queue: VideoFrame[] = [];
  /** The next frame to decode, in decode order. */
  private next = 0;
  private flushed = false;
  private failure: unknown;
  private last = -Infinity;
  private turned: HTMLCanvasElement | null = null;
  private pending: Promise<Uint8Array[]> | null = null;
  private pendingFrom = -1;

  private constructor(
    private file: Blob,
    private track: VideoTrack,
    private config: VideoDecoderConfig,
  ) {
    this.start();
  }

  /** A reader for a clip, or null if this browser can't decode it this way. */
  static async open(file: Blob): Promise<FrameReader | null> {
    if (typeof VideoDecoder === 'undefined') return null;
    try {
      const track = await readIndex(file);
      if (!track || !track.frames.length) return null;
      const config: VideoDecoderConfig = {
        codec: track.codec,
        description: track.description,
        codedWidth: track.width,
        codedHeight: track.height,
      };
      const { supported } = await VideoDecoder.isConfigSupported(config);
      return supported ? new FrameReader(file, track, config) : null;
    } catch {
      return null;
    }
  }

  private start(): void {
    this.decoder = new VideoDecoder({
      output: (f) => {
        // Kept in show order: decoders put them out in order, but be sure.
        let i = this.queue.length;
        while (i > 0 && this.queue[i - 1].timestamp > f.timestamp) i--;
        this.queue.splice(i, 0, f);
      },
      error: (e) => (this.failure = e),
    });
    this.decoder.configure(this.config);
  }

  /** Starts again from the key frame at or before `t`. */
  private restart(t: number): void {
    for (const f of this.queue) f.close();
    this.queue = [];
    if (this.decoder.state !== 'closed') this.decoder.close();
    this.start();
    const frames = this.track.frames;
    let k = 0;
    for (let i = 0; i < frames.length; i++)
      if (frames[i].key && frames[i].time <= t + 1e-6) k = i;
    this.next = k;
    this.flushed = false;
    this.pending = null;
  }

  private read(from: number): Promise<Uint8Array[]> {
    const list = this.track.frames.slice(from, from + BATCH);
    const a = list[0].offset;
    const b = Math.max(...list.map((f) => f.offset + f.size));
    // Frames in a batch usually sit together in the file: read the span once.
    if (
      b - a <= 64 * 1024 * 1024 &&
      list.every((f, i) => i === 0 || f.offset >= list[i - 1].offset)
    )
      return this.file
        .slice(a, b)
        .arrayBuffer()
        .then((buf) =>
          list.map((f) => new Uint8Array(buf, f.offset - a, f.size)),
        );
    return Promise.all(
      list.map((f) =>
        this.file
          .slice(f.offset, f.offset + f.size)
          .arrayBuffer()
          .then((x) => new Uint8Array(x)),
      ),
    );
  }

  /** Sends the next batch of frames to the decoder, reading the one after meanwhile. */
  private async feed(): Promise<void> {
    const from = this.next;
    const data =
      this.pendingFrom === from && this.pending
        ? await this.pending
        : await this.read(from);
    const list: FrameInfo[] = this.track.frames.slice(from, from + data.length);
    list.forEach((f, i) =>
      this.decoder.decode(
        new EncodedVideoChunk({
          type: f.key ? 'key' : 'delta',
          timestamp: Math.round(f.time * 1e6),
          duration: Math.round(f.duration * 1e6),
          data: data[i],
        }),
      ),
    );
    this.next = from + list.length;
    this.pendingFrom = this.next;
    this.pending =
      this.next < this.track.frames.length ? this.read(this.next) : null;
    // Let the decoder work before asking for more.
    while (this.decoder.decodeQueueSize > 4)
      await new Promise((r) => setTimeout(r, 1));
  }

  /** The frame showing `t` seconds into the clip. Fastest when asked in order. */
  async frameAt(t: number): Promise<CanvasImageSource | null> {
    const at = t * 1e6 + 1; // just past the moment, so rounding never lands on the frame before
    if (t < this.last - 1e-6 || this.next === 0) this.restart(t);
    // Far ahead: skip there rather than decode everything between.
    else if (t - this.last > 3) {
      let k = -1;
      this.track.frames.forEach((f, i) => {
        if (f.key && f.time <= t) k = i;
      });
      if (k > this.next) this.restart(t);
    }
    this.last = t;
    for (;;) {
      if (this.failure) throw this.failure;
      // Drop frames that are past, keeping the one showing now.
      while (this.queue.length >= 2 && this.queue[1].timestamp <= at)
        this.queue.shift()!.close();
      const [first, second] = this.queue;
      if (first && (first.timestamp > at || second || this.flushed))
        return this.show(first);
      if (this.next < this.track.frames.length) await this.feed();
      else if (!this.flushed) {
        await this.decoder.flush();
        this.flushed = true;
      } else return first ? this.show(first) : null;
      // Wait for the decoder to put out frames.
      if (
        !this.queue.length ||
        this.queue[this.queue.length - 1].timestamp <= at
      )
        await new Promise((r) => setTimeout(r, 0));
    }
  }

  /** The frame upright: clips filmed sideways are stored turned, with a note to turn them. */
  private show(frame: VideoFrame): CanvasImageSource {
    const r = this.track.rotation;
    if (!r) return frame;
    const w = frame.displayWidth;
    const h = frame.displayHeight;
    const c = (this.turned ??= document.createElement('canvas'));
    c.width = r === 180 ? w : h;
    c.height = r === 180 ? h : w;
    const ctx = c.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate((r * Math.PI) / 180);
    ctx.drawImage(frame, -w / 2, -h / 2, w, h);
    return c;
  }

  close(): void {
    for (const f of this.queue) f.close();
    this.queue = [];
    if (this.decoder.state !== 'closed') this.decoder.close();
  }
}
