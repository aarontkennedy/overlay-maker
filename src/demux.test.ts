import { describe, expect, it } from 'vitest';
import { avcCodec, boxes, hevcCodec, readIndex, readTrack } from './demux';
import { box, mp4 } from './mp4';

/** Bytes, big-endian, for building boxes by hand. */
function bytes(
  ...parts: (number | [number, 2 | 8] | string | Uint8Array)[]
): Uint8Array {
  const out: number[] = [];
  for (const p of parts) {
    if (typeof p === 'string') out.push(...new TextEncoder().encode(p));
    else if (p instanceof Uint8Array) out.push(...p);
    else if (Array.isArray(p)) {
      const [n, size] = p;
      if (size === 2) out.push((n >> 8) & 255, n & 255);
      else {
        const big = BigInt.asUintN(64, BigInt(n));
        for (let i = 7; i >= 0; i--)
          out.push(Number((big >> BigInt(i * 8)) & 255n));
      }
    } else
      out.push((p >>> 24) & 255, (p >>> 16) & 255, (p >>> 8) & 255, p & 255);
  }
  return Uint8Array.from(out);
}
const full = (
  type: string,
  version: number,
  ...body: Parameters<typeof bytes>
) => box(type, bytes(version << 24, ...body));

const AVCC = Uint8Array.from([1, 0x64, 0x00, 0x2a, 0xff, 0xe1, 0, 0]);

const join = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

describe('codec strings', () => {
  it('H.264: profile, compatibility and level from the avcC record', () => {
    expect(avcCodec('avc1', AVCC)).toBe('avc1.64002a');
  });

  it('HEVC: as the browser expects, the compatibility flags reversed', () => {
    // Main profile, level 3.1, the usual constraint byte: an iPhone-style record.
    const hvcC = Uint8Array.from([
      1, 0x01, 0x60, 0, 0, 0, 0xb0, 0, 0, 0, 0, 0, 93,
    ]);
    expect(hevcCodec('hvc1', hvcC)).toBe('hvc1.1.6.L93.B0');
    // Main 10, high tier, another profile space.
    const main10 = Uint8Array.from([
      1,
      0x40 | 0x20 | 0x02,
      0x20,
      0,
      0,
      0,
      0x90,
      0,
      0,
      0,
      0,
      0,
      153,
    ]);
    expect(hevcCodec('hev1', main10)).toBe('hev1.A2.4.H153.90');
  });
});

describe('our own MP4s', () => {
  const samples = Array.from({ length: 5 }, (_, i) => ({
    data: Uint8Array.from({ length: 10 + i }, () => i),
    key: i % 3 === 0,
  }));
  const file = new Blob(
    mp4({
      width: 640,
      height: 360,
      fps: 30,
      avcc: AVCC,
      samples,
    }) as BlobPart[],
  );

  it('read back: codec, size, and each frame’s place, time and kind', async () => {
    const t = (await readIndex(file))!;
    expect(t).toMatchObject({
      codec: 'avc1.64002a',
      width: 640,
      height: 360,
      rotation: 0,
    });
    expect(Array.from(t.description)).toEqual(Array.from(AVCC));
    expect(t.frames.map((f) => f.size)).toEqual([10, 11, 12, 13, 14]);
    expect(t.frames.map((f) => f.key)).toEqual([
      true,
      false,
      false,
      true,
      false,
    ]);
    t.frames.forEach((f, i) => {
      expect(f.time).toBeCloseTo(i / 30);
      expect(f.duration).toBeCloseTo(1 / 30);
    });
    // The bytes are where it says.
    const all = new Uint8Array(await file.arrayBuffer());
    for (const [i, f] of t.frames.entries())
      expect(
        Array.from(all.subarray(f.offset, f.offset + f.size)).every(
          (b) => b === i,
        ),
      ).toBe(true);
  });

  it('find the index wherever it is in the file', async () => {
    const [ftyp, head, ...rest] = mp4({
      width: 64,
      height: 64,
      fps: 30,
      avcc: AVCC,
      samples,
    });
    const moov = rest.pop()!;
    // Index first, then the frames, as many cameras write it.
    const moved = new Blob([ftyp, moov, head, ...rest] as BlobPart[]);
    expect((await readIndex(moved))?.frames).toHaveLength(5);
  });
});

