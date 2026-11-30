import { describe, expect, it } from 'vitest';
import { History } from './history';

describe('undo and redo', () => {
  it('step back and forward through recorded states', () => {
    const h = new History({ n: 0 });
    expect(h.canUndo).toBe(false);
    expect(h.commit({ n: 1 })).toBe(true);
    h.commit({ n: 2 });
    expect(h.undo()).toEqual({ n: 1 });
    expect(h.undo()).toEqual({ n: 0 });
    expect(h.undo()).toBeUndefined();
    expect(h.redo()).toEqual({ n: 1 });
    expect(h.canRedo).toBe(true);
    expect(h.redo()).toEqual({ n: 2 });
    expect(h.redo()).toBeUndefined();
  });

  it('ignore a state the same as the last', () => {
    const h = new History({ n: 0 });
    expect(h.commit({ n: 0 })).toBe(false);
    expect(h.canUndo).toBe(false);
  });

  it('forget what was undone once something new happens', () => {
    const h = new History({ n: 0 });
    h.commit({ n: 1 });
    h.undo();
    h.commit({ n: 5 });
    expect(h.canRedo).toBe(false);
    expect(h.undo()).toEqual({ n: 0 });
  });

  it('keep a limited number of steps', () => {
    const h = new History({ n: 0 }, 2);
    for (let n = 1; n <= 5; n++) h.commit({ n });
    expect(h.undo()).toEqual({ n: 4 });
    expect(h.undo()).toEqual({ n: 3 });
    expect(h.undo()).toBeUndefined();
  });
});
