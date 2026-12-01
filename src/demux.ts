// Reads the video track of an MP4 or MOV file (as phones, GoPros and drones write them): its
// codec, size and turn, and where each frame's bytes are and when it shows, so frames can be
// decoded exactly with the browser's video decoder. Only the index (the moov box) is read up
// front; frames are read from the file as they're needed.

export interface FrameInfo {
  /** Where its bytes are in the file. */
  offset: number;
  size: number;
  /** When it shows, in seconds from the clip's start (after any edit list). */
  time: number;
  duration: number;
  key: boolean;
}

export interface VideoTrack {
  /** For VideoDecoder: e.g. avc1.64002a or hvc1.1.6.L120.90. */
  codec: string;
  description: Uint8Array;
  /** As stored, before turning. */
  width: number;
  height: number;
  /** Degrees clockwise to turn each frame to show it upright: 0, 90, 180 or 270. */
  rotation: number;
  /** In decode order. */
  frames: FrameInfo[];
}

interface Box {
  type: string;
  /** The box's contents, after its header. */
  body: Uint8Array;
}

const text = new TextDecoder('latin1');
const view = (b: Uint8Array) =>
  new DataView(b.buffer, b.byteOffset, b.byteLength);

/** The boxes in some bytes, in order. */
export function boxes(bytes: Uint8Array): Box[] {
  const out: Box[] = [];
  const v = view(bytes);
  let at = 0;
  while (at + 8 <= bytes.length) {
    let size = v.getUint32(at);
    const type = text.decode(bytes.subarray(at + 4, at + 8));
    let head = 8;
    if (size === 1) {
      size = Number(v.getBigUint64(at + 8));
      head = 16;
    } else if (size === 0) size = bytes.length - at;
    if (size < head || at + size > bytes.length) break;
    out.push({ type, body: bytes.subarray(at + head, at + size) });
    at += size;
  }
  return out;
}

const child = (b: Box | undefined, type: string) =>
  b ? boxes(b.body).find((x) => x.type === type) : undefined;
const path = (b: Box | undefined, ...types: string[]) => types.reduce(child, b);

/** A full box's version, and its contents after the version and flags. */
const full = (b: Box) => ({ version: b.body[0], v: view(b.body), at: 4 });

const hex2 = (n: number) => n.toString(16).padStart(2, '0');

/** The codec string for an H.264 track, from its avcC record. */
export function avcCodec(type: string, avcC: Uint8Array): string {
  return `${type}.${hex2(avcC[1])}${hex2(avcC[2])}${hex2(avcC[3])}`;
}

/** The codec string for an HEVC track, from its hvcC record. */
export function hevcCodec(type: string, c: Uint8Array): string {
  const space = c[1] >> 6;
  const tier = (c[1] >> 5) & 1;
  const profile = c[1] & 0x1f;
  let compat = view(c).getUint32(2);
  // The compatibility flags are written with their bits reversed.
  let reversed = 0;
  for (let i = 0; i < 32; i++) {
    reversed = (reversed << 1) | (compat & 1);
    compat >>>= 1;
  }
  const constraints = Array.from(c.subarray(6, 12));
  while (constraints.length && constraints[constraints.length - 1] === 0)
    constraints.pop();
  const parts = [
    `${['', 'A', 'B', 'C'][space]}${profile}`,
    (reversed >>> 0).toString(16),
    `${tier ? 'H' : 'L'}${c[12]}`,
    ...constraints.map((b) => b.toString(16).toUpperCase()),
  ];
  return `${type}.${parts.join('.')}`;
}

/** How far a track's matrix turns it, to the nearest quarter. */
export function rotationOf(tkhd: Box): number {
  const { version, v } = full(tkhd);
  const m = version === 1 ? 4 + 48 : 4 + 36;
  const a = v.getInt32(m) / 65536;
  const b = v.getInt32(m + 4) / 65536;
  const deg = Math.round((Math.atan2(b, a) * 180) / Math.PI / 90) * 90;
  return ((deg % 360) + 360) % 360;
}

