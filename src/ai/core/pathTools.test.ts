import { describe, expect, it } from 'vitest';
import { FREEFORM_REF } from '../../../shared/freeform';
import { PATHS_EXTENSION_KEY } from '../../../shared/aiTools/paths';
import { emptySite } from '../../../shared/site';
import { saveSite } from '../../site/core/api';
import { EventBus } from '../../core/events';
import { createWorldStore } from '../../core/store';
import { executeTool, type RunCounters, type ToolContext } from './tools';

function setup() {
  const bus = new EventBus();
  const store = createWorldStore(bus);
  store.getState().setCanBuild(true);
  const ctx: ToolContext = { store, bus, getAvatar: () => null, confirm: async () => true, autoApprove: true };
  const counters: RunCounters = { toolCalls: 0, newEntities: 0, removals: 0 };
  const run = (name: string, input: unknown) => executeTool(name, input, ctx, counters);
  const freeforms = () => Object.values(store.getState().entities).filter((e) => e.ref === FREEFORM_REF);
  return { store, ctx, counters, run, freeforms };
}

describe('offset_path', () => {
  it('liefert mehrere Parallelen kompakt und ändert nichts', async () => {
    const { run, freeforms } = setup();
    const r = await run('offset_path', { path: [[0, 0], [10, 0]], offset: [1, -1.255] });
    expect(r.ok).toBe(true);
    expect(r.ok && r.content).toContain('offset 1 (10 m): [[0,1],[10,1]]');
    expect(r.ok && r.content).toContain('[[0,-1.25],[10,-1.25]]');
    expect(freeforms()).toHaveLength(0);
  });

  it('versetzt Bögen mit angepasster Pfeilhöhe', async () => {
    const { run } = setup();
    const r = await run('offset_path', { path: [{ p: [0, 0], bulge: 3 }, { p: [6, 0] }], offset: 1 });
    expect(r.ok && r.content).toContain('[{"p":[-1,0],"bulge":4},[7,0]]');
  });

  it('meldet einen zu großen Versatz auf der Bogen-Innenseite und unbekannte Namen', async () => {
    const { run } = setup();
    const r = await run('offset_path', { path: [{ p: [0, 0], bulge: 3 }, { p: [6, 0] }], offset: -4 });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.content).toContain('Bogenradius');
    const r2 = await run('offset_path', { path_name: 'Gibtsnicht', offset: 1 });
    expect(!r2.ok && r2.content).toContain('Keine gespeicherte Mittellinie');
  });
});

describe('add_path_band', () => {
  it('legt Belag und beidseitige Ränder als Gruppe an und speichert die Mittellinie', async () => {
    const { run, freeforms, counters, store } = setup();
    const r = await run('add_path_band', { path: [[0, 0], [10, 0], [10, 10]], width: 2, name: 'Gartenweg', edges: { height: 0.15, thickness: 0.2, name: 'Randstein', material: { preset: 'stein' } } });
    expect(r.ok).toBe(true);
    const list = freeforms();
    expect(list).toHaveLength(3);
    expect(counters.newEntities).toBe(3);
    expect(new Set(list.map((e) => e.group)).size).toBe(1);
    const band = list.find((e) => e.name === 'Gartenweg Belag')!;
    const st = band.state as { thickness: number; height: number };
    expect(st.thickness).toBe(2);
    expect(st.height).toBe(0.03);
    const left = list.find((e) => e.name === 'Randstein links')!;
    // linker Rand: Mitte bei 1 + 0,1 = 1,1 m links, Innenecke auf (8.9, 1.1) gekürzt
    const lp = (left.state as { path: Array<{ p: number[] }> }).path.map((q) => [q.p[0] + left.transform.pos[0], q.p[1] + left.transform.pos[2]]);
    expect(lp[0][0]).toBeCloseTo(0, 6);
    expect(lp[0][1]).toBeCloseTo(1.1, 6);
    expect(lp[1][0]).toBeCloseTo(8.9, 6);
    expect(left.material?.preset).toBe('stein');
    const saved = store.getState().world.extensions?.[PATHS_EXTENSION_KEY] as Record<string, unknown>;
    expect(saved.Gartenweg).toBeTruthy();
    const again = await run('offset_path', { path_name: 'Gartenweg', offset: -1 });
    expect(again.ok && again.content).toContain('[[0,-1],[11,-1],[11,10]]');
  });

  it('ohne edges nur der Belag', async () => {
    const { run, freeforms } = setup();
    const r = await run('add_path_band', { path: [{ p: [0, 0], bulge: 2 }, { p: [8, 0] }], width: 1.5, height: 0.05 });
    expect(r.ok).toBe(true);
    expect(freeforms()).toHaveLength(1);
  });
});

