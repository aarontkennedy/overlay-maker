import { describe, expect, it } from 'vitest';
import { ease, reach, spans, stateAt } from './anim';
import { newLayer, newProject, type Effect, type Layer } from './model';

const FRAME = { w: 1920, h: 1080 };

function layer(over: Partial<Layer> = {}): Layer {
  const l = newLayer('rect', newProject());
  return { ...l, x: 400, y: 300, w: 200, h: 100, start: 1, end: 4, ...over };
}

const tr = (effect: Effect, duration = 1) => ({
  effect,
  duration,
  ease: 'linear' as const,
});

describe('easing', () => {
  it.each(['linear', 'ease-out', 'ease-in-out', 'back'] as const)(
    '%s runs from 0 to 1',
    (kind) => {
      expect(ease(kind, 0)).toBeCloseTo(0);
      expect(ease(kind, 1)).toBeCloseTo(1);
      expect(ease(kind, -1)).toBeCloseTo(0);
      expect(ease(kind, 2)).toBeCloseTo(1);
    },
  );

  it('smooth is quick then slow; gentle is slow at both ends; bounce overshoots', () => {
    expect(ease('ease-out', 0.5)).toBeGreaterThan(0.8);
    expect(ease('ease-in-out', 0.25)).toBeLessThan(0.25);
    expect(ease('ease-in-out', 0.75)).toBeGreaterThan(0.75);
    expect(
      Math.max(...[0.6, 0.7, 0.8, 0.9].map((t) => ease('back', t))),
    ).toBeGreaterThan(1);
  });
});

describe('timing', () => {
  it('shows a layer from its start until its end', () => {
    const l = layer({ enter: tr('none'), exit: tr('none') });
    expect(stateAt(l, 0.99, FRAME).visible).toBe(false);
    expect(stateAt(l, 1, FRAME)).toMatchObject({ visible: true, opacity: 1 });
    expect(stateAt(l, 3.99, FRAME).visible).toBe(true);
    expect(stateAt(l, 4, FRAME).visible).toBe(false);
  });

  it('hides hidden layers, even in a still', () => {
    expect(stateAt(layer({ hidden: true }), null, FRAME).visible).toBe(false);
    expect(stateAt(layer({ hidden: true }), 2, FRAME).visible).toBe(false);
  });

  it('shows every layer fully in a still', () => {
    expect(stateAt(layer({ start: 3 }), null, FRAME)).toMatchObject({
      visible: true,
      opacity: 1,
      dx: 0,
      scale: 1,
      reveal: 1,
    });
  });

  it('shortens transitions that would overlap', () => {
    expect(spans(layer({ enter: tr('fade', 1), exit: tr('fade', 1) }))).toEqual(
      [1, 1],
    );
    expect(spans(layer({ enter: tr('fade', 3), exit: tr('fade', 1) }))).toEqual(
      [2.25, 0.75],
    );
    expect(spans(layer({ enter: tr('none', 3), exit: tr('fade', 1) }))).toEqual(
      [0, 1],
    );
    expect(
      spans(layer({ start: 2, end: 2, enter: tr('fade'), exit: tr('fade') })),
    ).toEqual([0, 0]);
  });
});

