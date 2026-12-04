import { describe, expect, it } from 'vitest';
import { FREEFORM_REF, buildFreeformMesh, sanitizeFreeformState } from '../../../shared/freeform';
import { EventBus } from '../../core/events';
import { createWorldStore } from '../../core/store';
import { columnProfile, pathPolyline, planStair, pointsAlong, stairOpenings, stairStepCount } from './generatorGeometry';
import { executeTool, type RunCounters, type ToolContext } from './tools';

function setup() {
  const bus = new EventBus();
  const store = createWorldStore(bus);
  store.getState().setCanBuild(true);
  const ctx: ToolContext = { store, bus, getAvatar: () => null, confirm: async () => true, autoApprove: true };
  const counters: RunCounters = { toolCalls: 0, newEntities: 0, removals: 0 };
  const run = (name: string, input: unknown) => executeTool(name, input, ctx, counters);
  const before = new Set(Object.keys(store.getState().entities));
  const all = () => Object.values(store.getState().entities).filter((e) => !before.has(e.id));
  return { store, counters, run, all };
}

const base = { position: [0, 0], fromY: 0, toY: 3, width: 1.2, directionDeg: 0, radius: 1.2, turnDeg: 360 } as const;

describe('generatorGeometry', () => {
  it('rechnet Stufenzahl und -höhe aus der Geschosshöhe', () => {
    expect(stairStepCount(3)).toBe(18);
    const plan = planStair({ ...base, position: [0, 0], type: 'straight' });
    expect(plan.count).toBe(18);
    expect(plan.rise).toBeCloseTo(3 / 18, 6);
    expect(plan.rise).toBeGreaterThan(0.15);
    expect(plan.rise).toBeLessThan(0.19);
    const steps = plan.pieces.filter((p) => p.role === 'stufe');
    expect(steps).toHaveLength(18);
    const tops = steps.map((s) => s.center[1] + s.size[1] / 2);
    expect(Math.max(...tops)).toBeCloseTo(3, 6);
    // Lauf entlang +Z: letzte Stufe endet bei 18 × 0,28 m
    expect(steps[17].center[2] + steps[17].size[2] / 2).toBeCloseTo(18 * 0.28, 6);
  });

  it('Wendeltreppe endet auf to_y und dreht um turn_degrees', () => {
    const plan = planStair({ ...base, position: [5, 5], type: 'spiral', fromY: 2, toY: 5.4, turnDeg: 270 });
    const steps = plan.pieces.filter((p) => p.role === 'stufe');
    const last = steps[steps.length - 1];
    expect(last.center[1] + last.size[1] / 2).toBeCloseTo(5.4, 6);
    expect(steps[0].center[1] - steps[0].size[1] / 2).toBeCloseTo(2, 6);
    expect(last.yaw - steps[0].yaw).toBeCloseTo(270 - 270 / steps.length, 6);
    expect(plan.pieces.some((p) => p.role === 'spindel')).toBe(true);
  });

  it('L-Treppe hat ein Podest und endet auf to_y', () => {
    const plan = planStair({ ...base, position: [0, 0], type: 'l', turnDeg: 90 });
    expect(plan.pieces.filter((p) => p.role === 'podest')).toHaveLength(1);
    const tops = plan.pieces.map((s) => s.center[1] + s.size[1] / 2);
    expect(Math.max(...tops)).toBeCloseTo(3, 6);
    expect(plan.pieces).toHaveLength(plan.count);
  });

  it('Öffnung nur über Stufen mit zu wenig Kopffreiheit', () => {
    const plan = planStair({ ...base, position: [0, 0], type: 'straight' });
    const cuts = stairOpenings(plan, 2.8, 3);
    expect(cuts).toHaveLength(1);
    // Stufen mit Oberkante > 0,7 m brauchen Platz: ab Stufe 5 (Index 4)
    const len = cuts[0].size[2];
    expect(len).toBeGreaterThan(13 * 0.28);
    expect(len).toBeLessThan(15 * 0.28);
    expect(stairOpenings(plan, 10, 10.2)).toHaveLength(0);
  });

  it('verteilt Pfosten mit höchstens dem Abstand, Anfang und Ende inklusive', () => {
    const poly = pathPolyline([{ p: [0, 0] }, { p: [10, 0] }], false);
    const posts = pointsAlong(poly, 1.2, 'max');
    expect(posts).toHaveLength(10);
    expect(posts[0].p[0]).toBeCloseTo(0, 6);
    expect(posts[9].p[0]).toBeCloseTo(10, 6);
    expect(pointsAlong(poly, 2.5, 'nearest')).toHaveLength(5);
  });

  it('Säulenprofil ist ein gültiger Drehkörper', () => {
    const state = sanitizeFreeformState({ kind: 'lathe', profile: columnProfile(0.2, 3) });
    expect(buildFreeformMesh(state).positions.length).toBeGreaterThan(0);
  });
});

