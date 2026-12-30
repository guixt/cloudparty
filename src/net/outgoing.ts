import type { ClientMessage } from '../../shared/protocol';
import type { EntitySpec } from '../../shared/types';

/** Ausgangsdrosselung: pro Schlüssel nur der neueste Wert, höchstens alle `interval` ms. */
export class Coalescer<T> {
  private last = new Map<string, number>();
  private pending = new Map<string, T>();
  private timers = new Map<string, ReturnType<typeof setTimeout>>();

  constructor(
    private sendFn: (key: string, value: T) => void,
    private now: () => number = () => Date.now(),
  ) {}

  /** Sendet sofort, falls das Intervall abgelaufen ist, sonst später (letzter Wert gewinnt, der Endzustand geht immer raus). */
  push(key: string, value: T, intervalMs: number): void {
    const t = this.now();
    const wait = intervalMs - (t - (this.last.get(key) ?? -Infinity));
    if (wait <= 0) {
      this.cancel(key);
      this.fire(key, value);
      return;
    }
    this.pending.set(key, value);
    if (this.timers.has(key)) return;
    this.timers.set(
      key,
      setTimeout(() => {
        this.timers.delete(key);
        if (!this.pending.has(key)) return;
        const v = this.pending.get(key) as T;
        this.pending.delete(key);
        this.fire(key, v);
      }, wait),
    );
  }

  /** Sofort senden und Ausstehendes verwerfen. */
  sendNow(key: string, value: T): void {
    this.cancel(key);
    this.fire(key, value);
  }

  cancel(key: string): void {
    const timer = this.timers.get(key);
    if (timer) clearTimeout(timer);
    this.timers.delete(key);
    this.pending.delete(key);
  }

  clear(): void {
    for (const key of [...this.timers.keys()]) this.cancel(key);
    this.pending.clear();
    this.last.clear();
  }

  private fire(key: string, value: T): void {
    this.last.set(key, this.now());
    this.sendFn(key, value);
  }
}

/**
 * Sammelt dauerhafte Objektänderungen eines Augenblicks. Wenige gehen einzeln sofort raus, viele als `entity.batch` in
 * Stücken mit Abstand. Je Objekt zählt der letzte Stand; die Reihenfolge der Objekte bleibt erhalten.
 */
export class BatchQueue {
  /** id → Objekt oder null (entfernt). */
  private pending = new Map<string, EntitySpec | null>();
  private scheduled = false;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private send: (msg: ClientMessage) => void,
    private limits: { items: number; chars: number; intervalMs: number },
    private single = 12,
  ) {}

  upsert(entity: EntitySpec): void {
    this.put(entity.id, entity);
  }
  remove(id: string): void {
    this.put(id, null);
  }
  clear(): void {
    this.pending.clear();
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private put(id: string, value: EntitySpec | null): void {
    this.pending.delete(id);
    this.pending.set(id, value);
    if (this.scheduled || this.timer) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      this.flush();
    });
  }
  private flush(): void {
    if (this.pending.size === 0) return;
    if (this.pending.size <= this.single) {
      for (const [id, entity] of this.pending) this.send(entity ? { type: 'entity.upsert', entity } : { type: 'entity.remove', id });
      this.pending.clear();
      return;
    }
    const msg = { type: 'entity.batch' as const, upsert: [] as EntitySpec[], remove: [] as string[] };
    let chars = 0;
    for (const [id, entity] of this.pending) {
      const size = entity ? JSON.stringify(entity).length + 1 : id.length + 3;
      const count = msg.upsert.length + msg.remove.length;
      if (count >= this.limits.items || (count > 0 && chars + size > this.limits.chars)) break;
      chars += size;
      if (entity) msg.upsert.push(entity);
      else msg.remove.push(id);
      this.pending.delete(id);
    }
    this.send(msg);
    if (this.pending.size > 0)
      this.timer = setTimeout(() => {
        this.timer = null;
        this.flush();
      }, this.limits.intervalMs);
  }
}