/** A moov by hand: one video track with B-frames (ctts), an edit list, 64-bit offsets and a turn. */
function phoneMoov(
  opts: { rotation?: 90 | 180 | 270; elst?: boolean; sound?: boolean } = {},
) {
  const r = opts.rotation ?? 0;
  const [a, b, c, d] = {
    0: [1, 0, 0, 1],
    90: [0, 1, -1, 0],
    180: [-1, 0, 0, -1],
    270: [0, -1, 1, 0],
  }[r];
  const fixed = (n: number) => Math.round(n * 65536) | 0;
  const tkhd = full(
    'tkhd',
    0,
    0,
    0,
    1,
    0,
    400,
    0,
    0,
    0,
    0,
    fixed(a),
    fixed(b),
    0,
    fixed(c),
    fixed(d),
    0,
    0,
    0,
    0x40000000,
    1920 << 16,
    1080 << 16,
  );
  const mdhd = full('mdhd', 0, 0, 0, 600, 4 * 20, 0);
  const hdlr = (kind: string) => full('hdlr', 0, 0, kind, 0, 0, 0, 'Handler\0');
  const hvcC = Uint8Array.from([
    1, 0x01, 0x60, 0, 0, 0, 0xb0, 0, 0, 0, 0, 0, 120, 0xf0, 0, 0xfc,
  ]);
  const entry = box(
    'hvc1',
    new Uint8Array(24),
    bytes([1920, 2], [1080, 2]),
    new Uint8Array(50),
    box('hvcC', hvcC),
  );
  const stsd = full('stsd', 0, 1, entry);
  // Four frames, 20 ticks apart, decoded I P B B: shown I B B P.
  const stts = full('stts', 0, 1, 4, 20);
  const ctts = full('ctts', 1, 3, 1, 20, 1, 60, 2, 0);
  const stss = full('stss', 0, 1, 1);
  const stsc = full('stsc', 0, 2, 1, 3, 1, 2, 1, 1);
  const stsz = full('stsz', 0, 0, 4, 100, 50, 30, 30);
  const co64 = full('co64', 0, 2, [5_000_000_000, 8], [6_000_000_000, 8]);
  const stbl = box('stbl', stsd, stts, ctts, stss, stsc, stsz, co64);
  const minf = box('minf', box('vmhd', new Uint8Array(12)), stbl);
  const mdia = box('mdia', mdhd, hdlr('vide'), minf);
  // An empty half second (movie clock 1000), then the media from its tick 40.
  const elst = opts.elst
    ? box('edts', full('elst', 0, 2, 500, -1, 1 << 16, 2000, 40, 1 << 16))
    : new Uint8Array();
  const trak = box('trak', tkhd, elst, mdia);
  const soundTrak = box(
    'trak',
    box('mdia', full('mdhd', 0, 0, 0, 48000, 0, 0), hdlr('soun')),
  );
  const mvhd = full(
    'mvhd',
    0,
    0,
    0,
    1000,
    2000,
    0x10000,
    0x01000000,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    2,
  );
  return join([mvhd, ...(opts.sound ? [soundTrak] : []), trak]);
}

describe('phone and camera files', () => {
  it('read HEVC, frames in decode order shown at their composition times', () => {
    const t = readTrack(phoneMoov({ sound: true }))!;
    expect(t.codec).toBe('hvc1.1.6.L120.B0');
    expect([t.width, t.height]).toEqual([1920, 1080]);
    // Decoded I P B B, shown I B B P: the P last, the Bs between, 20 ticks apart.
    expect(t.frames.map((f) => Math.round(f.time * 600))).toEqual([
      0, 60, 20, 40,
    ]);
    expect(t.frames.map((f) => f.key)).toEqual([true, false, false, false]);
  });

  it('find frames in chunks past 4 GB', () => {
    const t = readTrack(phoneMoov())!;
    expect(t.frames.map((f) => f.offset)).toEqual([
      5_000_000_000, 5_000_000_100, 5_000_000_150, 6_000_000_000,
    ]);
  });

  it('apply the edit list: an empty edit delays the clip, a media edit trims its start', () => {
    const t = readTrack(phoneMoov({ elst: true }))!;
    // The first frame, before tick 40, is only there to decode the rest from.
    expect(t.frames.map((f) => Math.round((f.time - 0.5) * 600))).toEqual([
      -20, 40, 0, 20,
    ]);
  });

  it.each([90, 180, 270] as const)('read a clip filmed turned %i°', (r) => {
    expect(readTrack(phoneMoov({ rotation: r }))!.rotation).toBe(r);
  });

  it('ignore files with no video it can read', () => {
    expect(readTrack(join([box('mvhd', new Uint8Array(100))]))).toBeNull();
    expect(boxes(Uint8Array.from([0, 0, 0, 4, 1, 2, 3, 4]))).toEqual([]);
  });

  it('turn down fragmented files, and files with no index', async () => {
    const frag = new Blob([
      box('ftyp', bytes('isom')),
      box('moov', box('mvex', new Uint8Array(4))),
    ] as BlobPart[]);
    expect(await readIndex(frag)).toBeNull();
    expect(
      await readIndex(new Blob([box('ftyp', bytes('isom'))] as BlobPart[])),
    ).toBeNull();
  });
});

