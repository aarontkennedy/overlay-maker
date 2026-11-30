import { describe, expect, it } from 'vitest';
import { hsl, nearKey, rgb } from './color';

describe('colours', () => {
  it('read #rrggbb and #rgb', () => {
    expect(rgb('#00ff80')).toEqual([0, 255, 128]);
    expect(rgb('#0f8')).toEqual([0, 255, 136]);
    expect(rgb('nonsense')).toEqual([0, 0, 0]);
  });

  it('give hue, saturation and lightness', () => {
    expect(hsl('#ff0000')).toEqual([0, 1, 0.5]);
    expect(hsl('#00ff00')[0]).toBe(120);
    expect(hsl('#0000ff')[0]).toBe(240);
    expect(hsl('#808080')).toEqual([0, 0, 128 / 255]);
  });

  it('flag colours keying would eat into', () => {
    expect(nearKey('#33cc33', '#00ff00')).toBe(true);
    expect(nearKey('#88ff00', '#00ff00')).toBe(true);
    expect(nearKey('#3366ff', '#0000ff')).toBe(true);
  });

  it('leave other colours, greys, black, white and none alone', () => {
    expect(nearKey('#ff0000', '#00ff00')).toBe(false);
    expect(nearKey('#ffcc00', '#00ff00')).toBe(false);
    expect(nearKey('#ffffff', '#00ff00')).toBe(false);
    expect(nearKey('#111111', '#00ff00')).toBe(false);
    expect(nearKey('#99aa99', '#00ff00')).toBe(false);
    expect(nearKey('#001100', '#00ff00')).toBe(false);
    expect(nearKey('', '#00ff00')).toBe(false);
  });
});
