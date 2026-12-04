import { describe, expect, it } from 'vitest';
import { freeformBounds, sanitizeFreeformState } from '../../../shared/freeform';
import type { EntitySpec } from '../../../shared/types';
import { EventBus } from '../../core/events';
import { createWorldStore } from '../../core/store';
import { freeformWorldMesh } from './meshCollide';
import { describeGaps, describeOverlaps, findGaps, findOverlaps, measureGap } from './overlap';
import { executeTool, type RunCounters, type ToolContext } from './tools';

type V3 = [number, number, number];
const box = (id: string, pos: V3, scale: V3 = [1, 1, 1], extra: Partial<EntitySpec> = {}): EntitySpec => ({ id, ref: 'EntitySpec.box', transform: { pos, rot: [0, 0, 0, 1], scale }, ...extra });
const ff = (id: string, state: unknown, pos: V3 = [0, 0, 0], extra: Partial<EntitySpec> = {}): EntitySpec => ({ id, ref: 'EntitySpec.freeform', transform: { pos, rot: [0, 0, 0, 1], scale: [1, 1, 1] }, state: state as EntitySpec['state'], ...extra });
const world = (list: EntitySpec[]) => ({ entities: Object.fromEntries(list.map((e) => [e.id, e])), order: list.map((e) => e.id) });

/** Halbkreis-Wand von (0,0) nach (4,0): die Hülle ist 4 × 2 m groß, innen aber leer. */
const arch = { kind: 'sweep', path: [{ p: [0, 0], bulge: 2 }, { p: [4, 0] }], height: 2, thickness: 0.2, segments: 24 };
/** Gerade Wand 4 m lang, 0,2 m dick, entlang x (z von −0,1 bis 0,1). */
const straight = { kind: 'sweep', path: [{ p: [0, 0] }, { p: [4, 0] }], height: 2, thickness: 0.2 };

