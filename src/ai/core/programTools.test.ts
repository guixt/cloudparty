import { describe, expect, it, vi } from 'vitest';
import { EventBus } from '../../core/events';
import { createWorldStore } from '../../core/store';
import { getPrograms } from '../../program/apply';
import { executeTool, type RunCounters, type ToolContext } from './tools';

function setup(more: Partial<ToolContext> = {}) {
  const bus = new EventBus();
  const store = createWorldStore(bus);
  store.getState().setCanBuild(true);
  const confirm = vi.fn(async () => true);
  const ctx: ToolContext = { store, bus, getAvatar: () => null, confirm, ...more };
  const counters: RunCounters = { toolCalls: 0, newEntities: 0, removals: 0 };
  return { store, confirm, run: (name: string, input: unknown = {}) => executeTool(name, input, ctx, counters), n: () => store.getState().order.filter((id) => id.startsWith('p_')).length };
}
const SRC = "const n = param('anzahl', 4, { min: 1, max: 9 });\ngroup('Reihe', () => times(n, (i) => box('Klotz', [i * 2, 0], [1, 1, 1], '#aa3322')));";

describe('program_run', () => {
  it('legt an, ändert über params und edits und nennt Gruppen und Stellschrauben', async () => {
    const t = setup();
    const r = await t.run('program_run', { name: 'Kleine Reihe', source: SRC });
    expect(r.ok, r.content).toBe(true);
    expect(r.content).toMatch(/kleinereihe.*4 neu/s);
    expect(r.content).toMatch(/Reihe \(\S+\): 4 Teile/);
    expect(r.content).toContain('anzahl = 4 (1…9)');
    expect((await t.run('program_run', { program: 'kleinereihe', params: { anzahl: 6 } })).content).toMatch(/2 neu, 0 geändert/);
    const e = await t.run('program_run', { program: 'Kleine Reihe', edits: [{ find: '#aa3322', replace: '#112233' }] });
    expect(e.content).toMatch(/0 neu, 6 geändert/);
    expect((await t.run('program_run', { program: 'kleinereihe', at: [10, 0] })).content).toMatch(/6 geändert/);
    expect(getPrograms({ store: t.store })[0]).toMatchObject({ values: { anzahl: 6 }, pos: [10, 0, 0] });
    expect(e.content).not.toContain('ACHTUNG');
    expect(Object.values(t.store.getState().entities).filter((x) => x.id.startsWith('p_')).map((x) => x.meta?.by)).toEqual(Array(6).fill('programm:kleinereihe'));
    expect(t.confirm).not.toHaveBeenCalled();
  });
  it('meldet Fehler verständlich und ändert nichts', async () => {
    const t = setup();
    expect((await t.run('program_run', { source: SRC })).content).toContain('name fehlt');
    const bad = await t.run('program_run', { name: 'A', source: "tree('laub', [0, 0]);\nhaus({});" });
    expect(bad.ok).toBe(false);
    expect(bad.content).toMatch(/haus.*Zeile 2/s);
    await t.run('program_run', { name: 'A', source: SRC });
    for (const input of [{ program: 'a', params: { anzahl: 99 } }, { program: 'a', params: { zahl: 1 } }, { program: 'a', edits: [{ find: 'gibtsnicht', replace: '' }] }, { program: 'x' }, { name: 'a', source: SRC }]) {
      expect((await t.run('program_run', input)).ok, JSON.stringify(input)).toBe(false);
    }
    expect(t.n()).toBe(4);
  });
  it('fragt bei großen Bauten und zeigt fremde Skripte', async () => {
    const t = setup();
    await t.run('program_run', { name: 'Feld', source: "times(400, (i) => box('Klotz', [i, 0], [1, 1, 1], '#aa3322'));" });
    expect(t.confirm).toHaveBeenLastCalledWith(expect.stringContaining('400 neue Objekte'), undefined);
    await t.run('program_run', { name: 'Knopf', source: "box('Knopf', [0, 5], [1, 1, 1], '#aa3322', { script: 'function onClick() {}' });" });
    expect(t.confirm).toHaveBeenLastCalledWith(expect.stringContaining('ein Skript'), 'function onClick() {}');
    const no = setup({ confirm: async () => false });
    const r = await no.run('program_run', { name: 'Feld', source: "times(400, (i) => box('Klotz', [i, 0], [1, 1, 1], '#aa3322'));" });
    expect([r.ok, no.n(), getPrograms({ store: no.store }).length]).toEqual([false, 0, 0]);
  });
  it('dry rechnet nur', async () => {
    const t = setup();
    const r = await t.run('program_run', { name: 'A', source: SRC, dry: true });
    expect([r.ok, r.mutated, t.n()]).toEqual([true, false, 0]);
  });
});

describe('program_get und program_remove', () => {
  it('liest Hilfe, Liste und Quelltext, entfernt wieder alles', async () => {
    const t = setup();
    expect((await t.run('program_get')).content).toContain('noch kein Bauprogramm');
    expect((await t.run('program_get', { help: 'start' })).content).toContain('Vorderseite nach +z');
    expect((await t.run('program_get', { help: 'haus' })).content).toContain('house(');
    await t.run('program_run', { name: 'A', source: SRC });
    expect((await t.run('program_get')).content).toContain('4 Objekte');
    expect((await t.run('program_get', { program: 'a' })).content).toContain("param('anzahl'");
    expect((await t.run('program_remove', { program: 'a' })).content).toContain('4 Objekte');
    expect(t.n()).toBe(0);
  });
  it('ist in batch gesperrt', async () => {
    const r = await setup().run('batch', { ops: [{ tool: 'program_run', input: { name: 'A', source: SRC } }] });
    expect(r.ok).toBe(false);
  });
});
