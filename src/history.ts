// Undo and redo: snapshots of the project, taken once a change has settled.

export class History<T> {
  private past: string[] = [];
  private future: string[] = [];
  private current: string;

  constructor(
    start: T,
    private limit = 200,
  ) {
    this.current = JSON.stringify(start);
  }

  /** Records the state if it differs from the last one recorded. Returns whether it did. */
  commit(state: T): boolean {
    const s = JSON.stringify(state);
    if (s === this.current) return false;
    this.past.push(this.current);
    if (this.past.length > this.limit) this.past.shift();
    this.current = s;
    this.future = [];
    return true;
  }

  undo(): T | undefined {
    const prev = this.past.pop();
    if (prev === undefined) return undefined;
    this.future.push(this.current);
    this.current = prev;
    return JSON.parse(prev);
  }

  redo(): T | undefined {
    const next = this.future.pop();
    if (next === undefined) return undefined;
    this.past.push(this.current);
    this.current = next;
    return JSON.parse(next);
  }

  get canUndo() {
    return this.past.length > 0;
  }

  get canRedo() {
    return this.future.length > 0;
  }
}
