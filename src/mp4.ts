// Writes H.264 frames from the browser's video encoder into an MP4 file (one video track, no
// sound), the kind iMovie imports. The frames go in one block, the index after them.

export interface Sample {
  data: Uint8Array;
  key: boolean;
}

export interface Track {
  width: number;
  height: number;
  fps: number;
  /** The encoder's avcC record (its decoder config's `description`). */
  avcc: Uint8Array;
  samples: readonly Sample[];
}

const enc = new TextEncoder();

/** Bytes, written big-endian. */
class Bytes {
  parts: number[] = [];
  u8(n: number) {
    this.parts.push(n & 0xff);
    return this;
  }
  u16(n: number) {
    return this.u8(n >>> 8).u8(n);
  }
  u32(n: number) {
    return this.u16(Math.floor(n / 0x10000)).u16(n & 0xffff);
  }
  u64(n: number) {
    return this.u32(Math.floor(n / 0x100000000)).u32(n >>> 0);
  }
  str(s: string) {
    for (const b of enc.encode(s)) this.u8(b);
    return this;
  }
  zeros(n: number) {
    for (let i = 0; i < n; i++) this.u8(0);
    return this;
  }
  raw(b: ArrayLike<number>) {
    for (let i = 0; i < b.length; i++) this.parts.push(b[i]);
    return this;
  }
  bytes() {
    return Uint8Array.from(this.parts);
  }
}

/** A box: its size, its four-letter type, then its contents. */
export function box(type: string, ...contents: Uint8Array[]): Uint8Array {
  const size = 8 + contents.reduce((n, c) => n + c.length, 0);
  const out = new Uint8Array(size);
  new DataView(out.buffer).setUint32(0, size);
  out.set(enc.encode(type), 4);
  let at = 8;
  for (const c of contents) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

/** A full box: a box whose contents start with a version and flags. */
const full = (type: string, version: number, flags: number, body: Bytes) =>
  box(
    type,
    new Bytes()
      .u8(version)
      .u8(flags >>> 16)
      .u16(flags & 0xffff)
      .bytes(),
    body.bytes(),
  );

const MATRIX = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000];
const matrix = (b: Bytes) => MATRIX.reduce((acc, n) => acc.u32(n), b);

function moov(t: Track, dataOffset: number): Uint8Array {
  const n = t.samples.length;
  const ms = Math.round((n / t.fps) * 1000);
  const mvhd = full(
    'mvhd',
    0,
    0,
    matrix(
      new Bytes()
        .u32(0)
        .u32(0)
        .u32(1000)
        .u32(ms)
        .u32(0x10000)
        .u16(0x100)
        .zeros(10),
    )
      .zeros(24)
      .u32(2),
  );
  const tkhd = full(
    'tkhd',
    0,
    3, // enabled, in the movie
    matrix(
      new Bytes()
        .u32(0)
        .u32(0)
        .u32(1)
        .u32(0)
        .u32(ms)
        .zeros(8)
        .u16(0)
        .u16(0)
        .u16(0)
        .u16(0),
    )
      .u32(t.width * 0x10000)
      .u32(t.height * 0x10000),
  );
  // Each frame lasts one tick of a clock running at the frame rate.
  const mdhd = full(
    'mdhd',
    0,
    0,
    new Bytes().u32(0).u32(0).u32(t.fps).u32(n).u16(0x55c4).u16(0),
  ); // language: und
  const hdlr = full(
    'hdlr',
    0,
    0,
    new Bytes().u32(0).str('vide').zeros(12).str('VideoHandler').u8(0),
  );
  const vmhd = full('vmhd', 0, 1, new Bytes().zeros(8));
  const dinf = box(
    'dinf',
    full('dref', 0, 0, new Bytes().u32(1).raw(full('url ', 0, 1, new Bytes()))),
  );
  // Rec. 709 colour, limited range: what the encoder writes, and what editors assume.
  const colr = box(
    'colr',
    new Bytes().str('nclx').u16(1).u16(1).u16(1).u8(0).bytes(),
  );
  const avc1 = box(
    'avc1',
    new Bytes()
      .zeros(6)
      .u16(1)
      .zeros(16)
      .u16(t.width)
      .u16(t.height)
      .u32(0x480000)
      .u32(0x480000)
      .u32(0)
      .u16(1)
      .zeros(32)
      .u16(0x18)
      .u16(0xffff)
      .bytes(),
    box('avcC', t.avcc),
    colr,
  );
  const stsd = full('stsd', 0, 0, new Bytes().u32(1).raw(avc1));
  const stts = full('stts', 0, 0, new Bytes().u32(1).u32(n).u32(1));
  const keys = t.samples.flatMap((s, i) => (s.key ? [i + 1] : []));
  const stss = full(
    'stss',
    0,
    0,
    keys.reduce((b, k) => b.u32(k), new Bytes().u32(keys.length)),
  );
  const stsc = full('stsc', 0, 0, new Bytes().u32(1).u32(1).u32(n).u32(1));
  const stsz = full(
    'stsz',
    0,
    0,
    t.samples.reduce((b, s) => b.u32(s.data.length), new Bytes().u32(0).u32(n)),
  );
  const stco =
    dataOffset > 0xffffffff
      ? full('co64', 0, 0, new Bytes().u32(1).u64(dataOffset))
      : full('stco', 0, 0, new Bytes().u32(1).u32(dataOffset));
  const stbl = box('stbl', stsd, stts, stss, stsc, stsz, stco);
  const minf = box('minf', vmhd, dinf, stbl);
  const mdia = box('mdia', mdhd, hdlr, minf);
  return box('moov', mvhd, box('trak', tkhd, mdia));
}

export const FTYP = box(
  'ftyp',
  new Bytes().str('isom').u32(0x200).str('isomiso2avc1mp41').bytes(),
);

/** The MP4 file's parts, in order: ready for a Blob. */
export function mp4(t: Track): Uint8Array[] {
  const size = t.samples.reduce((n, s) => n + s.data.length, 0);
  // A frame block over 4 GB needs a 64-bit size.
  const large = size + 8 > 0xffffffff;
  const head = large
    ? new Bytes()
        .u32(1)
        .str('mdat')
        .u64(size + 16)
        .bytes()
    : new Bytes()
        .u32(size + 8)
        .str('mdat')
        .bytes();
  return [
    FTYP,
    head,
    ...t.samples.map((s) => s.data),
    moov(t, FTYP.length + head.length),
  ];
}
