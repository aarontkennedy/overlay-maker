import { describe, expect, it } from 'vitest';
import { reach } from './anim';
import { nearKey } from './color';
import { ASPECTS, KEYS, newProject, setAspect, type AspectId } from './model';
import { refit } from './fit';
import { CATEGORIES, TEMPLATES, isUntouched, type Measure } from './templates';

/** Text measured as in the stand-in canvas: half its size per character, wrapped by width. */
const measure: Measure = (l) => {
  const per = l.size * 0.5;
  const longest = Math.max(...l.text.split('\n').map((s) => s.length * per));
  const lines = Math.max(1, Math.ceil(longest / Math.max(l.w, per)));
  return { w: Math.min(longest, l.w), h: lines * l.size * l.lineHeight };
};

const aspects = Object.keys(ASPECTS) as AspectId[];

describe('the template library', () => {
  it('has templates in every category, with unique ids', () => {
    for (const c of CATEGORIES)
      expect(TEMPLATES.some((t) => t.category === c)).toBe(true);
    expect(new Set(TEMPLATES.map((t) => t.id)).size).toBe(TEMPLATES.length);
  });

  it('has the lower thirds asked for: left and right', () => {
    const ids = TEMPLATES.map((t) => t.id);
    expect(ids).toEqual(expect.arrayContaining(['place-left', 'place-right']));
  });
});

describe.each(aspects)('every template, in %s', (aspect) => {
  const project = newProject();
  setAspect(project, aspect);
  const { w: W, h: H } = ASPECTS[aspect];

  it.each(TEMPLATES.map((t) => [t.id, t] as const))('%s', (_id, t) => {
    const layers = t.build(project, measure);
    expect(layers.length).toBeGreaterThan(0);

    // One group, of its own.
    const group = layers[0].group;
    expect(group).not.toBe('');
    expect(layers.every((l) => l.group === group)).toBe(true);
    expect(t.build(project, measure)[0].group).not.toBe(group);

    for (const l of layers) {
      // Inside the frame.
      const [rx, ry] = reach(l);
      expect(l.x - rx).toBeGreaterThanOrEqual(-0.5);
      expect(l.x + rx).toBeLessThanOrEqual(W + 0.5);
      expect(l.y - ry).toBeGreaterThanOrEqual(-0.5);
      expect(l.y + ry).toBeLessThanOrEqual(H + 0.5);
      // On screen for a while, within the video.
      expect(l.start).toBeGreaterThanOrEqual(0);
      expect(l.end).toBeLessThanOrEqual(project.duration);
      expect(l.end - l.start).toBeGreaterThanOrEqual(0.5);
      // Colours that key cleanly on green or blue.
      for (const key of KEYS) {
        expect(nearKey(l.fill, key.value)).toBe(false);
        if (l.strokeWidth > 0) expect(nearKey(l.stroke, key.value)).toBe(false);
      }
    }
  });
});

describe('templates fit their words', () => {
  it('a lower third’s bar is as wide as its longest line, plus its stripe and padding', () => {
    const t = TEMPLATES.find((x) => x.id === 'place-left')!;
    const [bar, stripe, title, sub] = t.build(newProject(), measure);
    expect(bar.w).toBe(Math.max(title.w, sub.w) + stripe.w + 72);
    // Its text starts just inside the stripe.
    expect(title.x - title.w / 2).toBe(bar.x - bar.w / 2 + stripe.w + 36);
  });

  it('a right-hand lower third mirrors it against the right margin', () => {
    const p = newProject();
    const left = TEMPLATES.find((x) => x.id === 'place-left')!.build(
      p,
      measure,
    );
    const right = TEMPLATES.find((x) => x.id === 'place-right')!.build(
      p,
      measure,
    );
    expect(right[0].x + right[0].w / 2).toBeCloseTo(
      1920 - (left[0].x - left[0].w / 2),
    );
    expect(right[2].align).toBe('right');
  });

  it('things come in one after another, and go together', () => {
    const t = TEMPLATES.find((x) => x.id === 'trip-title')!;
    const [title, rule, sub] = t.build(newProject(), measure);
    expect(title.start).toBeLessThan(rule.start);
    expect(rule.start).toBeLessThan(sub.start);
    expect(new Set([title.end, rule.end, sub.end]).size).toBe(1);
  });

  it('short videos still show every part', () => {
    const p = { ...newProject(), duration: 1 };
    for (const t of TEMPLATES)
      for (const l of t.build(p, measure)) {
        expect(l.start).toBeLessThanOrEqual(0.5);
        expect(l.end).toBeGreaterThan(l.start);
      }
  });
});

describe('the starting title', () => {
  it('counts as untouched until it changes or something is added', () => {
    const p = newProject();
    expect(isUntouched(p)).toBe(true);
    p.layers[0].text = 'Mine';
    expect(isUntouched(p)).toBe(false);
    const q = newProject();
    q.layers.push({ ...q.layers[0], id: 'b' });
    expect(isUntouched(q)).toBe(false);
    expect(isUntouched({ ...q, layers: [] })).toBe(false);
  });
});

describe('boxes in templates', () => {
  const boxed = [
    'episode-band',
    'place-left',
    'place-right',
    'trip-stats',
    'conditions',
    'portage',
    'gear',
    'tip',
    'thanks',
  ];

  it.each(boxed)(
    '%s: its box fits round its text, and stays put until the words change',
    (id) => {
      const layers = TEMPLATES.find((t) => t.id === id)!.build(
        newProject(),
        measure,
      );
      const ids = new Set(layers.map((l) => l.id));
      const wraps = layers.filter((l) => l.wrap);
      expect(wraps.length).toBeGreaterThan(0);
      for (const b of wraps)
        for (const t of b.wrap!.texts) expect(ids.has(t)).toBe(true);
      for (const l of layers)
        if (l.stick) expect(ids.has(l.stick.to)).toBe(true);
      const before = structuredClone(layers);
      expect(refit(layers, measure)).toBe(false);
      expect(layers).toEqual(before);

      // Longer words: the box grows, and its text stays inside it.
      const box = wraps[0];
      const text = layers.find((l) => l.id === box.wrap!.texts[0])!;
      text.text += ' and a good deal more';
      expect(refit(layers, measure)).toBe(true);
      for (const t of layers.filter((l) => box.wrap!.texts.includes(l.id))) {
        expect(t.x - t.w / 2).toBeGreaterThanOrEqual(box.x - box.w / 2 - 1e-6);
        expect(t.x + t.w / 2).toBeLessThanOrEqual(box.x + box.w / 2 + 1e-6);
        expect(t.y - t.h / 2).toBeGreaterThanOrEqual(box.y - box.h / 2 - 1e-6);
        expect(t.y + t.h / 2).toBeLessThanOrEqual(box.y + box.h / 2 + 1e-6);
      }
    },
  );

  it('only boxes with words in them follow them', () => {
    for (const t of TEMPLATES.filter((t) => !boxed.includes(t.id)))
      expect(t.build(newProject(), measure).some((l) => l.wrap)).toBe(false);
  });
});
