// Fetching a map for a route layer: OpenStreetMap's tiles, put together into one picture.
// It's fetched once and kept, so exports don't depend on the network.
import { mapArea, tilesFor, tileUrl, type Bounds } from '../basemap';
import type { Prepared } from '../route';

export class MapError extends Error {}

const OFFLINE =
  'Couldn’t load the map. Check the internet connection and try again.';

const BUSY = 'The map service is busy. Try again in a minute.';

async function get(url: string, init?: RequestInit): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, init);
  } catch {
    throw new MapError(OFFLINE);
  }
  if ([429, 502, 503, 504].includes(res.status)) throw new MapError(BUSY);
  if (!res.ok) throw new MapError(OFFLINE);
  return res;
}

const toBlob = (canvas: HTMLCanvasElement) =>
  new Promise<Blob>((done, fail) =>
    canvas.toBlob(
      (b) => (b ? done(b) : fail(new MapError('The map couldn’t be made.'))),
      'image/png',
    ),
  );

/** A map picture for a route in a box, and the area it covers. */
export async function makeMap(
  route: Prepared,
  box: { w: number; h: number; pad: number; below: number },
): Promise<{ blob: Blob; bounds: Bounds }> {
  const area = mapArea(route, box);
  const canvas = document.createElement('canvas');
  const ctx = canvas.getContext('2d')!;
  const t = tilesFor(area.bounds, area.perDegree);
  canvas.width = (t.x1 - t.x0 + 1) * 256;
  canvas.height = (t.y1 - t.y0 + 1) * 256;
  const jobs: (() => Promise<void>)[] = [];
  for (let x = t.x0; x <= t.x1; x++)
    for (let y = t.y0; y <= t.y1; y++)
      jobs.push(async () => {
        const res = await get(tileUrl(t.z, x, y));
        const img = await createImageBitmap(await res.blob());
        ctx.drawImage(img, (x - t.x0) * 256, (y - t.y0) * 256);
        img.close();
      });
  // A few at a time: the tile servers are shared.
  const run = async () => {
    for (let job = jobs.shift(); job; job = jobs.shift()) await job();
  };
  await Promise.all([run(), run(), run(), run()]);
  return { blob: await toBlob(canvas), bounds: t.bounds };
}