describe('add_stair', () => {
  it('baut eine gerade Treppe als Gruppe und zählt neue Objekte', async () => {
    const { run, all, counters } = setup();
    const r = await run('add_stair', { type: 'straight', position: [0, 0, 0], from_y: 0, to_y: 3, direction_degrees: 90, quiet: true });
    expect(r.ok).toBe(true);
    const list = all();
    expect(list).toHaveLength(18);
    expect(new Set(list.map((e) => e.group)).size).toBe(1);
    expect(list[0].groupName).toBe('Treppe');
    expect(counters.newEntities).toBe(18);
    // Richtung 90° = +X
    const maxX = Math.max(...list.map((e) => e.transform.pos[0]));
    expect(maxX).toBeGreaterThan(4.5);
    expect(r.ok && r.content).toContain('18 Stufen');
  });

  it('Handläufe mit railing', async () => {
    const { run, all } = setup();
    await run('add_stair', { type: 'straight', position: [0, 0, 0], from_y: 0, to_y: 3, railing: true });
    expect(all().filter((e) => e.name?.includes('Handlauf'))).toHaveLength(2);
    expect(all().filter((e) => e.name?.includes('Geländerpfosten'))).toHaveLength(4);
  });

  it('schneidet eine Öffnung in eine Freiform-Platte über der Wendeltreppe', async () => {
    const { run, all, store } = setup();
    const grid = [
      [[-4, 0, -4], [4, 0, -4]],
      [[-4, 0, 4], [4, 0, 4]],
    ];
    const s = await run('add_surface', { grid, degree: 1, position: [10, 3, 10], thickness: 0.2, name: 'Decke' });
    expect(s.ok).toBe(true);
    const slab = all().find((e) => e.name === 'Decke')!;
    const r = await run('add_stair', { type: 'spiral', position: [11, 0, 9], from_y: 0, to_y: 3, radius: 1.2 });
    expect(r.ok).toBe(true);
    expect(r.ok && r.content).toContain('Decke');
    const cuts = (store.getState().entities[slab.id].state as { cuts?: Array<{ shape: string; pos: number[] }> }).cuts;
    expect(cuts).toHaveLength(1);
    expect(cuts![0].shape).toBe('cylinder');
    // lokal: Treppenachse (11, 9) minus Plattenmitte (10, 10)
    expect(cuts![0].pos[0]).toBeCloseTo(1, 2);
    expect(cuts![0].pos[2]).toBeCloseTo(-1, 2);
  });

  it('cut_slabs: false lässt Platten unverändert; Platten außerhalb bleiben heil', async () => {
    const { run, all, store } = setup();
    await run('add_surface', { grid: [[[-2, 0, -2], [2, 0, -2]], [[-2, 0, 2], [2, 0, 2]]], degree: 1, position: [0, 3, 0], thickness: 0.2, name: 'Decke' });
    await run('add_surface', { grid: [[[-2, 0, -2], [2, 0, -2]], [[-2, 0, 2], [2, 0, 2]]], degree: 1, position: [40, 3, 0], thickness: 0.2, name: 'Fern' });
    const r = await run('add_stair', { type: 'straight', position: [0, 0, -1], from_y: 0, to_y: 3, cut_slabs: false });
    expect(r.ok).toBe(true);
    for (const e of all().filter((x) => x.ref === FREEFORM_REF)) expect((store.getState().entities[e.id].state as { cuts?: unknown[] }).cuts).toBeUndefined();
    await run('add_stair', { type: 'straight', position: [0, 0, -1], from_y: 0, to_y: 3 });
    const fern = all().find((e) => e.name === 'Fern')!;
    expect((fern.state as { cuts?: unknown[] }).cuts).toBeUndefined();
    const decke = all().find((e) => e.name === 'Decke')!;
    expect((decke.state as { cuts?: unknown[] }).cuts).toHaveLength(1);
  });

  it('meldet die eigenen Stufen nicht als Quader-Platten', async () => {
    const { run } = setup();
    const r = await run('add_stair', { type: 'spiral', position: [0, 0, 0], from_y: 0, to_y: 3 });
    expect(r.ok && r.content).not.toContain('Quader-Platten');
  });

  it('meldet Fehler verständlich', async () => {
    const { run } = setup();
    const r = await run('add_stair', { type: 'straight', position: [0, 0, 0], from_y: 3, to_y: 0 });
    expect(r.ok).toBe(false);
  });
});

describe('add_railing', () => {
  it('setzt Pfosten, Handlauf und Glas als eine Gruppe', async () => {
    const { run, all, counters } = setup();
    const r = await run('add_railing', { path: [[0, 0], [10, 0]], infill: 'glass', quiet: true });
    expect(r.ok).toBe(true);
    expect(all().filter((e) => e.name === 'Geländer Pfosten')).toHaveLength(10);
    expect(all().filter((e) => e.ref === FREEFORM_REF)).toHaveLength(2);
    expect(new Set(all().map((e) => e.group)).size).toBe(1);
    expect(counters.newEntities).toBe(12);
  });

  it('Stäbe als Füllung', async () => {
    const { run, all } = setup();
    const r = await run('add_railing', { path: [[0, 0], [2.4, 0]], infill: 'bars', post_spacing: 1.2 });
    expect(r.ok).toBe(true);
    expect(all().filter((e) => e.name === 'Geländer Stab').length).toBeGreaterThan(10);
  });
});

describe('add_colonnade', () => {
  it('Säulen entlang eines Bogens mit Architrav', async () => {
    const { run, all } = setup();
    const r = await run('add_colonnade', { path: [{ p: [0, 0], bulge: 3 }, { p: [6, 0] }], spacing: 2, column: 'lathe', architrave: true, name: 'Halle' });
    expect(r.ok).toBe(true);
    const cols = all().filter((e) => e.name?.startsWith('Halle Säule'));
    // Halbkreis 3π ≈ 9,42 m / 2 ≈ 5 Abstände → 6 Säulen
    expect(cols).toHaveLength(6);
    expect(all().filter((e) => e.name === 'Halle Architrav')).toHaveLength(1);
  });

  it('Zylindersäulen auf einer Geraden', async () => {
    const { run, all } = setup();
    await run('add_colonnade', { path: [[0, 0], [12, 0]], spacing: 3, y: 1 });
    const cols = all();
    expect(cols).toHaveLength(5);
    expect(cols[0].transform.pos[1]).toBeCloseTo(2.5, 6);
    expect(cols[0].transform.scale).toEqual([0.4, 3, 0.4]);
  });
});
