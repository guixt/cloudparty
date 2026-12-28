import { describe, expect, it } from 'vitest';
import { FREEFORM_LIMITS, FREEFORM_REF, type ExtrudeParams, type LoftParams, type RboxParams, type TubeParams } from '../../../shared/freeform';
import { EventBus } from '../../core/events';
import { createWorldStore } from '../../core/store';
import { promptShapesSection } from './promptShapes';
import { executeTool, type RunCounters, type ToolContext } from './tools';

function setup(canBuild = true) {
  const bus = new EventBus();
  const store = createWorldStore(bus);
  store.getState().setCanBuild(canBuild);
  const ctx: ToolContext = { store, bus, getAvatar: () => null, confirm: async () => true, autoApprove: true };
  const counters: RunCounters = { toolCalls: 0, newEntities: 0, removals: 0 };
  const run = (name: string, input: unknown) => executeTool(name, input, ctx, counters);
  const forms = () => Object.values(store.getState().entities).filter((e) => e.ref === FREEFORM_REF);
  const add = async (name: string, input: unknown) => {
    const before = new Set(forms().map((e) => e.id));
    const r = await run(name, input);
    expect(r.ok, r.content).toBe(true);
    const e = forms().find((x) => !before.has(x.id))!;
    expect(r.content).toContain(`id="${e.id}"`);
    return e;
  };
  const state = <S>(id: string) => store.getState().entities[id].state as unknown as S;
  return { store, counters, run, forms, add, state };
}

const SQUARE = [[-1, -0.5], [-1, 0.5], [1, 0.5], [1, -0.5]];
const RECT = { at: [0, 0, 0], shape: 'rect', size: [0.4, 0.4], corner: 0.03 };
const CIRCLE = { at: [0, 0.6, 0], shape: 'circle', size: [0.2, 0.2] };

describe('add_extrude', () => {
  it('legt eine Platte mit Loch, Rundung, Material und Schnitt an', async () => {
    const { add, counters } = setup();
    const e = await add('add_extrude', {
      outline: [{ p: [-1, -0.5] }, { p: [-1, 0.5], bulge: 0.1 }, [1, 0.5], [1, -0.5]], holes: [[[0, 0], [0, 0.1], [0.1, 0.1]]], height: 0.04, bevel: 0.015,
      position: [5, 0.7, 2], name: 'Tischplatte', material: { preset: 'holz' }, cuts: [{ shape: 'box', pos: [5.5, 0.72, 2], size: [0.1, 0.2, 0.1] }], cuts_in_world: true, quiet: true,
    });
    const s = e.state as unknown as ExtrudeParams & { cuts: Array<{ pos: number[] }> };
    expect(e.name).toBe('Tischplatte');
    expect(e.transform.pos).toEqual([5, 0.7, 2]);
    expect(e.physics?.mode).toBe('static');
    expect(s).toMatchObject({ kind: 'extrude', height: 0.04, bevel: 0.015 });
    expect(s.outline.map((q) => q.p)).toEqual(SQUARE);
    expect(s.outline[1].bulge).toBe(0.1);
    expect(s.holes).toHaveLength(1);
    expect(s.cuts[0].pos).toEqual([0.5, 0.02, 0]);
    expect(counters.newEntities).toBe(1);
  });

  it('lässt einen wiederholten Endpunkt weg', async () => {
    const { add } = setup();
    const e = await add('add_extrude', { outline: [...SQUARE, SQUARE[0]], height: 1, position: [0, 0, 0] });
    expect((e.state as unknown as ExtrudeParams).outline).toHaveLength(4);
  });
});

describe('add_rounded_box', () => {
  it('begrenzt den Radius auf die halbe kleinste Kante', async () => {
    const { add } = setup();
    const e = await add('add_rounded_box', { size: [0.8, 0.18, 0.7], radius: 0.5, position: [0, 0.4, 0] });
    expect(e.state).toMatchObject({ kind: 'rbox', size: [0.8, 0.18, 0.7], radius: 0.09 });
  });
});

describe('add_tube', () => {
  it('nimmt lokale Punkte zu position', async () => {
    const { add } = setup();
    const e = await add('add_tube', { path: [[0, 0, 0], [0, 1, 0], [2, 1, 0]], radius: 0.05, radius_end: 0.03, inner: 0.02, smooth: true, sides: 12, position: [3, 0, 3] });
    expect(e.transform.pos).toEqual([3, 0, 3]);
    expect(e.state).toMatchObject({ kind: 'tube', path: [[0, 0, 0], [0, 1, 0], [2, 1, 0]], radius: 0.05, radiusEnd: 0.03, inner: 0.02, smooth: true, sides: 12 });
  });

  it('rechnet Weltpunkte um: ohne position Mitte und tiefster Punkt, sonst relativ zu position', async () => {
    const { add } = setup();
    const path = [[10, 1, 4], [14, 2, 4], [14, 3, 8]];
    const a = await add('add_tube', { path, path_in_world: true, radius: 0.05 });
    expect(a.transform.pos).toEqual([12, 1, 6]);
    expect((a.state as unknown as TubeParams).path).toEqual([[-2, 0, -2], [2, 1, -2], [2, 2, 2]]);
    const b = await add('add_tube', { path, path_in_world: true, radius: 0.05, position: [10, 0, 0], quiet: true });
    expect(b.transform.pos).toEqual([10, 0, 0]);
    expect((b.state as unknown as TubeParams).path[1]).toEqual([4, 2, 4]);
  });
});