describe('Freiform: genaue Überschneidung über das Netz', () => {
  it('Weltnetz: verschweißt, Dicke und Ränder', () => {
    const m = freeformWorldMesh(ff('w', straight))!;
    expect(m).not.toBeNull();
    expect(m.thickness).toBeCloseTo(0.2);
    expect(m.boundary.length).toBe(0); // geschlossener Körper
    expect(m.max[1]).toBeCloseTo(2);
    const sheet = freeformWorldMesh(ff('s', { kind: 'patch', grid: [[[0, 0, 0], [2, 0, 0]], [[0, 0, 2], [2, 0, 2]]], degree: 1 }))!;
    expect(sheet.boundary.length).toBeGreaterThan(0); // offene Fläche hat Ränder
  });

  it('Objekt im leeren Inneren eines Bogens: keine Überschneidung mehr (früher Hüllen-Treffer)', () => {
    const b = freeformBounds(sanitizeFreeformState(arch));
    const cx = (b.min[0] + b.max[0]) / 2;
    const cz = (b.min[2] + b.max[2]) / 2;
    const w = world([ff('a', arch), box('k', [cx, 1, cz], [0.8, 0.8, 0.8])]);
    expect(findOverlaps(w.entities, w.order, ['a']).total).toBe(0);
  });

  it('Wand (20 cm dick): bis zur halben Dicke Verbindung, tiefer gemeldet, mit Ort', () => {
    // Quader von außen in die Wand (Wandfläche bei z = 0,1)
    const into = (d: number) => world([ff('a', straight), box('k', [2, 1, 0.1 + 0.25 - d], [0.5, 0.5, 0.5])]);
    const shallow = into(0.05);
    expect(findOverlaps(shallow.entities, shallow.order, ['a']).total).toBe(0);
    const deep = into(0.15);
    const r = findOverlaps(deep.entities, deep.order, ['a']);
    expect(r.total).toBe(1);
    expect(r.overlaps[0].depth).toBeCloseTo(0.15, 2);
    expect(r.overlaps[0].at).toBeDefined();
    expect(describeOverlaps(deep.entities, r)).toMatch(/tiefste Stelle bei/);
  });

  it('dünne Fläche (Patch ohne Dicke): schon 5 cm Durchdringung gemeldet, 1 cm nicht', () => {
    // senkrechte Fläche 2 × 2 m in der Ebene z = 0 (Mosaikfenster o. Ä.)
    const sheet = { kind: 'patch', grid: [[[0, 0, 0], [2, 0, 0]], [[0, 2, 0], [2, 2, 0]]], degree: 1 };
    const at = (d: number) => world([ff('a', sheet), box('k', [1, 1, 0.25 - d], [0.5, 0.5, 0.5])]);
    const five = at(0.05);
    const r = findOverlaps(five.entities, five.order, ['a']);
    expect(r.total).toBe(1);
    expect(r.overlaps[0].depth).toBeCloseTo(0.05, 2);
    const one = at(0.01);
    expect(findOverlaps(one.entities, one.order, ['a']).total).toBe(0);
  });

  it('Quader steckt ganz in einer massiven Wand: gemeldet', () => {
    const w = world([ff('a', { ...straight, thickness: 0.4 }), box('k', [2, 1, 0], [0.3, 0.3, 0.1])]);
    expect(findOverlaps(w.entities, w.order, ['a']).total).toBe(1);
  });

  it('Freiform gegen Freiform: Kreuzung gemeldet, Abstand nicht, gleiche Gruppe nicht', () => {
    const cross = { kind: 'sweep', path: [{ p: [2, -2] }, { p: [2, 2] }], height: 2, thickness: 0.2 };
    const w = world([ff('a', straight), ff('b', cross)]);
    expect(findOverlaps(w.entities, w.order, ['a']).total).toBe(1);
    const apart = world([ff('a', straight), ff('b', straight, [0, 0, 1])]);
    expect(findOverlaps(apart.entities, apart.order, ['a']).total).toBe(0);
    const grouped = world([ff('a', straight, [0, 0, 0], { group: 'g' }), ff('b', cross, [0, 0, 0], { group: 'g' })]);
    expect(findOverlaps(grouped.entities, grouped.order, ['a']).total).toBe(0);
  });

  it('Wandecke bis zur halben Dicke gilt als Verbindung', () => {
    // Zweite Wand stößt 0,1 m (halbe Dicke) in die erste: normale Ecke
    const corner = { kind: 'sweep', path: [{ p: [4, 0] }, { p: [4, 3] }], height: 2, thickness: 0.2 };
    const w = world([ff('a', straight), ff('b', corner)]);
    expect(findOverlaps(w.entities, w.order, ['a']).total).toBe(0);
  });

  it('Schnitte (Fensteröffnung) werden berücksichtigt', () => {
    const withWindow = { ...straight, cuts: [{ shape: 'box', pos: [2, 1, 0], size: [1, 1, 1] }] };
    const pane = box('glas', [2, 1, 0], [0.8, 0.8, 0.05]);
    const w = world([ff('a', withWindow), pane]);
    expect(findOverlaps(w.entities, w.order, ['a']).total).toBe(0);
    const solid = world([ff('a', straight), pane]);
    expect(findOverlaps(solid.entities, solid.order, ['a']).total).toBe(1);
  });
});

