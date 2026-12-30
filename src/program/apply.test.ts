import { beforeEach, describe, expect, it } from 'vitest';
import { createDefaultWorld } from '../../shared/defaultWorld';
import { objectId, parseObjects, type ProgramSpec } from '../../shared/program';
import { parseWorldSpec } from '../../shared/worldspec';
import { History } from '../build/history';
import { EventBus } from '../core/events';
import { createWorldStore, type WorldStore } from '../core/store';
import { getSite } from '../site/core/api';
import { getTours } from '../tour/api';
import { buildProgram, freeProgramId, getPrograms, removeProgram, type BuildReport } from './apply';
import { programEnvironment } from './environment';

let bus: EventBus;
let store: WorldStore;
let history: History;
const spec = (source: string, o: Partial<ProgramSpec> = {}): ProgramSpec => ({ id: 'demo', name: 'Demo', source, params: [], values: {}, seed: 1, pos: [0, 0, 0], rotY: 0, ...o });
const build = (s: ProgramSpec, o = {}) => buildProgram({ store, bus }, s, { environment: programEnvironment, ...o });
const good = (r: BuildReport) => { if (!r.ok) throw new Error(r.error); return r; };
const mine = () => Object.keys(store.getState().entities).filter((id) => id.startsWith('p_demo_'));
const counts = (r: BuildReport) => { const p = good(r).plan; return [p.add.length, p.update.length, p.remove.length, p.same, p.kept.length, p.keptDeleted]; };

const ROW = "const n = param('n', 5, { min: 1, max: 20 }); times(n, (i) => box('Klotz', [i * 2, 0], [1, 1, 1], '#aa3322')); cyl('Turm', [0, 5], 1, param('hoch', 3), '#3344aa');";

beforeEach(() => {
  bus = new EventBus();
  store = createWorldStore(bus);
  store.getState().loadWorld(createDefaultWorld());
  history = new History(store, bus);
  history.attach();
});

