/**
 * Undo/Redo. Zeichnet lokale, dauerhafte Änderungen aus dem Bus auf und speichert
 * Umkehr-Operationen. Rückgängig/Wiederholen läuft als normale 'local'-Änderung
 * (damit das Netz sie repliziert), wird aber selbst nicht aufgezeichnet (Guard).
 */
import { createStore, type StoreApi } from 'zustand/vanilla';
import type { EntitySpec, EnvironmentSpec, IslandSpec } from '../../shared/types';
import type { EventBus, WorldPart } from '../core/events';
import type { WorldStore } from '../core/store';

export type HistoryOp =
  | { kind: 'add'; entity: EntitySpec }
  | { kind: 'remove'; entity: EntitySpec }
  | { kind: 'change'; id: string; before: EntitySpec; after: EntitySpec }
  /** Umgebung, Insel oder eine Extension (Bauprogramme). */
  | { kind: 'part'; part: WorldPart; before: unknown; after: unknown }
  /** Mehrere Operationen als ein Undo-Schritt (z. B. ein KI-Auftrag). */
  | { kind: 'group'; ops: HistoryOp[] };

export interface HistoryState {
  canUndo: boolean;
  canRedo: boolean;
}

export const HISTORY_LIMIT = 200;
export const COALESCE_MS = 900;

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** Namen der Felder (außer id), die sich zwischen a und b unterscheiden. */
export function changedKeys(a: EntitySpec, b: EntitySpec): string[] {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  keys.delete('id');
  return [...keys].filter((key) => !same((a as unknown as Record<string, unknown>)[key], (b as unknown as Record<string, unknown>)[key])).sort();
}

/** Wie `changedKeys`, aber ohne den Urheber-Stempel: Er allein ist keine Änderung und bekommt keinen Undo-Schritt. */
const contentKeys = (a: EntitySpec, b: EntitySpec): string[] => changedKeys(a, b).filter((key) => key !== 'meta');

/** Patch, der `from` in `to` überführt (fehlende Felder werden als undefined = löschen gesetzt). */
export function patchBetween(from: EntitySpec, to: EntitySpec): Partial<EntitySpec> {
  const patch: Record<string, unknown> = {};
  for (const key of changedKeys(from, to)) patch[key] = (to as unknown as Record<string, unknown>)[key];
  return patch as Partial<EntitySpec>;
}

export class History {
  readonly state: StoreApi<HistoryState> = createStore<HistoryState>(() => ({ canUndo: false, canRedo: false }));
  private undoStack: HistoryOp[] = [];
  private redoStack: HistoryOp[] = [];
  private applying = false;
  private pinned = new Map<string, EntitySpec>();
  private lastChangeAt = 0;
  private groupDepth = 0;
  private groupOps: HistoryOp[] = [];
  /** Letzte Operation der offenen Gruppe je Objekt (für den Urheber-Stempel). */
  private groupLast = new Map<string, HistoryOp>();
  private offs: (() => void)[] = [];

  constructor(
    private store: WorldStore,
    private bus: EventBus,
    private now: () => number = () => Date.now(),
  ) {}

  attach(): void {
    this.offs.push(
      this.bus.on('entity.added', ({ entity, source, transient }) => {
        if (source !== 'local' || transient) return;
        this.push({ kind: 'add', entity });
      }),
      this.bus.on('entity.removed', ({ entity, source, transient }) => {
        this.pinned.delete(entity.id);
        if (source !== 'local' || transient) return;
        this.push({ kind: 'remove', entity });
      }),
      this.bus.on('entity.changed', ({ entity, prev, source, transient }) => {
        if (source !== 'local' || transient) return;
        const before = this.pinned.get(entity.id) ?? prev;
        this.pinned.delete(entity.id);
        if (contentKeys(before, entity).length === 0) {
          this.restamp(prev, entity);
          return;
        }
        this.push({ kind: 'change', id: entity.id, before, after: entity });
      }),
      this.bus.on('world.part.changed', ({ part, before, after }) => this.push({ kind: 'part', part, before, after })),
      this.bus.on('world.loaded', () => this.clear()),
      this.bus.on('history.group.begin', () => this.beginGroup()),
      this.bus.on('history.group.end', () => this.endGroup()),
    );
  }

  dispose(): void {
    for (const off of this.offs) off();
    this.offs = [];
  }

  /** Merkt den Stand vor einer Geste (Ziehen am Gizmo); der nächste dauerhafte Eintrag nutzt ihn als „vorher". */
  pin(id: string): void {
    if (this.pinned.has(id)) return;
    const entity = this.store.getState().entities[id];
    if (entity) this.pinned.set(id, entity);
  }
  unpin(id: string): void {
    this.pinned.delete(id);
  }

  /** Fasst alle Änderungen bis `endGroup` zu einem Undo-Schritt zusammen (verschachtelbar). */
  beginGroup(): void {
    this.groupDepth += 1;
  }
  endGroup(): void {
    if (this.groupDepth === 0) return;
    this.groupDepth -= 1;
    if (this.groupDepth > 0 || this.groupOps.length === 0) return;
    const ops = this.groupOps;
    this.groupOps = [];
    this.groupLast.clear();
    this.push(ops.length === 1 ? ops[0] : { kind: 'group', ops }, true);
  }