describe('Freiform: Spalten und Löcher', () => {
  const wallAt = (x: number) => box('wand', [x + 0.25, 1, 0], [0.5, 2, 3]); // Wandfläche bei x

  it('Wand endet 5 cm vor einer anderen Wand: Spalt gemeldet', () => {
    const w = world([ff('a', straight), wallAt(4.05)]);
    const r = findGaps(w.entities, w.order, ['a']);
    expect(r.total).toBe(1);
    expect(r.gaps[0].gap).toBeCloseTo(0.05, 2);
    expect(r.gaps[0].nowhere).toBe(true);
    expect(describeGaps(w.entities, r)).toMatch(/5 cm/);
  });

  it('bündig, weit weg oder durchdringend: kein Spalt', () => {
    for (const x of [4.0, 4.5]) {
      const w = world([ff('a', straight), wallAt(x)]);
      expect(findGaps(w.entities, w.order, ['a']).total).toBe(0);
    }
    const deep = world([ff('a', straight), wallAt(3.7)]);
    expect(findGaps(deep.entities, deep.order, ['a']).total).toBe(0);
  });

  it('offene Fläche liegt nur teilweise an: Lücke gemeldet', () => {
    // Rechter Rand läuft von x = 2,0 (z = 0) nach x = 1,9 (z = 2); Wandfläche bei x = 2,0
    const sheet = { kind: 'patch', grid: [[[0, 0, 0], [2, 0, 0]], [[0, 0, 2], [1.9, 0, 2]]], degree: 1 };
    const w = world([ff('a', sheet, [0, 1, 0]), box('wand', [2.25, 1, 1], [0.5, 2, 3])]);
    const g = measureGap(w.entities.a, w.entities.wand);
    expect(g).not.toBeNull();
    expect(g!.nowhere).toBe(false);
    expect(g!.gap).toBeGreaterThan(0.06);
    // Gerader Rand liegt überall an: kein Spalt
    const flush = { kind: 'patch', grid: [[[0, 0, 0], [2, 0, 0]], [[0, 0, 2], [2, 0, 2]]], degree: 1 };
    const w2 = world([ff('a', flush, [0, 1, 0]), box('wand', [2.25, 1, 1], [0.5, 2, 3])]);
    expect(measureGap(w2.entities.a, w2.entities.wand)).toBeNull();
  });
});

describe('Werkzeuge: Spalten in check_overlaps, Bauhinweis und verify no_gap', () => {
  function setup() {
    const bus = new EventBus();
    const store = createWorldStore(bus);
    store.getState().setCanBuild(true);
    const ctx: ToolContext = { store, bus, getAvatar: () => ({ position: [0, 0, 6], yaw: 0 }), confirm: async () => true };
    const counters: RunCounters = { toolCalls: 0, newEntities: 0, removals: 0 };
    return { store, run: (name: string, input: unknown) => executeTool(name, input, ctx, counters) };
  }

  it('check_overlaps nennt den Spalt, verify no_gap prüft gezielt', async () => {
    const t = setup();
    t.store.getState().addEntity(ff('ff1', straight));
    t.store.getState().addEntity(box('wand', [4.05 + 0.25, 1, 0], [0.5, 2, 3]));
    expect((await t.run('check_overlaps', {})).content).not.toMatch(/Spalten/);
    const c = await t.run('check_overlaps', { include_gaps: true });
    expect(c.ok).toBe(true);
    expect(c.content).toMatch(/Spalten/);
    const bad = await t.run('verify', { checks: [{ type: 'no_gap', a: 'ff1', b: 'wand' }] });
    expect(bad.content).toMatch(/✗/);
    expect(bad.content).toMatch(/5 cm/);
    // Wand bündig setzen: Prüfung besteht
    t.store.getState().updateEntity('wand', { transform: { pos: [4.25, 1, 0], rot: [0, 0, 0, 1], scale: [0.5, 2, 3] } });
    const good = await t.run('verify', { checks: [{ type: 'no_gap', a: 'ff1', b: 'wand' }, { type: 'no_gap', a: 'ff1' }] });
    expect(good.content).not.toMatch(/✗/);
  });

  it('verify no_gap meldet Teile, die gar nicht aneinander liegen', async () => {
    const t = setup();
    t.store.getState().addEntity(ff('ff1', straight));
    t.store.getState().addEntity(box('weit', [10, 1, 0]));
    const r = await t.run('verify', { checks: [{ type: 'no_gap', a: 'ff1', b: 'weit' }] });
    expect(r.content).toMatch(/liegen nicht aneinander/);
  });
});