describe('transitions', () => {
  it('fade in and out', () => {
    const l = layer({ enter: tr('fade'), exit: tr('fade') });
    expect(stateAt(l, 1.5, FRAME).opacity).toBeCloseTo(0.5);
    expect(stateAt(l, 2.5, FRAME).opacity).toBe(1);
    expect(stateAt(l, 3.75, FRAME).opacity).toBeCloseTo(0.25);
  });

  it('slide in from just outside each edge, shadow and all', () => {
    const at0 = (effect: Effect, over: Partial<Layer> = {}) =>
      stateAt(layer({ enter: tr(effect), ...over }), 1, FRAME);
    expect(at0('slide-left').dx).toBeCloseTo(-(400 + 100 + 2));
    expect(at0('slide-right').dx).toBeCloseTo(1920 - 400 + 100 + 2);
    expect(at0('slide-up').dy).toBeCloseTo(-(300 + 50 + 2));
    expect(at0('slide-down').dy).toBeCloseTo(1080 - 300 + 50 + 2);
    expect(
      at0('slide-left', {
        shadow: true,
        shadowX: 10,
        shadowY: -20,
        strokeWidth: 4,
      }).dx,
    ).toBeCloseTo(-(400 + 100 + 2 + 20 + 4));
    const half = stateAt(layer({ enter: tr('slide-left') }), 1.5, FRAME);
    expect(half.dx).toBeCloseTo(-251);
  });

  it('slide out toward the same edge', () => {
    const l = layer({ exit: tr('slide-right') });
    expect(stateAt(l, 3.5, FRAME).dx).toBeCloseTo((1920 - 400 + 100 + 2) / 2);
  });

  it('measure a turned layer by the box it now fills', () => {
    const [rx, ry] = reach({ w: 200, h: 100, rotation: 90 });
    expect(rx).toBeCloseTo(50);
    expect(ry).toBeCloseTo(100);
  });

  it('pop and grow scale up', () => {
    expect(stateAt(layer({ enter: tr('pop') }), 1.5, FRAME).scale).toBeCloseTo(
      0.5,
    );
    const g = stateAt(layer({ enter: tr('grow') }), 1.5, FRAME);
    expect(g.scale).toBeCloseTo(0.8);
    expect(g.opacity).toBeCloseTo(0.5);
  });

  it('wipe reveals from the left', () => {
    expect(
      stateAt(layer({ enter: tr('wipe') }), 1.25, FRAME).reveal,
    ).toBeCloseTo(0.25);
  });

  it('typewriter types text a character at a time, and wipes anything else', () => {
    const t = {
      ...layer({ enter: tr('typewriter', 1) }),
      kind: 'text' as const,
      text: 'Hello',
    };
    expect(stateAt(t, 1, FRAME).chars).toBe(0);
    expect(stateAt(t, 1.5, FRAME).chars).toBe(2);
    expect(stateAt(t, 2, FRAME).chars).toBe(Infinity);
    expect(
      stateAt(layer({ enter: tr('typewriter') }), 1.5, FRAME).reveal,
    ).toBeCloseTo(0.5);
  });

  it('typewriters run steadily, whatever the motion', () => {
    const t = {
      ...layer({
        enter: {
          effect: 'typewriter' as const,
          duration: 1,
          ease: 'back' as const,
        },
      }),
      kind: 'text' as const,
      text: 'abcdefghij',
    };
    expect(stateAt(t, 1.5, FRAME).chars).toBe(5);
  });

  it('combine an entrance and an exit when they meet', () => {
    // Each is cut to half a second, so they meet in the middle.
    const l = layer({
      start: 0,
      end: 1,
      enter: tr('fade', 1),
      exit: tr('fade', 1),
    });
    expect(stateAt(l, 0.25, FRAME).opacity).toBeCloseTo(0.5);
    expect(stateAt(l, 0.5, FRAME).opacity).toBeCloseTo(1);
    expect(stateAt(l, 0.75, FRAME).opacity).toBeCloseTo(0.5);
  });
});

describe('routes', () => {
  const route = (over: Partial<Layer> = {}) =>
    layer({
      kind: 'route',
      start: 0,
      end: 6,
      hold: 1,
      enter: tr('fade', 1),
      exit: tr('fade', 1),
      ...over,
    });

  it('draw once in, and are whole `hold` seconds before going out', () => {
    const l = route();
    // Drawing runs from 1 s (in) to 4 s (6 − 1 out − 1 hold).
    expect(stateAt(l, 0.5, FRAME).drawn).toBe(0);
    expect(stateAt(l, 2.5, FRAME).drawn).toBeCloseTo(0.5);
    expect(stateAt(l, 4.5, FRAME).drawn).toBe(1);
    expect(stateAt(l, null, FRAME).drawn).toBe(1);
  });

  it('show whole when there’s no time left to draw them', () => {
    expect(stateAt(route({ hold: 10 }), 2, FRAME).drawn).toBe(1);
  });

  it('leave other layers alone', () => {
    expect(stateAt(layer(), 2, FRAME).drawn).toBe(1);
  });
});
