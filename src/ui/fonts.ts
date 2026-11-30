// The fonts to offer: well-known ones, kept to those this computer has.

const CANDIDATES = [
  'Helvetica Neue',
  'Avenir Next',
  'Avenir Next Condensed',
  'Futura',
  'Gill Sans',
  'Optima',
  'Arial',
  'Arial Black',
  'Impact',
  'Verdana',
  'Trebuchet MS',
  'Georgia',
  'Times New Roman',
  'Palatino',
  'Baskerville',
  'Didot',
  'Rockwell',
  'American Typewriter',
  'Courier New',
  'Menlo',
  'Marker Felt',
  'Chalkboard SE',
  'Noteworthy',
  'Bradley Hand',
  'Snell Roundhand',
  'Segoe UI',
  'Roboto',
  'DejaVu Sans',
  'Liberation Sans',
];

let cache: string[] | null = null;

/** Whether text in a font measures differently from each fallback: if so, it's installed. */
function installed(ctx: CanvasRenderingContext2D, font: string): boolean {
  const sample = 'mmmmmmmmmmlliWWQ@#0123';
  return ['monospace', 'serif', 'sans-serif'].some((base) => {
    ctx.font = `72px ${base}`;
    const a = ctx.measureText(sample).width;
    ctx.font = `72px "${font}", ${base}`;
    return ctx.measureText(sample).width !== a;
  });
}

export function availableFonts(): string[] {
  if (cache) return cache;
  const ctx = document.createElement('canvas').getContext('2d');
  const found = ctx ? CANDIDATES.filter((f) => installed(ctx, f)) : [];
  cache = found.length ? found : ['Helvetica Neue', 'Arial', 'Georgia'];
  return cache;
}
