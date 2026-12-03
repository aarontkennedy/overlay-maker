import { describe, expect, it } from 'vitest';
import {
  ASPECTS,
  duplicateLayer,
  fileName,
  frameOf,
  newLayer,
  newProject,
  setAspect,
  setDuration,
  upgrade,
  type Kind,
  type Project,
} from './model';

describe('projects', () => {
  it('start as a 16:9 green frame with a title near the bottom', () => {
    const p = newProject();
    expect(p).toMatchObject({
      aspect: '16:9',
      key: '#00ff00',
      scale: 1,
      duration: 5,
      fps: 30,
    });
    expect(p.layers).toHaveLength(1);
    expect(p.layers[0]).toMatchObject({
      kind: 'text',
      text: 'Your title',
      x: 960,
    });
    expect(p.layers[0].y).toBeGreaterThan(540);
  });

  it('frames have even sizes, as the video encoder needs, at 1080p and 4K', () => {
    for (const a of Object.values(ASPECTS)) {
      expect(Math.min(a.w, a.h)).toBe(1080);
      expect(a.w % 2).toBe(0);
      expect(a.h % 2).toBe(0);
    }
  });

  it('keep layers the same distance from the middle when the frame changes shape', () => {
    const p = newProject();
    const l = p.layers[0];
    const [dx, dy] = [l.x - 960, l.y - 540];
    setAspect(p, '9:16');
    expect(frameOf(p)).toMatchObject({ w: 1080, h: 1920 });
    expect([l.x - 540, l.y - 960]).toEqual([dx, dy]);
  });

  it('change length: layers that ran to the end still do, and none runs past it', () => {
    const p = newProject();
    const a = p.layers[0];
    const b = newLayer('rect', p);
    b.start = 1;
    b.end = 3;
    const c = newLayer('rect', p);
    c.start = 3.5;
    c.end = 4;
    p.layers.push(b, c);
    setDuration(p, 8);
    expect([a.end, b.end, p.duration]).toEqual([8, 3, 8]);
    setDuration(p, 2);
    expect([a.end, b.start, b.end]).toEqual([2, 1, 2]);
    expect(c.start).toBeCloseTo(1.9);
    expect(c.end).toBe(2);
    setDuration(p, 0);
    expect(p.duration).toBe(0.5);
    setDuration(p, 9999);
    expect(p.duration).toBe(600);
  });

  it('change length: a clip that ran to the end grows only until its file runs out', () => {
    const p = newProject(); // 5 s, with a title running to the end
    const title = p.layers[0];
    const clip = (start: number, clipIn: number, seconds: number) => {
      const l = newLayer('video', p);
      l.start = start;
      l.end = 5;
      l.clipIn = clipIn;
      l.media = {
        name: 'a.mp4',
        size: 1,
        duration: seconds,
        width: 640,
        height: 360,
      };
      p.layers.push(l);
      return l;
    };
    const long = clip(0, 0, 20); // a 20 s file
    const short = clip(0, 0, 6); // a 6 s file
    const late = clip(2, 1, 5); // starts at 2 s, 1 s into a 5 s file: runs out at 6 s
    const done = clip(0, 0, 5); // its file already ends with the video
    setDuration(p, 8);
    expect([title.end, long.end, short.end, late.end, done.end]).toEqual([
      8, 8, 6, 6, 5,
    ]);
    // Shortening still trims every layer to the end.
    setDuration(p, 4);
    expect([title.end, long.end, short.end, late.end, done.end]).toEqual([
      4, 4, 4, 4, 4,
    ]);
  });
});

describe('layers', () => {
  const p = newProject();

  it.each(['text', 'rect', 'ellipse', 'line', 'arrow', 'image'] as Kind[])(
    'a new %s sits in the middle, showing all the way through',
    (kind) => {
      const l = newLayer(kind, p);
      expect(l).toMatchObject({
        kind,
        x: 960,
        y: 540,
        start: 0,
        end: 5,
        hidden: false,
        rotation: 0,
      });
      expect(l.enter.effect).toBe('fade');
      expect(l.exit.effect).toBe('fade');
    },
  );

  it('lines draw in their outline colour, thick enough to see', () => {
    expect(newLayer('line', p).strokeWidth).toBeGreaterThan(0);
    expect(newLayer('arrow', p).strokeWidth).toBeGreaterThan(0);
  });

  it('copies get a new id and sit a little down and right, sharing nothing', () => {
    const l = newLayer('text', p);
    const c = duplicateLayer(l);
    expect(c.id).not.toBe(l.id);
    expect([c.x, c.y]).toEqual([l.x + 30, l.y + 30]);
    expect(c.name).toBe('Text copy');
    c.enter.effect = 'pop';
    expect(l.enter.effect).toBe('fade');
  });

  it('copies of a template’s box stand alone, not fitting round the original’s words', () => {
    const box = {
      ...newLayer('rect', p),
      group: 'g',
      wrap: {
        texts: ['t'],
        gaps: [],
        pad: [0, 0, 0, 0] as [number, number, number, number],
        anchor: ['left', 'top'] as ['left', 'top'],
        maxW: 100,
        fixedW: false,
        sig: '',
      },
      stick: {
        to: 'x',
        at: [0, 0] as [number, number],
        dx: 0,
        dy: 0,
        matchH: false,
      },
    };
    const c = duplicateLayer(box);
    expect([c.group, c.wrap, c.stick]).toEqual(['', null, null]);
  });
});

describe('older saves', () => {
  it('gain what they lack', () => {
    const old = {
      id: 'x',
      name: 'Old',
      layers: [{ id: 'a', kind: 'rect', x: 5 }],
    } as unknown as Project;
    const p = upgrade(old);
    expect(p).toMatchObject({ id: 'x', name: 'Old', aspect: '16:9', fps: 30 });
    expect(p.layers[0]).toMatchObject({
      id: 'a',
      x: 5,
      kind: 'rect',
      start: 0,
    });
    expect(p.layers[0].enter.effect).toBe('fade');
  });
});

describe('file names', () => {
  it('keep letters, numbers, dashes and underscores', () => {
    expect(fileName('Episode 12: Canoe!')).toBe('Episode-12-Canoe');
    expect(fileName('  ')).toBe('overlay');
  });
});

describe('video layers', () => {
  it('fill the frame, cut in and out, and wait for a clip', () => {
    const p = newProject();
    setAspect(p, '9:16');
    const v = newLayer('video', p);
    expect(v).toMatchObject({
      x: 540,
      y: 960,
      w: 1080,
      h: 1920,
      media: null,
      clipIn: 0,
      zoom: 1,
      panX: 0,
      panY: 0,
    });
    expect(v.enter.effect).toBe('none');
    expect(v.exit.effect).toBe('none');
  });

  it('older saves gain the video settings', () => {
    const p = upgrade({
      ...newProject(),
      layers: [{ id: 'a', kind: 'rect' }],
    } as unknown as Project);
    expect(p.layers[0]).toMatchObject({ media: null, clipIn: 0, zoom: 1 });
  });
});