/** The video track in a moov box, or null if there's none this can read. */
export function readTrack(moov: Uint8Array): VideoTrack | null {
  const top = boxes(moov);
  const movieScale = (() => {
    const mvhd = top.find((b) => b.type === 'mvhd');
    if (!mvhd) return 1000;
    const { version, v } = full(mvhd);
    return v.getUint32(version === 1 ? 4 + 16 : 4 + 8);
  })();
  for (const trak of top.filter((b) => b.type === 'trak')) {
    const mdia = child(trak, 'mdia');
    const hdlr = child(mdia, 'hdlr');
    if (!hdlr || text.decode(hdlr.body.subarray(8, 12)) !== 'vide') continue;
    const mdhd = child(mdia, 'mdhd')!;
    const { version: mv, v: md } = full(mdhd);
    const scale = md.getUint32(mv === 1 ? 4 + 16 : 4 + 8);
    const stbl = path(mdia, 'minf', 'stbl');
    const stsd = child(stbl, 'stsd');
    if (!stbl || !stsd) continue;
    const entry = boxes(stsd.body.subarray(8))[0];
    if (!entry) continue;
    const ev = view(entry.body);
    const width = ev.getUint16(24);
    const height = ev.getUint16(26);
    const inner = boxes(entry.body.subarray(78));
    let codec: string;
    let description: Uint8Array;
    const avcC = inner.find((b) => b.type === 'avcC');
    const hvcC = inner.find((b) => b.type === 'hvcC');
    if ((entry.type === 'avc1' || entry.type === 'avc3') && avcC) {
      codec = avcCodec(entry.type, avcC.body);
      description = avcC.body.slice();
    } else if ((entry.type === 'hvc1' || entry.type === 'hev1') && hvcC) {
      codec = hevcCodec(entry.type, hvcC.body);
      description = hvcC.body.slice();
    } else continue;

    // Decode times, from the run lengths in stts.
    const dts: number[] = [];
    const durations: number[] = [];
    {
      const { v, at } = full(child(stbl, 'stts')!);
      let t = 0;
      for (let i = 0, n = v.getUint32(at); i < n; i++) {
        const count = v.getUint32(at + 4 + i * 8);
        const delta = v.getUint32(at + 8 + i * 8);
        for (let j = 0; j < count; j++) {
          dts.push(t);
          durations.push(delta);
          t += delta;
        }
      }
    }
    const count = dts.length;
    // Show times: decode times plus the composition offsets in ctts (B-frames).
    const pts = dts.slice();
    const ctts = child(stbl, 'ctts');
    if (ctts) {
      const { version, v, at } = full(ctts);
      let k = 0;
      for (let i = 0, n = v.getUint32(at); i < n; i++) {
        const runs = v.getUint32(at + 4 + i * 8);
        const off =
          version === 1
            ? v.getInt32(at + 8 + i * 8)
            : v.getUint32(at + 8 + i * 8);
        for (let j = 0; j < runs && k < count; j++) pts[k++] += off;
      }
    }
    // Key frames: listed in stss, or every frame if it's absent.
    const keys = new Set<number>();
    const stss = child(stbl, 'stss');
    if (stss) {
      const { v, at } = full(stss);
      for (let i = 0, n = v.getUint32(at); i < n; i++)
        keys.add(v.getUint32(at + 4 + i * 4) - 1);
    }
    // Sizes.
    const sizes: number[] = [];
    {
      const { v, at } = full(child(stbl, 'stsz')!);
      const fixed = v.getUint32(at);
      const n = v.getUint32(at + 4);
      for (let i = 0; i < n; i++)
        sizes.push(fixed || v.getUint32(at + 8 + i * 4));
    }
    // Chunk offsets, then which frames are in which chunk (stsc), give each frame's offset.
    const chunks: number[] = [];
    const stco = child(stbl, 'stco');
    const co64 = child(stbl, 'co64');
    if (stco) {
      const { v, at } = full(stco);
      for (let i = 0, n = v.getUint32(at); i < n; i++)
        chunks.push(v.getUint32(at + 4 + i * 4));
    } else if (co64) {
      const { v, at } = full(co64);
      for (let i = 0, n = v.getUint32(at); i < n; i++)
        chunks.push(Number(v.getBigUint64(at + 4 + i * 8)));
    }
    const offsets: number[] = [];
    {
      const { v, at } = full(child(stbl, 'stsc')!);
      const n = v.getUint32(at);
      const runs = Array.from({ length: n }, (_, i) => ({
        first: v.getUint32(at + 4 + i * 12) - 1,
        per: v.getUint32(at + 8 + i * 12),
      }));
      let s = 0;
      for (let r = 0; r < runs.length; r++) {
        const last = r + 1 < runs.length ? runs[r + 1].first : chunks.length;
        for (let c = runs[r].first; c < last; c++) {
          let off = chunks[c];
          for (let j = 0; j < runs[r].per && s < count; j++) {
            offsets.push(off);
            off += sizes[s++];
          }
        }
      }
    }
    // The edit list: an empty edit first delays the clip; a media edit says where it starts.
    let delay = 0;
    let start = Math.min(...pts);
    const elst = path(trak, 'edts', 'elst');
    if (elst) {
      const { version, v, at } = full(elst);
      const n = v.getUint32(at);
      const size = version === 1 ? 20 : 12;
      for (let i = 0; i < n; i++) {
        const e = at + 4 + i * size;
        const duration =
          version === 1 ? Number(v.getBigUint64(e)) : v.getUint32(e);
        const mediaTime =
          version === 1 ? Number(v.getBigInt64(e + 8)) : v.getInt32(e + 4);
        if (mediaTime === -1) delay += duration / movieScale;
        else {
          start = mediaTime;
          break;
        }
      }
    }
    const frames: FrameInfo[] = [];
    for (let i = 0; i < count && i < sizes.length && i < offsets.length; i++)
      frames.push({
        offset: offsets[i],
        size: sizes[i],
        time: (pts[i] - start) / scale + delay,
        duration: durations[i] / scale,
        key: stss ? keys.has(i) : true,
      });
    return {
      codec,
      description,
      width,
      height,
      rotation: rotationOf(child(trak, 'tkhd')!),
      frames,
    };
  }
  return null;
}

/** Finds and reads the moov box in a file, without reading the frames. Null for a file it
 * can't use (no moov, or a fragmented one, whose frames are listed elsewhere). */
export async function readIndex(file: Blob): Promise<VideoTrack | null> {
  let at = 0;
  while (at + 8 <= file.size) {
    const head = new Uint8Array(await file.slice(at, at + 16).arrayBuffer());
    const v = view(head);
    let size = v.getUint32(0);
    const type = text.decode(head.subarray(4, 8));
    let headSize = 8;
    if (size === 1) {
      size = Number(v.getBigUint64(8));
      headSize = 16;
    } else if (size === 0) size = file.size - at;
    if (size < headSize) return null;
    if (type === 'moov') {
      const moov = new Uint8Array(
        await file.slice(at + headSize, at + size).arrayBuffer(),
      );
      if (boxes(moov).some((b) => b.type === 'mvex')) return null;
      return readTrack(moov);
    }
    at += size;
  }
  return null;
}
