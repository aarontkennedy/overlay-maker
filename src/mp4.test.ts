import { describe, expect, it } from 'vitest';
import { box, FTYP, mp4, type Track } from './mp4';

/** Reads a file's boxes: their type, where they start, their size, and the boxes inside. */
type Box = {
  type: string;
  at: number;
  size: number;
  body: Uint8Array;
  kids?: Box[];
};
const CONTAINERS = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'dinf']);

function parse(bytes: Uint8Array, base = 0): Box[] {
  const out: Box[] = [];
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let at = 0;
  while (at < bytes.length) {
    let size = view.getUint32(at);
    const type = new TextDecoder().decode(bytes.slice(at + 4, at + 8));
    let head = 8;
    if (size === 1) {
      size = Number(view.getBigUint64(at + 8));
      head = 16;
    }
    const body = bytes.subarray(at + head, at + size);
    out.push({
      type,
      at: base + at,
      size,
      body,
      kids: CONTAINERS.has(type) ? parse(body, base + at + head) : undefined,
    });
    at += size;
  }
  return out;
}

const find = (boxes: Box[], path: string): Box => {
  const [first, ...rest] = path.split('/');
  const b = boxes.find((x) => x.type === first);
  if (!b) throw new Error(`no ${first}`);
  return rest.length ? find(b.kids!, rest.join('/')) : b;
};

const join = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

const u32 = (b: Uint8Array, at: number) =>
  new DataView(b.buffer, b.byteOffset).getUint32(at);

const track = (n = 3, fps = 30): Track => ({
  width: 1920,
  height: 1080,
  fps,
  avcc: Uint8Array.from([1, 100, 0, 40, 0xff, 0xe1, 0, 0, 1, 0]),
  samples: Array.from({ length: n }, (_, i) => ({
    data: Uint8Array.from({ length: 5 + i }, () => i + 1),
    key: i === 0,
  })),
});

describe('boxes', () => {
  it('start with their size and type', () => {
    const b = box('test', Uint8Array.from([1, 2]), Uint8Array.from([3]));
    expect(Array.from(b)).toEqual([0, 0, 0, 11, 116, 101, 115, 116, 1, 2, 3]);
  });

  it('the file says what it is first', () => {
    expect(new TextDecoder().decode(FTYP.slice(4, 12))).toBe('ftypisom');
  });
});

describe('an MP4', () => {
  const file = join(mp4(track()));
  const boxes = parse(file);

  it('has a type, the frames, then the index', () => {
    expect(boxes.map((b) => b.type)).toEqual(['ftyp', 'mdat', 'moov']);
    expect(boxes.reduce((n, b) => n + b.size, 0)).toBe(file.length);
  });

  it('holds every frame, in order, where the index says', () => {
    const mdat = find(boxes, 'mdat');
    expect(Array.from(mdat.body)).toEqual([
      1, 1, 1, 1, 1, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3,
    ]);
    const stco = find(boxes, 'moov/trak/mdia/minf/stbl/stco');
    expect(u32(stco.body, 8)).toBe(mdat.at + 8);
    const stsz = find(boxes, 'moov/trak/mdia/minf/stbl/stsz');
    expect([
      u32(stsz.body, 4),
      u32(stsz.body, 8),
      u32(stsz.body, 12),
      u32(stsz.body, 16),
      u32(stsz.body, 20),
    ]).toEqual([0, 3, 5, 6, 7]);
    const stsc = find(boxes, 'moov/trak/mdia/minf/stbl/stsc');
    expect([u32(stsc.body, 4), u32(stsc.body, 8), u32(stsc.body, 12)]).toEqual([
      1, 1, 3,
    ]);
  });

  it('marks the key frames', () => {
    const stss = find(boxes, 'moov/trak/mdia/minf/stbl/stss');
    expect([u32(stss.body, 4), u32(stss.body, 8)]).toEqual([1, 1]);
  });

  it('gives each frame one tick of a clock at the frame rate', () => {
    const mdhd = find(boxes, 'moov/trak/mdia/mdhd');
    expect([u32(mdhd.body, 12), u32(mdhd.body, 16)]).toEqual([30, 3]);
    const stts = find(boxes, 'moov/trak/mdia/minf/stbl/stts');
    expect([u32(stts.body, 4), u32(stts.body, 8), u32(stts.body, 12)]).toEqual([
      1, 3, 1,
    ]);
    const mvhd = find(boxes, 'moov/mvhd');
    expect([u32(mvhd.body, 12), u32(mvhd.body, 16)]).toEqual([1000, 100]);
  });

  it('describes the picture: H.264 at its size, with the encoder’s settings and Rec. 709 colour', () => {
    const stsd = find(boxes, 'moov/trak/mdia/minf/stbl/stsd');
    const entries = parse(stsd.body.subarray(8));
    expect(entries[0].type).toBe('avc1');
    const avc1 = entries[0].body;
    expect([
      new DataView(avc1.buffer, avc1.byteOffset).getUint16(24),
      new DataView(avc1.buffer, avc1.byteOffset).getUint16(26),
    ]).toEqual([1920, 1080]);
    const inner = parse(avc1.subarray(78));
    expect(inner.map((b) => b.type)).toEqual(['avcC', 'colr']);
    expect(Array.from(inner[0].body)).toEqual(Array.from(track().avcc));
    expect(new TextDecoder().decode(inner[1].body.slice(0, 4))).toBe('nclx');
    const tkhd = find(boxes, 'moov/trak/tkhd');
    expect([
      u32(tkhd.body, 76) / 0x10000,
      u32(tkhd.body, 80) / 0x10000,
    ]).toEqual([1920, 1080]);
  });

  it('is a video track', () => {
    const hdlr = find(boxes, 'moov/trak/mdia/hdlr');
    expect(new TextDecoder().decode(hdlr.body.slice(8, 12))).toBe('vide');
  });
});

describe('very large files', () => {
  it('use a 64-bit frame block size past 4 GB', () => {
    // A fake frame that claims to be 4 GB, so nothing that big is made.
    const big = { data: { length: 0x100000000 } as Uint8Array, key: true };
    const parts = mp4({ ...track(0), samples: [big] });
    const head = parts[1];
    expect(u32(head, 0)).toBe(1);
    expect(new TextDecoder().decode(head.slice(4, 8))).toBe('mdat');
    expect(Number(new DataView(head.buffer).getBigUint64(8))).toBe(
      0x100000000 + 16,
    );
  });
});
