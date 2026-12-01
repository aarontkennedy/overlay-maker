// Makes e2e/fixtures/frames.mp4: a 3-second, 30 fps, 640x360 test clip whose every frame shows
// its number in binary, so a test can tell exactly which frame it's looking at: seven squares
// across the top, 60 wide and 80 apart from x 20, y 20, white for a 1 (lowest bit first) and
// black for a 0, on a colour that changes each frame. Colour management can't blur black and
// white the way it shifts colours.
//
// Run with the dev server up: npm run dev -- --port 5199, then
// node e2e/fixtures/make-clip.mjs http://localhost:5199/
import { writeFileSync } from 'node:fs';
import { chromium } from '@playwright/test';

const url = process.argv[2] ?? 'http://localhost:5199/';
const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto(url);
const bytes = await page.evaluate(async () => {
  const { mp4 } = await import('/src/mp4.ts');
  const [w, h, fps, n] = [640, 360, 30, 90];
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { alpha: false });
  const samples = [];
  let avcc;
  const enc = new VideoEncoder({
    output(chunk, meta) {
      if (meta?.decoderConfig?.description && !avcc)
        avcc = new Uint8Array(meta.decoderConfig.description);
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      samples.push({ data, key: chunk.type === 'key' });
    },
    error(e) {
      throw e;
    },
  });
  enc.configure({
    codec: 'avc1.42e01e',
    width: w,
    height: h,
    framerate: fps,
    bitrate: 4_000_000,
    avc: { format: 'avc' },
  });
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = `rgb(${(i % 30) * 8}, ${40 + 80 * Math.floor(i / 30)}, 60)`;
    ctx.fillRect(0, 0, w, h);
    for (let bit = 0; bit < 7; bit++) {
      ctx.fillStyle = (i >> bit) & 1 ? '#fff' : '#000';
      ctx.fillRect(20 + bit * 80, 20, 60, 60);
    }
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 120px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(String(i), w / 2, h / 2 + 80);
    const frame = new VideoFrame(canvas, {
      timestamp: Math.round((i * 1e6) / fps),
      duration: Math.round(1e6 / fps),
    });
    enc.encode(frame, { keyFrame: i % 30 === 0 });
    frame.close();
  }
  await enc.flush();
  const parts = mp4({ width: w, height: h, fps, avcc, samples });
  const blob = new Blob(parts);
  return Array.from(new Uint8Array(await blob.arrayBuffer()));
});
writeFileSync(new URL('./frames.mp4', import.meta.url), Uint8Array.from(bytes));
await browser.close();
console.log(`frames.mp4: ${bytes.length} bytes`);
