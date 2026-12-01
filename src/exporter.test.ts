import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bitrate,
  Cancelled,
  download,
  exportMp4,
  exportPng,
  pickCodec,
} from './exporter';
import { newProject } from './model';
import { fakeCtx } from './test/fake-ctx';

let drawn: ReturnType<typeof fakeCtx>;

beforeEach(() => {
  drawn = fakeCtx();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(
    () => drawn.ctx as never,
  );
});

/** A stand-in encoder: answers what it supports, and turns each frame into a small chunk. */
function fakeEncoder(
  supported: (codec: string) => boolean | 'throw',
  opts: { fail?: boolean; noDescription?: boolean } = {},
) {
  const made: { config?: VideoEncoderConfig; frames: number; keys: number[] } =
    { frames: 0, keys: [] };
  class Encoder {
    state = 'unconfigured';
    encodeQueueSize = 0;
    private out: VideoEncoderInit['output'];
    private err: VideoEncoderInit['error'];
    constructor(init: VideoEncoderInit) {
      this.out = init.output;
      this.err = init.error;
    }
    static async isConfigSupported(c: VideoEncoderConfig) {
      const s = supported(c.codec);
      if (s === 'throw') throw new Error('nope');
      return { supported: s };
    }
    configure(c: VideoEncoderConfig) {
      made.config = c;
      this.state = 'configured';
    }
    encode(_f: unknown, o: { keyFrame: boolean }) {
      const i = made.frames++;
      if (o.keyFrame) made.keys.push(i);
      if (opts.fail && i === 1) this.err(new DOMException('encoder broke'));
      // Pretend to be busy now and then, so the export waits for it.
      this.encodeQueueSize = i % 3 === 0 ? 5 : 0;
      setTimeout(() => (this.encodeQueueSize = 0), 0);
      const chunk = {
        type: o.keyFrame ? 'key' : 'delta',
        byteLength: 4,
        copyTo: (b: Uint8Array) => b.set([0, 0, 0, i & 255]),
      };
      const desc = opts.noDescription ? undefined : new Uint8Array([1, 2, 3]);
      this.out(
        chunk as unknown as EncodedVideoChunk,
        {
          decoderConfig: { codec: 'avc1', description: desc },
        } as EncodedVideoChunkMetadata,
      );
    }
    async flush() {}
    close() {
      this.state = 'closed';
    }
  }
  vi.stubGlobal('VideoEncoder', Encoder);
  vi.stubGlobal('createImageBitmap', async () => ({ close() {} }));
  vi.stubGlobal(
    'VideoFrame',
    class {
      close() {}
    },
  );
  return made;
}

describe('stills', () => {
  it('draw every layer fully, at the export size, on the key colour or clear', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation(
      function (this: HTMLCanvasElement, cb) {
        cb(new Blob([`${this.width}x${this.height}`], { type: 'image/png' }));
      },
    );
    const p = { ...newProject(), scale: 2 as const };
    const blob = await exportPng(p, new Map(), false);
    expect(await blob.text()).toBe('3840x2160');
    expect(drawn.calls.find((c) => c.name === 'fillRect')?.fill).toBe(
      '#00ff00',
    );
    expect(drawn.names()).toContain('fillText');

    drawn = fakeCtx();
    await exportPng(p, new Map(), true);
    expect(drawn.names()).not.toContain('fillRect');
  });

  it('report when the browser can’t make the image', async () => {
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((cb) =>
      cb(null),
    );
    await expect(exportPng(newProject(), new Map(), false)).rejects.toThrow(
      'could not be made',
    );
  });
});

describe('choosing a codec', () => {
  it('takes the best H.264 setting the browser has', async () => {
    fakeEncoder((c) =>
      c === 'avc1.640034' ? 'throw' : c.startsWith('avc1.4d'),
    );
    const c = await pickCodec(1920, 1080, 30);
    expect(c).toMatchObject({
      codec: 'avc1.4d0034',
      width: 1920,
      height: 1080,
      framerate: 30,
      avc: { format: 'avc' },
    });
    expect(c?.bitrate).toBe(bitrate(1920, 1080, 30));
  });

  it('gives up when there’s none, or no encoder at all', async () => {
    fakeEncoder(() => false);
    expect(await pickCodec(1920, 1080, 30)).toBeNull();
    vi.unstubAllGlobals();
    expect(await pickCodec(1920, 1080, 30)).toBeNull();
  });

  it('asks for plenty of bits, more for bigger and faster video', () => {
    expect(bitrate(1920, 1080, 30)).toBeGreaterThan(15_000_000);
    expect(bitrate(3840, 2160, 60)).toBe(bitrate(1920, 1080, 30) * 8);
  });
});

describe('video', () => {
  it('encodes every frame, a key frame each two seconds, into an MP4', async () => {
    const made = fakeEncoder(() => true);
    const p = { ...newProject(), duration: 5 };
    const progress: number[] = [];
    const blob = await exportMp4(p, new Map(), (f) => progress.push(f));
    expect(made.frames).toBe(150);
    expect(made.keys).toEqual([0, 60, 120]);
    expect(made.config).toMatchObject({
      width: 1920,
      height: 1080,
      framerate: 30,
    });
    expect(blob.type).toBe('video/mp4');
    const head = new Uint8Array(await blob.slice(0, 12).arrayBuffer());
    expect(new TextDecoder().decode(head.slice(4, 8))).toBe('ftyp');
    expect(progress.at(-1)).toBe(1);
    expect(progress[0]).toBe(0);
  });

  it('gets each frame ready, in order, before drawing it', async () => {
    fakeEncoder(() => true);
    const times: number[] = [];
    await exportMp4(
      { ...newProject(), duration: 0.2 },
      new Map(),
      () => {},
      undefined,
      async (t) => {
        times.push(t);
      },
    );
    expect(times).toEqual([0, 1 / 30, 2 / 30, 3 / 30, 4 / 30, 5 / 30]);
  });

  it('stops when cancelled', async () => {
    fakeEncoder(() => true);
    const ac = new AbortController();
    ac.abort();
    await expect(
      exportMp4(newProject(), new Map(), () => {}, ac.signal),
    ).rejects.toBeInstanceOf(Cancelled);
  });

  it('reports an encoder failure', async () => {
    fakeEncoder(() => true, { fail: true });
    await expect(exportMp4(newProject(), new Map(), () => {})).rejects.toThrow(
      'encoder broke',
    );
  });

  it('reports a browser that can’t make MP4', async () => {
    fakeEncoder(() => false);
    await expect(exportMp4(newProject(), new Map(), () => {})).rejects.toThrow(
      'can’t make MP4',
    );
  });

  it('reports an encoder that gives no settings', async () => {
    fakeEncoder(() => true, { noDescription: true });
    await expect(
      exportMp4({ ...newProject(), duration: 0.5 }, new Map(), () => {}),
    ).rejects.toThrow('no settings');
  });
});

describe('downloads', () => {
  it('save the file under its name', () => {
    vi.useFakeTimers();
    const url = vi.fn(() => 'blob:x');
    const revoke = vi.fn();
    vi.stubGlobal('URL', {
      ...URL,
      createObjectURL: url,
      revokeObjectURL: revoke,
    });
    const click = vi
      .spyOn(HTMLAnchorElement.prototype, 'click')
      .mockImplementation(function (this: HTMLAnchorElement) {
        expect(this.download).toBe('title.png');
      });
    download(new Blob(['x']), 'title.png');
    expect(click).toHaveBeenCalled();
    expect(document.querySelector('a')).toBeNull();
    vi.runAllTimers();
    expect(revoke).toHaveBeenCalledWith('blob:x');
  });
});