describe('path_name in anderen Werkzeugen', () => {
  const square = [[0, 0], [10, 0], [10, 10], [0, 10]];
  const named = (t: ReturnType<typeof setup>, group: string) => Object.values(t.store.getState().entities).filter((e) => e.groupName === group);

  it('array folgt einer geschlossenen Linie samt Schlussstück, ohne doppeltes Teil', async () => {
    const t = setup();
    await t.run('add_path_band', { path: square, closed: true, width: 1, name: 'Ring' });
    const r = await t.run('array', { ref: 'EntitySpec.box', pattern: 'path', path_name: 'Ring', count: 8, name: 'Pfosten' });
    expect(r.ok && r.content).toContain('geschlossen, Abstand 5 m');
    const pos = named(t, 'Pfosten').map((e) => [e.transform.pos[0], e.transform.pos[2]]);
    const want = [[0, 0], [5, 0], [10, 0], [10, 5], [10, 10], [5, 10], [0, 10], [0, 5]];
    expect(pos).toHaveLength(8);
    pos.forEach((p, i) => p.forEach((v, k) => expect(v).toBeCloseTo(want[i][k], 6)));
  });

  it('array: path + closed passt spacing an; offen bleibt der Abstand genau', async () => {
    const t = setup();
    const r = await t.run('array', { ref: 'EntitySpec.box', pattern: 'path', path: square, closed: true, spacing: 3.2, name: 'Zu' });
    expect(r.ok && r.content).toContain('Abstand 3.08 m');
    expect(named(t, 'Zu')).toHaveLength(13);
    await t.run('array', { ref: 'EntitySpec.box', pattern: 'path', path: square, spacing: 3.2, name: 'Offen' });
    expect(named(t, 'Offen')).toHaveLength(10);
    expect((await t.run('array', { ref: 'EntitySpec.box', pattern: 'path', path: [[0, 0], [5, 0]], closed: true, count: 3 })).ok).toBe(false);
    expect((await t.run('array', { ref: 'EntitySpec.box', pattern: 'path', path: square, path_name: 'Zu', count: 3 })).ok).toBe(false);
  });

  it('nimmt Linien aus dem Bauplan nach id oder Name; Mauer, Geländer und Säulengang auch', async () => {
    const t = setup();
    const path = square.map((p) => ({ p: p as [number, number] }));
    saveSite(t.ctx, { ...emptySite(), lines: [{ id: 'kante', name: 'Dachkante', path, closed: true }] });
    expect((await t.run('array', { ref: 'EntitySpec.box', pattern: 'path', path_name: 'Dachkante', count: 4, name: 'A' })).ok).toBe(true);
    expect((await t.run('add_railing', { path_name: 'kante', name: 'G' })).ok).toBe(true);
    expect((await t.run('add_colonnade', { path_name: 'kante', spacing: 5, name: 'S' })).ok).toBe(true);
    expect(named(t, 'S')).toHaveLength(8);
    expect((await t.run('add_curved_wall', { path_name: 'kante', height: 1, name: 'M' })).ok).toBe(true);
    expect(named(t, 'M')[0].state).toMatchObject({ kind: 'sweep', closedPath: true });
    const bad = await t.run('add_railing', { path_name: 'nix' });
    expect(!bad.ok && bad.content).toContain('Dachkante (kante)');
    expect((await t.run('add_railing', {})).ok).toBe(false);
  });
});