describe('add_loft', () => {
  it('legt Querschnitte an, auch in Weltkoordinaten und als Punkte', async () => {
    const { add } = setup();
    const a = await add('add_loft', { sections: [RECT, CIRCLE], smooth: true, caps: false, position: [0, 1, 0] });
    expect(a.state).toMatchObject({ kind: 'loft', smooth: true, caps: false, sections: [RECT, CIRCLE] });
    const points = [[0, 0], [0, 1], [1, 1]];
    const b = await add('add_loft', { sections: [{ at: [5, 2, 5], shape: 'points', points, rotY: 30 }, { ...CIRCLE, at: [5, 3, 5] }], path_in_world: true });
    expect(b.transform.pos).toEqual([5, 2, 5]);
    expect((b.state as unknown as LoftParams).sections).toMatchObject([{ at: [0, 0, 0], points, rotY: 30 }, { at: [0, 1, 0] }]);
  });
});

describe('Fehler', () => {
  const pos = { position: [0, 0, 0] };
  const manyPoints = Array.from({ length: FREEFORM_LIMITS.maxPoints + 1 }, (_, i) => [i / 10, 0, 0]);
  it.each([
    ['add_extrude', { outline: [[0, 0], [1, 0]], height: 1, ...pos }, 'outline'],
    ['add_extrude', { outline: [[0, 0], [1, 0], [0, 0]], height: 1, ...pos }, 'outline'],
    ['add_extrude', { outline: SQUARE, height: 0, ...pos }, 'height'],
    ['add_extrude', { outline: SQUARE, height: 1, holes: Array(FREEFORM_LIMITS.maxHoles + 1).fill(SQUARE), ...pos }, 'holes'],
    ['add_extrude', { outline: SQUARE, height: 1 }, 'position'],
    ['add_rounded_box', { size: [1, 0, 1], radius: 0.1, ...pos }, 'size'],
    ['add_rounded_box', { size: [1, 1, 1], ...pos }, 'radius'],
    ['add_tube', { path: [[0, 0, 0], [1, 0, 0]], radius: 0.1 }, 'path_in_world'],
    ['add_tube', { path: [[0, 0, 0], [1, 0, 0]], radius: 0.1, inner: 0.1, ...pos }, 'inner'],
    ['add_tube', { path: [[0, 0, 0], [1, 0, 0]], radius: 0.1, closed: true, ...pos }, 'path'],
    ['add_tube', { path: manyPoints, radius: 0.1, ...pos }, 'path'],
    ['add_tube', { path: [[0, 0], [1, 0]], radius: 0.1, ...pos }, 'path[0]'],
    ['add_loft', { sections: [RECT], ...pos }, 'sections'],
    ['add_loft', { sections: [RECT, { at: [0, 1, 0], shape: 'circle' }], ...pos }, 'sections[1].size'],
    ['add_loft', { sections: [RECT, { ...CIRCLE, shape: 'stern' }], ...pos }, 'sections[1].shape'],
    ['add_loft', { sections: [RECT, { shape: 'circle', size: [1, 1] }], ...pos }, 'sections[1].at'],
  ])('%s %#', async (name, input, text) => {
    const { run, forms, counters } = setup();
    const r = await run(name as string, input);
    expect(r.ok).toBe(false);
    expect(r.content).toContain(text as string);
    expect(forms()).toHaveLength(0);
    expect(counters.newEntities).toBe(0);
  });

  it('braucht Baurecht', async () => {
    const { run } = setup(false);
    expect((await run('add_rounded_box', { size: [1, 1, 1], radius: 0.1, ...pos })).ok).toBe(false);
  });
});

