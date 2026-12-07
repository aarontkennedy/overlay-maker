import { describe, expect, it } from 'vitest';
import { newLayer, newProject, type Layer, type Project } from './model';
import {
  drawFrame,
  drawLayer,
  fontOf,
  layoutText,
  typed,
  wrap,
} from './render';
import { fakeCtx } from './test/fake-ctx';
import { stateAt } from './anim';

const measure = (s: string) => s.length * 10;
const FRAME = { w: 1920, h: 1080 };

function project(...layers: Layer[]): Project {
  const p = newProject();
  p.layers = layers;
  return p;
}

const layer = (kind: Layer['kind'], over: Partial<Layer> = {}): Layer => ({
  ...newLayer(kind, newProject()),
  ...over,
});

describe('wrapping', () => {
  it('breaks between words to fit the width', () => {
    expect(wrap(measure, 'one two three four', 90)).toEqual([
      'one two',
      'three',
      'four',
    ]);
  });

  it('keeps the text’s own line breaks', () => {
    expect(wrap(measure, 'a\nb c', 1000)).toEqual(['a', 'b c']);
  });

  it('breaks a word too long for a line between letters', () => {
    expect(wrap(measure, 'abcdefghij', 40)).toEqual(['abcd', 'efgh', 'ij']);
  });

  it('keeps an empty line', () => {
    expect(wrap(measure, '', 100)).toEqual(['']);
  });
});

describe('typing', () => {
  it('shows the first characters, counting line breaks', () => {
    expect(typed(['abc', 'de'], 2)).toEqual(['ab', '']);
    expect(typed(['abc', 'de'], 4)).toEqual(['abc', '']);
    expect(typed(['abc', 'de'], 5)).toEqual(['abc', 'd']);
  });
});

describe('fonts', () => {
  it('name the font, then fall back', () => {
    expect(
      fontOf({ italic: true, weight: 700, size: 96, font: 'Futura' }),
    ).toMatch(/^italic 700 96px "Futura", /);
    expect(
      fontOf({ italic: false, weight: 400, size: 20, font: 'A "B"' }),
    ).toMatch(/^400 20px "A B"/);
  });

  it('text is as tall as its lines', () => {
    const { ctx } = fakeCtx();
    const l = layer('text', {
      text: 'aa bb',
      size: 100,
      w: 120,
      lineHeight: 1.2,
    });
    expect(layoutText(ctx, l)).toEqual({ lines: ['aa', 'bb'], height: 240 });
  });
});

describe('drawing a frame', () => {
  it('fills the key colour, then each layer in order', () => {
    const { ctx, calls } = fakeCtx();
    drawFrame(
      ctx,
      project(layer('rect', { id: 'a' }), layer('ellipse')),
      { time: 2, background: '#00ff00', scale: 1 },
      new Map(),
    );
    expect(calls.find((c) => c.name === 'fillRect')).toMatchObject({
      args: [0, 0, 1920, 1080],
      fill: '#00ff00',
    });
    const shapes = calls
      .filter((c) => c.name === 'roundRect' || c.name === 'ellipse')
      .map((c) => c.name);
    expect(shapes).toEqual(['roundRect', 'ellipse']);
  });

  it('leaves a see-through still clear', () => {
    const { ctx, names } = fakeCtx();
    drawFrame(
      ctx,
      project(),
      { time: null, background: null, scale: 2 },
      new Map(),
    );
    expect(names()).toContain('clearRect');
    expect(names()).not.toContain('fillRect');
  });

  it('draws at the export scale', () => {
    const { ctx, calls } = fakeCtx();
    drawFrame(
      ctx,
      project(layer('rect', { x: 100, y: 50 })),
      { time: 1, background: '#000', scale: 2 },
      new Map(),
    );
    expect(calls.find((c) => c.name === 'translate')?.args).toEqual([200, 100]);
    expect(calls.find((c) => c.name === 'fillRect')?.args).toEqual([
      0, 0, 3840, 2160,
    ]);
  });

  it('skips layers that are out at that moment', () => {
    const { ctx, names } = fakeCtx();
    drawFrame(
      ctx,
      project(layer('rect', { start: 3 })),
      { time: 1, background: null, scale: 1 },
      new Map(),
    );
    expect(names()).not.toContain('roundRect');
  });
});

