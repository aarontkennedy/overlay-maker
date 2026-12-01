// Exports: a still as a PNG, or the whole video as an MP4 on the key colour.
import { mp4, type Sample } from './mp4';
import { frameOf, type Project } from './model';
import { drawFrame, type Images } from './render';

/** A still: every layer fully shown, on the key colour or see-through. */
export async function exportPng(
  project: Project,
  images: Images,
  transparent: boolean,
): Promise<Blob> {
  const { w, h } = frameOf(project);
  const canvas = document.createElement('canvas');
  canvas.width = w * project.scale;
  canvas.height = h * project.scale;
  const ctx = canvas.getContext('2d')!;
  drawFrame(
    ctx,
    project,
    {
      time: null,
      background: transparent ? null : project.key,
      scale: project.scale,
    },
    images,
  );
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) =>
        b ? resolve(b) : reject(new Error('The image could not be made.')),
      'image/png',
    ),
  );
}

/** Bits per second: plenty, so the key colour's edges stay clean. */
export const bitrate = (width: number, height: number, fps: number) =>
  Math.round(width * height * fps * 0.35);

/** H.264 profiles to try, best first: High, then Main, then Baseline, at levels that fit 4K. */
const CODECS = [
  'avc1.640034',
  'avc1.640033',
  'avc1.64002a',
  'avc1.640028',
  'avc1.4d0034',
  'avc1.4d0028',
  'avc1.42e034',
  'avc1.42e028',
];

/** The first H.264 setting this browser can encode at this size, if any. */
export async function pickCodec(
  width: number,
  height: number,
  fps: number,
): Promise<VideoEncoderConfig | null> {
  if (typeof VideoEncoder === 'undefined') return null;
  for (const codec of CODECS) {
    const config: VideoEncoderConfig = {
      codec,
      width,
      height,
      framerate: fps,
      bitrate: bitrate(width, height, fps),
      avc: { format: 'avc' },
      latencyMode: 'quality',
    };
    try {
      const { supported } = await VideoEncoder.isConfigSupported(config);
      if (supported) return config;
    } catch {
      // Some browsers throw instead of answering no.
    }
  }
  return null;
}

export class Cancelled extends Error {}

/** The video, frame by frame: as fast as the computer can draw and encode, never dropping one. */
export async function exportMp4(
  project: Project,
  images: Images,
  onProgress: (done: number) => void,
  signal?: AbortSignal,
  /** Gets each frame ready before it's drawn: finds each video's frame for that moment. */
  beforeFrame?: (t: number) => Promise<void>,
): Promise<Blob> {
  const { w, h } = frameOf(project);
  const width = w * project.scale;
  const height = h * project.scale;
  const fps = project.fps;
  const config = await pickCodec(width, height, fps);
  if (!config)
    throw new Error('This browser can’t make MP4 video. Try Chrome or Safari.');
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false })!;
  const samples: Sample[] = [];
  let avcc: Uint8Array | undefined;
  let failure: unknown;
  const encoder = new VideoEncoder({
    output(chunk, meta) {
      const desc = meta?.decoderConfig?.description;
      if (desc && !avcc)
        avcc = new Uint8Array(
          ArrayBuffer.isView(desc)
            ? desc.buffer.slice(
                desc.byteOffset,
                desc.byteOffset + desc.byteLength,
              )
            : desc,
        );
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      samples.push({ data, key: chunk.type === 'key' });
    },
    error(e) {
      failure = e;
    },
  });
  encoder.configure(config);
  const total = Math.max(1, Math.round(project.duration * fps));
  try {
    for (let i = 0; i < total; i++) {
      if (signal?.aborted) throw new Cancelled();
      if (failure) throw failure;
      if (beforeFrame) await beforeFrame(i / fps);
      drawFrame(
        ctx,
        project,
        { time: i / fps, background: project.key, scale: project.scale },
        images,
      );
      // A snapshot of the finished drawing: Safari can otherwise encode the canvas before
      // its latest drawing has landed, a frame or two behind.
      const bitmap = await createImageBitmap(canvas);
      const frame = new VideoFrame(bitmap, {
        timestamp: Math.round((i * 1e6) / fps),
        duration: Math.round(1e6 / fps),
      });
      encoder.encode(frame, { keyFrame: i % (fps * 2) === 0 });
      frame.close();
      bitmap.close();
      // Let the encoder catch up, and the page show progress.
      while (encoder.encodeQueueSize > 4)
        await new Promise((r) => setTimeout(r, 1));
      if (i % 5 === 0) {
        onProgress(i / total);
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    await encoder.flush();
    if (failure) throw failure;
  } finally {
    if (encoder.state !== 'closed') encoder.close();
  }
  if (!avcc) throw new Error('The video encoder gave no settings.');
  onProgress(1);
  return new Blob(mp4({ width, height, fps, avcc, samples }) as BlobPart[], {
    type: 'video/mp4',
  });
}

/** Saves a file to the computer's Downloads. */
export function download(blob: Blob, name: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}
