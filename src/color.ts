// Colours as #rrggbb, and whether one is near enough the key colour to vanish with it.

export function rgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const full =
    h.length === 3
      ? [...h].map((c) => c + c).join('')
      : h.padEnd(6, '0').slice(0, 6);
  const n = parseInt(full, 16) || 0;
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** Hue in degrees, and saturation and lightness from 0 to 1. */
export function hsl(hex: string): [number, number, number] {
  const [r, g, b] = rgb(hex).map((v) => v / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d === 0) return [0, 0, l];
  const s = d / (1 - Math.abs(2 * l - 1));
  const h =
    max === r
      ? ((g - b) / d + 6) % 6
      : max === g
        ? (b - r) / d + 2
        : (r - g) / d + 4;
  return [h * 60, s, l];
}

/** Whether a colour is close enough in hue to the key that keying would eat into it. */
export function nearKey(color: string, key: string): boolean {
  if (!color) return false;
  const [h1, s1, l1] = hsl(color);
  const [h2] = hsl(key);
  if (s1 < 0.25 || l1 < 0.12 || l1 > 0.92) return false;
  const gap = Math.abs(((h1 - h2 + 540) % 360) - 180);
  return gap < 40;
}
