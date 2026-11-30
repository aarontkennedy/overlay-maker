// A stand-in 2D context that records what's drawn. Text measures 0.5 of its font size per
// character, so wrapping is predictable.
import type { Ctx } from '../render';

export interface Call {
  name: string;
  args: unknown[];
  alpha: number;
  fill: unknown;
  stroke: unknown;
  shadow: string;
}

export function fakeCtx() {
  const calls: Call[] = [];
  const state = {
    globalAlpha: 1,
    fillStyle: '' as unknown,
    strokeStyle: '' as unknown,
    shadowColor: 'transparent',
    font: '10px sans-serif',
  };
  const stack: (typeof state)[] = [];
  const size = () => Number(/(\d+(?:\.\d+)?)px/.exec(state.font)?.[1] ?? 10);
  const record =
    (name: string) =>
    (...args: unknown[]) => {
      calls.push({
        name,
        args,
        alpha: state.globalAlpha,
        fill: state.fillStyle,
        stroke: state.strokeStyle,
        shadow: state.shadowColor,
      });
    };
  const ctx = new Proxy(state as unknown as Record<string, unknown>, {
    get(target, key: string) {
      if (key in target) return target[key];
      if (key === 'save') return () => stack.push({ ...state });
      if (key === 'restore') return () => Object.assign(state, stack.pop());
      if (key === 'measureText')
        return (s: string) => ({ width: Array.from(s).length * size() * 0.5 });
      return record(key);
    },
    set(target, key: string, value) {
      target[key] = value;
      return true;
    },
  });
  return {
    ctx: ctx as unknown as Ctx,
    calls,
    names: () => calls.map((c) => c.name),
  };
}
