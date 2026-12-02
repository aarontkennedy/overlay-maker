import { describe, expect, it } from 'vitest';
import { refit, signature } from './fit';
import { newLayer, newProject, type Layer } from './model';

// Text 10 units a character, wrapping at its width; a line is its size tall.
const measure = (l: Layer) => {
  const per = Math.max(1, Math.floor(l.w / 10));
  const lines = l.text
    .split('\n')
    .flatMap((p) => p.match(new RegExp(`.{1,${per}}`, 'g')) ?? ['']);
  return {
    w: Math.max(...lines.map((s) => s.length * 10)),
    h: lines.length * l.size,
  };
};

function card(anchor: NonNullable<Layer['wrap']>['anchor'] = ['left', 'top']) {
  const p = newProject();
  const a = { ...newLayer('text', p), id: 'a', text: 'Lake', size: 40 };
  const b = { ...newLayer('text', p), id: 'b', text: 'Park', size: 20 };
  // A box 100 + 40 wide, 40 + 5 + 20 + 20 tall, its top-left at (100, 100).
  const box = {
    ...newLayer('rect', p),
    id: 'box',
    w: 140,
    h: 85,
    x: 170,
    y: 142.5,
    wrap: {
      texts: ['a', 'b'],
      gaps: [5],
      pad: [10, 10, 30, 10] as [number, number, number, number],
      anchor,
      maxW: 200,
      fixedW: false,
      sig: '',
    },
  };
  box.wrap.sig = signature([a, b]);
  const stripe = {
    ...newLayer('rect', p),
    id: 's',
    w: 8,
    h: 85,
    x: 104,
    y: 142.5,
    stick: {
      to: 'box',
      at: [0, 0.5] as [number, number],
      dx: 4,
      dy: 0,
      matchH: true,
    },
  };
  return { a, b, box, stripe, layers: [box, stripe, a, b] as Layer[] };
}

describe('boxes round their text', () => {
  it('leave everything alone until the words change', () => {
    const { layers, box } = card();
    expect(refit(layers, measure)).toBe(false);
    expect(box.w).toBe(140);
  });

  it('grow to fit longer words, keeping their anchored corner, and set the text inside', () => {
    const { layers, box, a, b, stripe } = card();
    a.text = 'Lake of Two Rivers';
    expect(refit(layers, measure)).toBe(true);
    // 180 wide text + 40 padding; 40 + 5 + 20 tall + 20 padding.
    expect(box.w).toBe(184 + 40);
    expect(box.x - box.w / 2).toBe(100);
    expect(box.y - box.h / 2).toBe(100);
    expect(a.w).toBe(184);
    expect(a.x - a.w / 2).toBe(110);
    expect(a.y - a.h / 2).toBe(110);
    expect(b.y - b.h / 2).toBe(110 + 40 + 5);
    // The stripe stays on the box's left edge, as tall as it.
    expect(stripe.x).toBe(104);
    expect(stripe.h).toBe(box.h);
    // Only once.
    expect(refit(layers, measure)).toBe(false);
  });

  it('wrap at their widest, and grow down or up from the anchored edge', () => {
    const top = card(['left', 'top']);
    top.a.text = 'x'.repeat(30);
    refit(top.layers, measure);
    // 200 wide at most: two lines.
    expect(top.a.h).toBe(80);
    expect(top.box.y - top.box.h / 2).toBe(100);

    const bottom = card(['right', 'bottom']);
    const [right, foot] = [bottom.box.x + 70, bottom.box.y + 42.5];
    bottom.b.size = 30;
    refit(bottom.layers, measure);
    expect(bottom.box.x + bottom.box.w / 2).toBe(right);
    expect(bottom.box.y + bottom.box.h / 2).toBe(foot);
  });

  it('can keep their width, or stay centred', () => {
    const fixed = card();
    fixed.box.wrap!.fixedW = true;
    fixed.a.text = 'A much longer lake name';
    refit(fixed.layers, measure);
    expect(fixed.box.w).toBe(140);
    expect(fixed.a.w).toBe(100);

    const mid = card(['center', 'center']);
    const c = { x: mid.box.x, y: mid.box.y };
    mid.a.text = 'Lake Lake Lake';
    refit(mid.layers, measure);
    expect(mid.box.w).toBeGreaterThan(140);
    expect(mid.box.x).toBe(c.x);
    expect(mid.box.y).toBe(c.y);
  });

  it('skip turned boxes and boxes whose text is gone', () => {
    const turned = card();
    turned.box.rotation = 10;
    turned.a.text = 'Lake of Two Rivers';
    expect(refit(turned.layers, measure)).toBe(false);
    expect(turned.box.w).toBe(140);

    const gone = card();
    expect(refit([gone.box, gone.stripe], measure)).toBe(false);
  });
});