  get isApplying(): boolean {
    return this.applying;
  }
  get undoCount(): number {
    return this.undoStack.length;
  }
  get redoCount(): number {
    return this.redoStack.length;
  }

  clear(): void {
    this.groupDepth = 0;
    this.groupOps = [];
    this.groupLast.clear();
    this.undoStack = [];
    this.redoStack = [];
    this.pinned.clear();
    this.lastChangeAt = 0;
    this.publish();
  }

  undo(): boolean {
    return this.step(this.undoStack, this.redoStack, true);
  }
  redo(): boolean {
    return this.step(this.redoStack, this.undoStack, false);
  }

  /** Nur der Urheber hat sich geändert (Stempel der KI-Werkzeuge): in den letzten Eintrag übernehmen, damit Redo ihn kennt. */
  private restamp(prev: EntitySpec, entity: EntitySpec): void {
    if (this.applying) return;
    const op = this.groupDepth > 0 ? this.groupLast.get(entity.id) : this.undoStack[this.undoStack.length - 1];
    if (op?.kind === 'change' && op.after === prev) op.after = entity;
    else if (op?.kind === 'add' && op.entity === prev) op.entity = entity;
  }

  private push(op: HistoryOp, fromGroup = false): void {
    if (this.applying) return;
    if (this.groupDepth > 0 && !fromGroup) {
      this.groupOps.push(op);
      if (op.kind === 'change') this.groupLast.set(op.id, op);
      else if (op.kind === 'add' || op.kind === 'remove') this.groupLast.set(op.entity.id, op);
      return;
    }
    const t = this.now();
    const top = this.undoStack[this.undoStack.length - 1];
    if (
      op.kind === 'change' &&
      top?.kind === 'change' &&
      top.id === op.id &&
      t - this.lastChangeAt < COALESCE_MS &&
      same(contentKeys(top.before, top.after), contentKeys(op.before, op.after))
    ) {
      top.after = op.after;
      if (contentKeys(top.before, top.after).length === 0) this.undoStack.pop();
    } else {
      this.undoStack.push(op);
      if (this.undoStack.length > HISTORY_LIMIT) this.undoStack.shift();
    }
    this.lastChangeAt = op.kind === 'change' ? t : 0;
    this.redoStack = [];
    this.publish();
  }

  private step(from: HistoryOp[], to: HistoryOp[], undo: boolean): boolean {
    const op = from.pop();
    if (!op) return false;
    this.applying = true;
    try {
      this.apply(op, undo);
    } finally {
      this.applying = false;
    }
    to.push(op);
    this.lastChangeAt = 0;
    this.publish();
    return true;
  }

  private apply(op: HistoryOp, undo: boolean): void {
    const state = this.store.getState();
    const opts = { source: 'local' as const, stamp: false };
    if (op.kind === 'group') {
      this.applyGroup(undo ? [...op.ops].reverse() : op.ops, undo);
      return;
    }
    if (op.kind === 'part') {
      const value = undo ? op.before : op.after;
      if (op.part === 'environment') state.setEnvironment(value as EnvironmentSpec);
      else if (op.part === 'island') state.setIsland(value as IslandSpec | undefined);
      else {
        const key = op.part.slice('extension:'.length);
        state.setExtension(key, value);
        this.bus.emit('extension.restored', { key });
      }
      return;
    }
    if (op.kind === 'add') {
      if (undo) state.removeEntity(op.entity.id, opts);
      else state.addEntity(op.entity, opts);
    } else if (op.kind === 'remove') {
      if (undo) state.addEntity(op.entity, opts);
      else state.removeEntity(op.entity.id, opts);
    } else {
      const current = state.entities[op.id];
      if (!current) return;
      const target = undo ? op.before : op.after;
      state.updateEntity(op.id, patchBetween(current, target), opts);
    }
  }

  /** Große Schritte (Bauprogramme): aufeinanderfolgendes Anlegen bzw. Entfernen in einem Zug statt je Objekt eine Kopie der Welt. */
  private applyGroup(ops: HistoryOp[], undo: boolean): void {
    for (let i = 0; i < ops.length; ) {
      const kind = ops[i].kind;
      let j = i + 1;
      while (j < ops.length && ops[j].kind === kind) j++;
      const run = ops.slice(i, j) as { entity: EntitySpec }[];
      if ((kind === 'add' || kind === 'remove') && run.length > 20) {
        if ((kind === 'add') === undo) this.store.getState().applyEntities({ remove: run.map((o) => o.entity.id) });
        else this.store.getState().applyEntities({ add: run.map((o) => o.entity) });
      } else for (const op of ops.slice(i, j)) this.apply(op, undo);
      i = j;
    }
  }

  private publish(): void {
    this.state.setState({ canUndo: this.undoStack.length > 0, canRedo: this.redoStack.length > 0 });
  }
}