describe('drawing layers', () => {
  const shown = (l: Layer, t: number | null = null) => stateAt(l, t, FRAME);

  it('text: an outline under the letters, with the shadow only under the outline', () => {
    const { ctx, calls } = fakeCtx();
    const l = layer('text', {
      text: 'Hi',
      strokeWidth: 4,
      stroke: '#111111',
      shadow: true,
      shadowColor: '#000000',
    });
    drawLayer(ctx, l, shown(l), 1, new Map());
    const stroke = calls.find((c) => c.name === 'strokeText')!;
    const fill = calls.find((c) => c.name === 'fillText')!;
    expect(calls.indexOf(stroke)).toBeLessThan(calls.indexOf(fill));
    expect(stroke.shadow).toBe('#000000');
    expect(fill.shadow).toBe('transparent');
    expect(fill.fill).toBe('#ffffff');
  });

  it('text: the shadow goes under the letters when there’s no outline', () => {
    const { ctx, calls } = fakeCtx();
    const l = layer('text', {
      text: 'Hi',
      shadow: true,
      shadowColor: '#222222',
    });
    drawLayer(ctx, l, shown(l), 1, new Map());
    expect(calls.find((c) => c.name === 'fillText')?.shadow).toBe('#222222');
    expect(calls.some((c) => c.name === 'strokeText')).toBe(false);
  });

  it.each(['left', 'center', 'right'] as const)('text aligned %s', (align) => {
    const { ctx, calls } = fakeCtx();
    const l = layer('text', { text: 'Hi', align, w: 400 });
    drawLayer(ctx, l, shown(l), 1, new Map());
    expect(calls.find((c) => c.name === 'fillText')?.args[1]).toBe(
      { left: -200, center: 0, right: 200 }[align],
    );
  });

  it('text: a typewriter shows only the typed letters', () => {
    const { ctx, calls } = fakeCtx();
    const l = layer('text', {
      text: 'Hello',
      enter: { effect: 'typewriter', duration: 1, ease: 'linear' },
    });
    drawLayer(ctx, l, { ...shown(l, 0.4), chars: 2 }, 1, new Map());
    expect(calls.find((c) => c.name === 'fillText')?.args[0]).toBe('He');
  });

  it('boxes and circles: fill, then outline', () => {
    const { ctx, calls } = fakeCtx();
    const l = layer('rect', {
      fill: '#123456',
      strokeWidth: 3,
      stroke: '#abcdef',
      radius: 999,
      shadow: true,
    });
    drawLayer(ctx, l, shown(l), 1, new Map());
    expect(calls.find((c) => c.name === 'roundRect')?.args[4]).toBe(l.h / 2);
    const fill = calls.find((c) => c.name === 'fill')!;
    const stroke = calls.find((c) => c.name === 'stroke')!;
    expect(fill.fill).toBe('#123456');
    expect(stroke.stroke).toBe('#abcdef');
    expect(stroke.shadow).toBe('transparent');
  });

  it('boxes with no fill draw only their outline', () => {
    const { ctx, names } = fakeCtx();
    const l = layer('ellipse', { fill: '', strokeWidth: 5 });
    drawLayer(ctx, l, shown(l), 1, new Map());
    expect(names()).toContain('stroke');
    expect(names()).not.toContain('fill');
  });

  it('lines are a stroke; arrows add a head', () => {
    const line = fakeCtx();
    const l = layer('line');
    drawLayer(line.ctx, l, shown(l), 1, new Map());
    expect(line.names()).toContain('stroke');
    expect(line.names()).not.toContain('fill');
    const arrow = fakeCtx();
    const a = layer('arrow', { shadow: true });
    drawLayer(arrow.ctx, a, shown(a), 1, new Map());
    expect(arrow.names()).toContain('stroke');
    expect(arrow.calls.find((c) => c.name === 'fill')?.shadow).toBe(
      'transparent',
    );
    const head = fakeCtx();
    const thin = layer('arrow', { strokeWidth: 0 });
    drawLayer(head.ctx, thin, shown(thin), 1, new Map());
    expect(head.names()).not.toContain('stroke');
    expect(head.names()).toContain('fill');
  });

  it('images draw stretched to their box, once loaded', () => {
    const { ctx, calls } = fakeCtx();
    const l = layer('image', { asset: 'img', w: 300, h: 150 });
    const img = {} as CanvasImageSource;
    drawLayer(ctx, l, shown(l), 1, new Map([['img', img]]));
    expect(calls.find((c) => c.name === 'drawImage')?.args).toEqual([
      img,
      -150,
      -75,
      300,
      150,
    ]);
    const empty = fakeCtx();
    drawLayer(empty.ctx, l, shown(l), 1, new Map());
    expect(empty.names()).not.toContain('drawImage');
  });

  it('wipes clip from the left edge', () => {
    const { ctx, calls } = fakeCtx();
    const l = layer('rect', { w: 200, h: 100 });
    drawLayer(ctx, l, { ...shown(l), reveal: 0.5 }, 1, new Map());
    const rect = calls.find((c) => c.name === 'rect')!;
    expect(rect.args[0]).toBe(-104);
    expect(rect.args[2]).toBeCloseTo(104);
    expect(calls.some((c) => c.name === 'clip')).toBe(true);
  });

  it('draws nothing when fully faded, scaled away, wiped or untyped', () => {
    const l = layer('rect');
    for (const s of [
      { opacity: 0 },
      { scale: 0 },
      { reveal: 0 },
      { chars: 0 },
    ]) {
      const { ctx, names } = fakeCtx();
      drawLayer(ctx, l, { ...shown(l), ...s }, 1, new Map());
      expect(names()).toEqual([]);
    }
  });

  it('combines layer and transition opacity', () => {
    const { ctx, calls } = fakeCtx();
    const l = layer('rect', { opacity: 0.5 });
    drawLayer(ctx, l, { ...shown(l), opacity: 0.5 }, 1, new Map());
    expect(calls.find((c) => c.name === 'fill')?.alpha).toBe(0.25);
  });
});