describe('buildProgram', () => {
  it('baut, merkt sich das Programm und nimmt alles mit einem Undo zurück', async () => {
    const before = store.getState().order.length;
    expect(counts(await build(spec(ROW)))).toEqual([6, 0, 0, 0, 0, 0]);
    expect(mine()).toHaveLength(6);
    const saved = getPrograms({ store })[0];
    expect(saved.params.map((p) => p.name)).toEqual(['n', 'hoch']);
    expect(parseObjects(saved.run).size).toBe(6);
    expect(store.getState().entities[mine()[0]].meta?.by).toBe('programm:demo');
    expect(history.undoCount).toBe(1);
    history.undo();
    expect(store.getState().order).toHaveLength(before);
    expect(getPrograms({ store })).toEqual([]);
    history.redo();
    expect(mine()).toHaveLength(6);
    expect(getPrograms({ store })).toHaveLength(1);
  });
  it('ein Neulauf fasst nur an, was anders wird', async () => {
    const r = good(await build(spec(ROW)));
    expect(counts(await build(r.spec))).toEqual([0, 0, 0, 6, 0, 0]);
    expect(counts(await build({ ...r.spec, values: { n: 3 } }))).toEqual([0, 0, 2, 4, 0, 0]);
    expect(counts(await build({ ...r.spec, values: { n: 4, hoch: 6 } }))).toEqual([1, 1, 0, 3, 0, 0]);
  });
  it('lässt von Hand Geändertes und Gelöschtes in Ruhe, außer mit overwrite', async () => {
    const r = good(await build(spec(ROW)));
    const [a, c] = mine();
    store.getState().updateEntity(a, { material: { color: '#00ff00' } });
    store.getState().removeEntity(c);
    const again = await build({ ...r.spec, source: ROW.replace('#aa3322', '#222222') });
    expect(counts(again)).toEqual([0, 3, 0, 1, 1, 1]);
    expect(store.getState().entities[a].material?.color).toBe('#00ff00');
    expect(store.getState().entities[c]).toBeUndefined();
    // Auch beim übernächsten Lauf noch
    expect(counts(await build(good(again).spec))).toEqual([0, 0, 0, 4, 1, 1]);
    expect(counts(await build(good(again).spec, { overwrite: true }))).toEqual([1, 1, 0, 4, 0, 0]);
    expect(store.getState().entities[a].material?.color).toBe('#222222');
  });
  it('was ein Skript bewegt hat, gilt nicht als Handarbeit', async () => {
    const r = good(await build(spec(ROW)));
    const id = mine()[0];
    const e = store.getState().entities[id];
    store.getState().updateEntity(id, { transform: { ...e.transform, pos: [9, 9, 9] } }, { source: 'script' });
    expect(counts(await build(r.spec))).toEqual([0, 1, 0, 5, 0, 0]);
  });
  it('sind alle Objekte weg, baut ein Lauf alles neu', async () => {
    const r = good(await build(spec(ROW)));
    for (const id of mine()) store.getState().removeEntity(id);
    expect(counts(await build(r.spec))).toEqual([6, 0, 0, 0, 0, 0]);
  });
  it('dry und Fehler ändern nichts', async () => {
    const rev = store.getState().revision;
    expect(good(await build(spec(ROW), { dry: true })).plan.add).toHaveLength(6);
    expect((await build(spec('box("a");'))).ok).toBe(false);
    expect((await build(spec(ROW), { approve: async () => { throw new Error('Nutzer hat abgelehnt'); } })).ok).toBe(false);
    expect(store.getState().revision).toBe(rev);
    expect(getPrograms({ store })).toEqual([]);
  });
  it('setzt Umgebung, Insel, Bauplan und Kamerafahrt; Undo nimmt sie mit', async () => {
    const env = store.getState().world.environment;
    const src = `environment({ sky: 'dusk', light: 2 }); island({ radius: 55 });
      house({ name: 'Hütte', furnish: false, levels: [{ rooms: [{ name: 'Stube', use: 'leer', rect: [-3, -3, 3, 3] }], doors: [['Stube', 'aussen']] }] });
      tour('Rundblick', [{ pos: [0, 2, 9], target: [0, 1, 0] }, { pos: [9, 2, 0], target: [0, 1, 0], seconds: 4 }]);`;
    const r = good(await build(spec(src)));
    const w = store.getState().world;
    expect([w.environment.sky.preset, w.environment.light.intensity, w.island?.radius]).toEqual(['dusk', 2, 55]);
    expect(getSite({ store }).zones.map((z) => z.name)).toEqual(['Stube']);
    expect(getTours({ store }).map((t) => t.name)).toEqual(['Rundblick']);
    // Eigene Umgebung danach bleibt beim Neulauf; Bauplan und Fahrt verdoppeln sich nicht
    store.getState().setEnvironment({ ...w.environment, sky: { preset: 'night' } });
    await build(r.spec);
    expect(store.getState().world.environment.sky.preset).toBe('night');
    expect([getSite({ store }).zones.length, getTours({ store }).length]).toEqual([1, 1]);
    history.undo();
    history.undo();
    history.undo();
    expect(store.getState().world.environment).toEqual(env);
    expect(getSite({ store }).zones).toEqual([]);
    expect(getTours({ store })).toEqual([]);
  });
  it('übersteht Speichern und Laden, auch ein Haus', async () => {
    const src = "house({ name: 'Haus', at: [3, 2], rotY: 30, levels: [{ rooms: [{ name: 'Bad', rect: [0, 0, 3, 3] }, { name: 'Flur', rect: [3, 0, 5, 3] }], doors: [['Flur', 'aussen'], ['Bad', 'Flur']] }] }); walkers(2, circle(12)); tree('laub', [12, 3]);";
    const r = good(await build(spec(src)));
    const s = store.getState();
    const file = JSON.stringify({ ...s.world, entities: s.order.map((id) => s.entities[id]) });
    const parsed = parseWorldSpec(file);
    if (!parsed.ok) throw new Error(JSON.stringify(parsed));
    store.getState().loadWorld(parsed.world);
    const again = good(await build(getPrograms({ store })[0]));
    expect([again.plan.add.length, again.plan.update.length, again.plan.remove.length, again.plan.kept.length]).toEqual([0, 0, 0, 0]);
    expect(again.plan.same).toBe(r.result.entities.length);
  });
});

describe('removeProgram', () => {
  it('entfernt Gebautes, lässt Handarbeit stehen; keepObjects löscht nur das Programm', async () => {
    await build(spec(ROW));
    store.getState().updateEntity(mine()[0], { name: 'Mein Klotz' });
    expect(await removeProgram({ store, bus }, 'demo')).toEqual({ removed: 5, kept: 1 });
    expect(mine()).toHaveLength(1);
    history.undo();
    expect(mine()).toHaveLength(6);
    expect(await removeProgram({ store, bus }, 'demo', { keepObjects: true })).toEqual({ removed: 0, kept: 0 });
    expect(mine()).toHaveLength(6);
    expect(getPrograms({ store })).toEqual([]);
  });
  it('ids aus Namen sind kurz und frei', () => {
    expect(freeProgramId([], 'Villa am Straßen-Eck Nr. 5')).toBe('villaamstrasse');
    expect(freeProgramId([spec('', { id: 'park' })], 'Park')).toBe('park2');
    expect(objectId('park', 'x')).toBe('p_park_x');
  });
});
