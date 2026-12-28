/**
 * Zeitgeber und Uhr eines Skripts. Normal laufen sie in Echtzeit; während eines Video-Exports werden sie angehalten und
 * mit `advance` weitergestellt, damit Skript-Bewegungen im Video das richtige Tempo haben.
 */
interface Entry {
  fn: () => void;
  due: number;
  every?: number;
  handle?: unknown;
}
export interface NativeTimers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
  now(): number;
}

export class StepTimers {
  private readonly entries = new Map<number, Entry>();
  private nextId = 0;
  private frozen: number | null = null;
  private offset = 0;

  constructor(private readonly native: NativeTimers) {}

  now = (): number => this.frozen ?? this.native.now() + this.offset;
  setTimeout = (fn: () => void, ms: number): unknown => this.add(fn, ms);
  setInterval = (fn: () => void, ms: number): unknown => this.add(fn, ms, Math.max(1, ms));
  clear = (id: unknown): void => {
    const e = this.entries.get(id as number);
    if (!e) return;
    this.entries.delete(id as number);
    this.disarm(e);
  };

  private add(fn: () => void, ms: number, every?: number): number {
    const id = ++this.nextId;
    const entry: Entry = { fn, due: this.now() + ms, ...(every !== undefined ? { every } : {}) };
    this.entries.set(id, entry);
    this.arm(id, entry);
    return id;
  }
  private disarm(e: Entry): void {
    if (e.handle !== undefined) this.native.clear(e.handle);
    e.handle = undefined;
  }
  private arm(id: number, e: Entry): void {
    if (this.frozen !== null) return;
    e.handle = this.native.set(() => {
      e.handle = undefined;
      this.fire(id, e);
    }, Math.max(0, e.due - this.now()));
  }
  private fire(id: number, e: Entry): void {
    if (this.entries.get(id) !== e) return;
    if (e.every === undefined) this.entries.delete(id);
    else {
      // Verpasste Takte (gedrosselter Tab) nicht nachholen.
      e.due = Math.max(e.due + e.every, this.frozen ?? this.now());
      this.arm(id, e);
    }
    e.fn();
  }

  hold(): void {
    if (this.frozen !== null) return;
    this.frozen = this.now();
    for (const e of this.entries.values()) this.disarm(e);
  }
  advance(ms: number): void {
    if (this.frozen === null) return;
    const end = this.frozen + ms;
    for (let guard = 0; guard < 1000; guard++) {
      let next: [number, Entry] | null = null;
      for (const pair of this.entries) if (pair[1].due <= end && (!next || pair[1].due < next[1].due)) next = pair;
      if (!next) break;
      this.frozen = Math.max(this.frozen, next[1].due);
      this.fire(...next);
    }
    this.frozen = end;
  }
  release(): void {
    if (this.frozen === null) return;
    this.offset = this.frozen - this.native.now();
    this.frozen = null;
    for (const [id, e] of this.entries) this.arm(id, e);
  }
}