describe('video cells', () => {
  const media = {
    name: 'bow.mp4',
    size: 1,
    duration: 10,
    width: 1920,
    height: 1080,
  };
  const cell = (over: Partial<Layer> = {}) =>
    layer('video', { id: 'v', w: 500, h: 500, media, radius: 20, ...over });

  it('fill, then the frame cropped to fill the cell, clipped to its corners', () => {
    const { ctx, calls } = fakeCtx();
    const l = cell();
    const frame = {} as CanvasImageSource;
    drawLayer(ctx, l, stateAt(l, null, FRAME), 1, new Map([['v', frame]]));
    const names = calls.map((c) => c.name);
    expect(names.indexOf('fill')).toBeLessThan(names.indexOf('drawImage'));
    expect(names.indexOf('clip')).toBeLessThan(names.indexOf('drawImage'));
    expect(calls.find((c) => c.name === 'roundRect')?.args[4]).toBe(20);
    expect(calls.find((c) => c.name === 'drawImage')?.args).toEqual([
      frame,
      420,
      0,
      1080,
      1080,
      -250,
      -250,
      500,
      500,
    ]);
  });

  it('show only the fill until there’s a frame', () => {
    const { ctx, names } = fakeCtx();
    const l = cell();
    drawLayer(ctx, l, stateAt(l, null, FRAME), 1, new Map());
    expect(names()).toContain('fill');
    expect(names()).not.toContain('drawImage');
    const none = fakeCtx();
    const empty = cell({ media: null });
    drawLayer(
      none.ctx,
      empty,
      stateAt(empty, null, FRAME),
      1,
      new Map([['v', {} as CanvasImageSource]]),
    );
    expect(none.names()).not.toContain('drawImage');
  });

  it('crop a still photo to fill the cell, as they do a clip', () => {
    const { ctx, calls } = fakeCtx();
    const l = cell({ media: null, asset: 'photo' });
    const photo = { width: 400, height: 800 } as unknown as CanvasImageSource;
    drawLayer(ctx, l, stateAt(l, null, FRAME), 1, new Map([['photo', photo]]));
    expect(calls.find((c) => c.name === 'drawImage')?.args).toEqual([
      photo,
      0,
      200,
      400,
      400,
      -250,
      -250,
      500,
      500,
    ]);
  });

  it('draw a border over the clip, and no fill when there’s none', () => {
    const { ctx, calls, names } = fakeCtx();
    const l = cell({ fill: '', strokeWidth: 6, stroke: '#ffffff' });
    drawLayer(
      ctx,
      l,
      stateAt(l, null, FRAME),
      1,
      new Map([['v', {} as CanvasImageSource]]),
    );
    expect(names()).not.toContain('fill');
    const stroke = calls.find((c) => c.name === 'stroke')!;
    expect(calls.indexOf(stroke)).toBeGreaterThan(names().indexOf('drawImage'));
    expect(stroke.stroke).toBe('#ffffff');
  });
});