/** A moov in the less common forms: 64-bit (version 1) headers, a fixed frame size, no key
 * frame list, unsigned composition offsets and a version 1 edit list. */
function v1Moov(entryType = 'avc1') {
  const tkhd = full(
    'tkhd',
    1,
    [0, 8],
    [0, 8],
    1,
    0,
    [400, 8],
    0,
    0,
    0,
    0,
    0x10000,
    0,
    0,
    0,
    0x10000,
    0,
    0,
    0,
    0x40000000,
    640 << 16,
    360 << 16,
  );
  const mdhd = full('mdhd', 1, [0, 8], [0, 8], 30, [3, 8], 0);
  const hdlr = full('hdlr', 0, 0, 'vide', 0, 0, 0, '\0');
  const entry = box(
    entryType,
    new Uint8Array(24),
    bytes([640, 2], [360, 2]),
    new Uint8Array(50),
    box('avcC', AVCC),
  );
  const stbl = box(
    'stbl',
    full('stsd', 0, 1, entry),
    full('stts', 0, 1, 3, 1),
    full('ctts', 0, 1, 3, 1),
    full('stsc', 0, 1, 1, 3, 1),
    full('stsz', 0, 25, 3),
    full('stco', 0, 1, 1000),
  );
  const mdia = box('mdia', mdhd, hdlr, box('minf', stbl));
  const elst = box('edts', full('elst', 1, 1, [2000, 8], [1, 8], 1 << 16));
  const mvhd = full('mvhd', 1, [0, 8], [0, 8], 1000, [100, 8]);
  return join([mvhd, box('trak', tkhd, elst, mdia)]);
}

describe('less common file forms', () => {
  it('read 64-bit headers, a fixed frame size, every frame a key, and a version 1 edit list', () => {
    const t = readTrack(v1Moov())!;
    expect(t.codec).toBe('avc1.64002a');
    expect(t.frames.map((f) => [f.offset, f.size, f.key])).toEqual([
      [1000, 25, true],
      [1025, 25, true],
      [1050, 25, true],
    ]);
    expect(t.frames.map((f) => Math.round(f.time * 30))).toEqual([0, 1, 2]);
    expect(t.rotation).toBe(0);
  });

  it('read avc3, and skip codecs it can’t decode', () => {
    expect(readTrack(v1Moov('avc3'))!.codec).toBe('avc3.64002a');
    expect(readTrack(v1Moov('mp4v'))).toBeNull();
  });

  it('read boxes with 64-bit sizes, and a last box that runs to the end', async () => {
    const big = bytes(1, 'mdat', [24, 8], 0, 0);
    const toEnd = join([bytes(0, 'moov'), v1Moov()]);
    const all = join([box('ftyp', bytes('isom')), big, toEnd]);
    expect(boxes(all).map((b) => b.type)).toEqual(['ftyp', 'mdat', 'moov']);
    expect(boxes(all)[1].body).toHaveLength(8);
    expect(
      (await readIndex(new Blob([all] as BlobPart[])))?.frames,
    ).toHaveLength(3);
  });

  it('give up on a box too small to be one', async () => {
    expect(
      await readIndex(new Blob([bytes(4, 'junk', 0, 0)] as BlobPart[])),
    ).toBeNull();
  });
});