describe('update_freeform und get_freeform für die neuen Arten', () => {
  it('ändert Felder jeder Art', async () => {
    const { add, run, state } = setup();
    const position = [0, 0, 0];
    const ex = await add('add_extrude', { outline: SQUARE, height: 0.1, position });
    const box = await add('add_rounded_box', { size: [1, 1, 1], radius: 0.1, position });
    const tube = await add('add_tube', { path: [[0, 0, 0], [0, 1, 0]], radius: 0.1, position });
    const loft = await add('add_loft', { sections: [RECT, CIRCLE], position });
    const change = async (id: string, changes: unknown) => {
      const r = await run('update_freeform', { id, changes });
      expect(r.ok, r.content).toBe(true);
    };
    await change(ex.id, { outline: [[0, 0], [0, 2], [2, 2]], bevel: 0.02 });
    await change(box.id, { size: [2, 1, 1], radius: 0.2 });
    await change(tube.id, { path: [[0, 0, 0], [0, 2, 0], [1, 2, 0]], radiusEnd: 0.05, smooth: true });
    await change(loft.id, { sections: [CIRCLE, { ...CIRCLE, at: [0, 2, 0] }], caps: false });
    expect(state<ExtrudeParams>(ex.id).outline.map((q) => q.p)).toEqual([[0, 0], [0, 2], [2, 2]]);
    expect(state<ExtrudeParams>(ex.id).bevel).toBe(0.02);
    expect(state<RboxParams>(box.id)).toMatchObject({ size: [2, 1, 1], radius: 0.2 });
    expect(state<TubeParams>(tube.id)).toMatchObject({ radius: 0.1, radiusEnd: 0.05, smooth: true });
    expect(state<LoftParams>(loft.id)).toMatchObject({ caps: false, sections: [{ shape: 'circle' }, { at: [0, 2, 0] }] });
    const read = await run('get_freeform', { id: tube.id });
    expect(read.ok && read.content).toContain('"kind":"tube"');
  });

  it('prüft Änderungen so streng wie beim Anlegen', async () => {
    const { add, run, state } = setup();
    const position = [0, 0, 0];
    const ex = await add('add_extrude', { outline: SQUARE, height: 0.1, position });
    const box = await add('add_rounded_box', { size: [1, 1, 1], radius: 0.4, position });
    const tube = await add('add_tube', { path: [[0, 0, 0], [0, 1, 0]], radius: 0.1, inner: 0.03, position });
    const loft = await add('add_loft', { sections: [RECT, CIRCLE], position });
    for (const [id, changes] of [
      [tube.id, { radius: 0.02 }],
      [loft.id, { sections: [RECT, { at: [0, 1, 0], shape: 'circle' }] }],
      [loft.id, { sections: [RECT, 5] }],
      [ex.id, { outline: [[0, 0], [1, 0], [0, 0]] }],
      [box.id, { size: [1, 0, 1] }],
    ] as const) expect((await run('update_freeform', { id, changes })).ok, JSON.stringify(changes)).toBe(false);
    expect(state<TubeParams>(tube.id).radius).toBe(0.1);
    expect((await run('update_freeform', { id: ex.id, changes: { outline: [...SQUARE, SQUARE[0]] } })).ok).toBe(true);
    expect(state<ExtrudeParams>(ex.id).outline).toHaveLength(4);
    expect((await run('update_freeform', { id: box.id, changes: { size: [1, 0.2, 1] } })).ok).toBe(true);
    expect(state<RboxParams>(box.id).radius).toBe(0.1);
  });

  it('height allein ändert eine gleich hohe Wand gleichmäßig, ein Verlauf bleibt', async () => {
    const { add, run, state } = setup();
    const a = await add('add_curved_wall', { path: [[0, 0], [4, 0]], height: 3 });
    const b = await add('add_curved_wall', { path: [[0, 5], [4, 5]], height: 3, height_end: 2 });
    for (const e of [a, b]) expect((await run('update_freeform', { id: e.id, changes: { height: 4 } })).ok).toBe(true);
    expect(state(a.id)).toMatchObject({ height: 4, heightEnd: 4 });
    expect(state(b.id)).toMatchObject({ height: 4, heightEnd: 2 });
  });

  it('meldet fremde Felder und wendet Felder in Gruppen nur auf passende Arten an', async () => {
    const { add, run, state } = setup();
    const box = await add('add_rounded_box', { size: [1, 1, 1], radius: 0.1, position: [0, 0, 0] });
    const tube = await add('add_tube', { path: [[0, 0, 0], [0, 1, 0]], radius: 0.1, position: [3, 0, 0] });
    const bad = await run('update_freeform', { id: box.id, changes: { heightEnd: 2 } });
    expect(bad.ok).toBe(false);
    expect(bad.content).toContain('heightEnd');
    expect(bad.content).toContain('size');
    expect((await run('group_entities', { ids: [box.id, tube.id], name: 'Set' })).ok).toBe(true);
    const r = await run('update_freeform', { id: 'Set', changes: { smooth: true, radius: 0.2 } });
    expect(r.ok, r.content).toBe(true);
    expect(state<TubeParams>(tube.id)).toMatchObject({ smooth: true, radius: 0.2 });
    expect(state<RboxParams>(box.id).radius).toBe(0.2);
    expect(state<Record<string, unknown>>(box.id)).not.toHaveProperty('smooth');
  });
});

describe('Rezepte im Prompt', () => {
  it('nennen alle vier Werkzeuge und die Möbelbeispiele', () => {
    const p = promptShapesSection();
    for (const word of ['add_extrude', 'add_rounded_box', 'add_tube', 'add_loft', 'Tisch', 'Sofa', 'Rohrgeländer', 'Vase', 'Lampenschirm']) expect(p).toContain(word);
  });
});