describe('routes', () => {
  const r = {
    name: 'Loop',
    points: [
      [45, -93],
      [45.01, -93],
      [45.01, -92.98],
    ] as [number, number][],
    times: null,
    waypoints: [
      { name: 'Camp', lat: 45.01, lon: -93 },
      { name: 'Portage', lat: 45.01, lon: -92.98 },
    ],
  };
  const route = (over: Partial<Layer> = {}) =>
    layer('route', { w: 1000, h: 600, x: 500, y: 300, route: r, ...over });

  it('draw as far as they’ve got, with the distance so far and the waypoints reached', () => {
    const { ctx, calls } = fakeCtx();
    const l = route();
    drawLayer(ctx, l, { ...stateAt(l, null, FRAME), drawn: 0.5 }, 1, new Map());
    const texts = calls
      .filter((c) => c.name === 'fillText')
      .map((c) => c.args[0]);
    // Half of the route’s 2.68 km is about 1.3 km, just past the camp.
    expect(texts).toEqual(['Camp', '1.3 km']);
    // The faint route ahead, then the route so far in its colour.
    const strokes = calls.filter((c) => c.name === 'stroke');
    expect(strokes[0].alpha).toBeCloseTo(0.4);
    expect(strokes[0].stroke).toBe('#ffffff');
    expect(strokes[1].stroke).toBe('#ff8a00');
    expect(strokes[1].alpha).toBe(1);
  });

  it('fit inside their box, north up', () => {
    const { ctx, calls } = fakeCtx();
    const l = route({ units: '', ghost: false });
    drawLayer(ctx, l, stateAt(l, null, FRAME), 1, new Map());
    const pts = calls
      .filter((c) => c.name === 'moveTo' || c.name === 'lineTo')
      .map((c) => c.args as number[]);
    for (const [x, y] of pts) {
      expect(Math.abs(x)).toBeLessThanOrEqual(500);
      expect(Math.abs(y)).toBeLessThanOrEqual(300);
    }
    // Going north is going up the frame.
    expect(pts[1][1]).toBeLessThan(pts[0][1]);
    expect(calls.filter((c) => c.name === 'fillText')).toHaveLength(2);
  });

  it('draw a single point as a dot, a background when they have one, and nothing without a route', () => {
    const one = fakeCtx();
    const l = route({
      route: { ...r, points: [[45, -93]], waypoints: [] },
      fill: '#1d2027',
      units: 'mi',
    });
    drawLayer(one.ctx, l, stateAt(l, null, FRAME), 1, new Map());
    expect(one.names()).not.toContain('lineTo');
    expect(one.names()).toContain('arc');
    expect(one.calls.find((c) => c.name === 'fillText')?.args[0]).toBe(
      '0.0 mi',
    );
    expect(one.calls.find((c) => c.name === 'fill')?.fill).toBe('#1d2027');

    const none = fakeCtx();
    const empty = route({ route: null });
    drawLayer(none.ctx, empty, stateAt(empty, null, FRAME), 1, new Map());
    expect(none.names()).not.toContain('arc');
  });

  it('hide waypoint names when asked', () => {
    const { ctx, calls } = fakeCtx();
    const l = route({ labels: false, units: '' });
    drawLayer(ctx, l, stateAt(l, null, FRAME), 1, new Map());
    expect(calls.filter((c) => c.name === 'fillText')).toHaveLength(0);
  });
});

describe('route maps', () => {
  const r = {
    name: 'Loop',
    points: [
      [45, -93],
      [45.01, -92.98],
    ] as [number, number][],
    times: null,
    waypoints: [],
  };
  const map = {} as CanvasImageSource;
  const route = (over: Partial<Layer> = {}) =>
    layer('route', {
      w: 1000,
      h: 600,
      route: r,
      units: '',
      map: 'streets',
      mapOf: 'streets',
      asset: 'm',
      mapBounds: [-93.1, 49.9, -92.9, 50.1],
      ...over,
    });

  it('draw the map under the route, clipped to the box, with its credit', () => {
    const { ctx, calls, names } = fakeCtx();
    const l = route();
    drawLayer(ctx, l, stateAt(l, null, FRAME), 1, new Map([['m', map]]));
    const draw = calls.find((c) => c.name === 'drawImage')!;
    expect(draw.args[0]).toBe(map);
    expect(names().indexOf('clip')).toBeLessThan(names().indexOf('drawImage'));
    expect(names().indexOf('drawImage')).toBeLessThan(
      names().indexOf('lineTo'),
    );
    expect(calls.find((c) => c.name === 'fillText')?.args[0]).toBe(
      '© OpenStreetMap contributors',
    );
    // Over a map, the route ahead is the route's colour, faded.
    const ahead = calls.find((c) => c.name === 'stroke')!;
    expect(ahead.stroke).toBe('#ff8a00');
    expect(ahead.alpha).toBeCloseTo(0.45);
  });

  it('show no map when it’s off, not loaded, or made for another map', () => {
    for (const over of [
      { map: 'none' as const },
      { mapOf: 'none' as const },
      { asset: 'other' },
    ]) {
      const { ctx, names } = fakeCtx();
      const l = route(over);
      drawLayer(ctx, l, stateAt(l, null, FRAME), 1, new Map([['m', map]]));
      expect(names()).not.toContain('drawImage');
    }
  });
});
