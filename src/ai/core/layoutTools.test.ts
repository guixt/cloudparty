// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { saveSite } from '../../site/core/api';
import { emptySite, type SiteZone, type Vec2Like } from '../../../shared/site';
import type { EntitySpec } from '../../../shared/types';
import { EventBus } from '../../core/events';
import { createWorldStore } from '../../core/store';
import { setLibrary } from '../../library/instance';
import type { LibraryApi } from '../../library/api';
import { entityBox } from './buildTools';
import { rotateVec, unionBox } from './buildGeometry';
import { findOverlaps } from './overlap';
import { partEntity } from './layoutTools';
import { executeTool, type RunCounters, type ToolContext } from './tools';

const FLOOR = 6;
const room = (id: string, x: number, z: number, w: number, d: number): SiteZone => ({ id, name: `Raum ${id}`, level: 'og', polygon: [[x, z], [x + w, z], [x + w, z + d], [x, z + d]] as Vec2Like[], doors: [{ at: [x + 0.7, z], width: 0.9 }] });

function setup() {
  const bus = new EventBus();
  const store = createWorldStore(bus);
  store.getState().setCanBuild(true);
  for (const id of [...store.getState().order]) store.getState().removeEntity(id, { source: 'local' });
  saveSite({ store, bus }, { ...emptySite(), levels: [{ id: 'og', name: 'Obergeschoss', floorY: FLOOR, height: 2.8 }], zones: [room('z1', 10, 20, 4, 5.5), room('z2', 20, 20, 2.4, 2.6)] });
  const ctx: ToolContext = { store, bus, getAvatar: () => null, confirm: async () => true, autoApprove: true };
  const counters: RunCounters = { toolCalls: 0, newEntities: 0, removals: 0 };
  const run = (name: string, input: unknown) => executeTool(name, input, ctx, counters);
  const all = (): EntitySpec[] => store.getState().order.map((id) => store.getState().entities[id]);
  return { run, store, ctx, counters, all };
}
const boxAll = (list: EntitySpec[]) => unionBox(list.map((e) => entityBox(e).box));
beforeEach(() => {
  localStorage.clear();
  setLibrary(null);
});

describe('place', () => {
  it('stellt Grundformen mit der Unterkante auf den Fußboden, [u, v] ab der Ecke', async () => {
    const t = setup();
    const r = await t.run('place', { ref: 'EntitySpec.box', zone: 'Raum z1', at: [2, 3], scale: [1, 0.8, 1], name: 'Kiste' });
    expect(r.ok, r.content).toBe(true);
    expect(t.all()[0].transform.pos).toEqual([12, FLOOR + 0.4, 23]);
    expect(r.content).not.toContain('Achtung');
  });
  it('stellt mit dem Rücken an die Wand, Vorderseite in den Raum', async () => {
    const t = setup();
    for (const [wall, axis, edge] of [['north', 2, 20], ['south', 2, 25.5], ['west', 0, 10], ['east', 0, 14]] as const) {
      const r = await t.run('place', { ref: 'EntitySpec.box', zone: 'z1', wall, offset: 2, scale: [1.2, 1, 0.4], quiet: true });
      expect(r.ok, r.content).toBe(true);
      const e = t.all().at(-1)!;
      const b = entityBox(e).box;
      expect(wall === 'north' || wall === 'west' ? b.min[axis] : b.max[axis], wall).toBeCloseTo(edge, 3);
      expect((b.min[2 - axis] + b.max[2 - axis]) / 2, wall).toBeCloseTo((axis === 2 ? 10 : 20) + 2, 3);
      const front = rotateVec(e.transform.rot, [0, 0, 1]);
      expect(front[axis], wall).toBeCloseTo(wall === 'north' || wall === 'west' ? 1 : -1, 3);
    }
  });
  it('dreht eine Bank mit der Lehne zur Wand', async () => {
    const t = setup();
    await t.run('place', { ref: 'EntitySpec.bench', zone: 'z1', wall: 'west' });
    // Lehne der Bank liegt lokal bei +z und muss nach Westen zeigen
    expect(rotateVec(t.all()[0].transform.rot, [0, 0, 1])[0]).toBeCloseTo(-1, 3);
    expect(t.all()[0].transform.pos[0]).toBeCloseTo(10.3, 3);
  });
  it('kopiert Vorhandenes und warnt vor Tür, Rand und Höhe', async () => {
    const t = setup();
    await t.run('place', { ref: 'EntitySpec.box', zone: 'z1', at: [2, 3], name: 'Kiste' });
    const door = await t.run('place', { source: 'Kiste', zone: 'z1', at: [0.8, 0.6] });
    expect(door.content).toContain('Türbereich');
    expect(t.all()).toHaveLength(2);
    expect((await t.run('place', { source: t.all()[0].id, zone: 'z1', at: [0.1, 4] })).content).toContain('ragt aus');
    expect((await t.run('place', { source: t.all()[0].id, zone: 'z1', at: [2, 4], lift: 2.5 })).content).toContain('höher als das Geschoss');
  });
  it('kopiert ein layout-Möbel richtig herum an eine andere Wand', async () => {
    const t = setup();
    await t.run('layout', { zone: 'z1', template: 'hotelzimmer', seed: 2 });
    const bed = t.all().find((e) => e.name === 'Kopfteil')!;
    for (const [wall, axis, sign] of [['north', 2, 1], ['south', 2, -1], ['west', 0, 1], ['east', 0, -1]] as const) {
      expect((await t.run('place', { source: bed.group, zone: 'z1', wall, quiet: true })).ok).toBe(true);
      const copy = t.all().slice(-10);
      const head = copy.filter((e) => e.name === 'Kopfteil').at(-1)!;
      const blanket = copy.filter((e) => e.name === 'Decke').at(-1)!;
      expect((blanket.transform.pos[axis] - head.transform.pos[axis]) * sign, wall).toBeGreaterThan(1);
    }
  });
  it('nennt die echten Maße eines Tisches', async () => {
    const t = setup();
    const r = await t.run('place', { ref: 'EntitySpec.table', zone: 'z1', at: [2, 3] });
    expect(r.content).toContain(`min [11.2, ${FLOOR}, 22.55], max [12.8, ${FLOOR + 0.79}, 23.45]`);
  });
  it('arbeitet mit Geschoss und Welt-Koordinaten', async () => {
    const t = setup();
    expect((await t.run('place', { ref: 'EntitySpec.box', level: 'Obergeschoss', at: [1, 2] })).ok).toBe(true);
    expect(t.all()[0].transform.pos).toEqual([1, FLOOR + 0.5, 2]);
  });
  it('weist unklare Angaben ab', async () => {
    const t = setup();
    const bad = async (input: object) => expect((await t.run('place', input)).ok, JSON.stringify(input)).toBe(false);
    await bad({ zone: 'z1' });
    await bad({ ref: 'EntitySpec.box' });
    await bad({ ref: 'EntitySpec.box', source: 'x', zone: 'z1' });
    await bad({ ref: 'EntitySpec.nix', zone: 'z1' });
    await bad({ ref: 'EntitySpec.box', zone: 'z9' });
    await bad({ ref: 'EntitySpec.box', zone: 'z1', wall: 'north', at: [1, 1] });
    await bad({ ref: 'EntitySpec.box', zone: 'z1', wall: 'north', offset: 9 });
    await bad({ ref: 'EntitySpec.box', zone: 'z1', at: [1, 'a'] });
    expect(t.all()).toHaveLength(0);
  });
});

describe('layout', () => {
  it('möbliert, eine Gruppe je Möbel, ohne Überschneidungen, auf dem Boden', async () => {
    const t = setup();
    const r = await t.run('layout', { zone: 'z1', template: 'Hotelzimmer', seed: 2 });
    expect(r.ok, r.content).toBe(true);
    expect(r.content).toContain('Doppelbett');
    expect(r.content).not.toContain('Überschneidung');
    const list = t.all();
    expect(list.every((e) => e.group?.startsWith('layout.z1.'))).toBe(true);
    const b = boxAll(list.filter((e) => e.ref !== 'EntitySpec.light'));
    expect(b.min[1]).toBeGreaterThanOrEqual(FLOOR - 1e-3);
    expect(b.min[1]).toBeLessThan(FLOOR + 0.01);
    expect(b.max[1]).toBeLessThanOrEqual(FLOOR + 2.8);
    expect([b.min[0] >= 10, b.max[0] <= 14, b.min[2] >= 20, b.max[2] <= 25.5]).toEqual([true, true, true, true]);
    expect(findOverlaps(t.store.getState().entities, t.store.getState().order, t.store.getState().order).total).toBe(0);
    expect(t.counters.newEntities).toBe(list.length);
  });
  it('replace ersetzt nur die eigenen Möbel des Raums', async () => {
    const t = setup();
    await t.run('place', { ref: 'EntitySpec.box', zone: 'z2', at: [2.2, 2.4], scale: [0.3, 0.3, 0.3], name: 'Bleibt' });
    await t.run('layout', { zone: 'z2', template: 'bad', seed: 1 });
    const before = t.all().map((e) => e.id);
    expect((await t.run('layout', { zone: 'z2', template: 'bad', seed: 1 })).content).toContain('blieben stehen');
    const r = await t.run('layout', { zone: 'z2', template: 'bad', seed: 1, replace: true });
    expect(r.ok, r.content).toBe(true);
    expect(t.all().filter((e) => before.includes(e.id)).map((e) => e.name)).toEqual(['Bleibt']);
    expect(new Set(t.all().filter((e) => e.name === 'Duschwanne')).size).toBe(1);
  });
  it('geht vorhandenen Dingen aus dem Weg, auch gekrümmten', async () => {
    const t = setup();
    await t.run('add_lathe', { position: [13, FLOOR, 24.5], profile: [[0.6, 0], [0.6, 2.2]], name: 'Säule' });
    await t.run('add_entity', { ref: 'EntitySpec.box', position: [10.4, FLOOR + 0.5, 25], scale: [0.8, 1, 0.8] });
    const r = await t.run('layout', { zone: 'z1', template: 'wohnzimmer', seed: 3 });
    expect(r.ok, r.content).toBe(true);
    expect(r.content).not.toContain('überschneid');
    expect(findOverlaps(t.store.getState().entities, t.store.getState().order, t.store.getState().order).total).toBe(0);
  });
  it('führt ein Rezept mit den Raummaßen aus', async () => {
    const t = setup();
    const saved = await t.run('recipe_save', { name: 'Podest', description: 'd', params: [{ name: 'width' }, { name: 'depth' }, { name: 'x' }, { name: 'z' }, { name: 'floor_y' }, { name: 'farbe', default: '#aabbcc' }], steps: [{ tool: 'add_entity', input: { ref: 'EntitySpec.box', position: ['{{x}}', '{{floor_y}}', '{{z}}'], scale: ['{{width}}', 0.2, '{{depth}}'] } }] });
    expect(saved.ok, saved.content).toBe(true);
    const r = await t.run('layout', { zone: 'z1', template: 'recipe:Podest' });
    expect(r.ok, r.content).toBe(true);
    expect(t.all()[0].transform).toMatchObject({ pos: [12, FLOOR, 22.75], scale: [4, 0.2, 5.5] });
    expect((await t.run('layout', { zone: 'z1', template: 'recipe:Fehlt' })).ok).toBe(false);
    // Fehlgeschlagenes Rezept: die alte Einrichtung bleibt erhalten
    await t.run('recipe_save', { name: 'Kaputt', description: 'd', steps: [{ tool: 'add_entity', input: { ref: 'EntitySpec.box', position: [0, 0, 0] } }, { tool: 'update_entity', input: { id: 'gibtsnicht', name: 'x' } }] });
    await t.run('layout', { zone: 'z2', template: 'bad' });
    const before = t.all().map((e) => e.id).sort();
    const broken = await t.run('layout', { zone: 'z2', template: 'recipe:Kaputt', replace: true });
    expect(broken.ok).toBe(false);
    expect(broken.content).toContain('wiederhergestellt');
    expect(t.all().map((e) => e.id).sort()).toEqual(before);
  });
  it('bricht ein Rezept ab, das sich über layout selbst aufruft', async () => {
    const t = setup();
    await t.run('recipe_save', { name: 'Kreis', description: 'd', steps: [{ tool: 'layout', input: { zone: 'z1', template: 'recipe:Kreis' } }] });
    const r = await t.run('layout', { zone: 'z1', template: 'recipe:Kreis' });
    expect(r.ok).toBe(false);
    expect(t.counters.toolCalls).toBe(1);
  });
  it('setzt einen Bibliotheks-Baustein nach Namen in die Raummitte', async () => {
    const t = setup();
    const part = (id: string, x: number): EntitySpec => ({ id, ref: 'EntitySpec.box', transform: { pos: [x, 0.5, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1] } });
    const item = { id: 'lib1', name: 'Kasten', entities: [part('p1', 0), part('p2', 1)] };
    setLibrary({ get: async (id: string) => (id === 'lib1' ? item : undefined), list: async () => [item] } as unknown as LibraryApi);
    const r = await t.run('layout', { zone: 'z1', template: 'library:kasten' });
    expect(r.ok, r.content).toBe(true);
    const b = boxAll(t.all());
    expect([(b.min[0] + b.max[0]) / 2, b.min[1], (b.min[2] + b.max[2]) / 2].map((v) => Math.round(v * 1000) / 1000)).toEqual([12, FLOOR, 22.75]);
    expect((await t.run('place', { library: 'Kasten', zone: 'z1', wall: 'north' })).ok).toBe(true);
  });
  it('meldet falsche Angaben, ohne etwas zu bauen', async () => {
    const t = setup();
    for (const input of [{ zone: 'z1' }, { zone: 'x', template: 'bad' }, { zone: 'z1', template: 'schloss' }, { zone: 'z1', template: 'bad', options: { farbe: 1 } }, { zone: 'z1', template: 'bad', seed: 1.5 }, { zone: 'z1', template: 'bad', options: { style: 'rosa' } }, { zone: 'z1', template: 'library:x' }]) expect((await t.run('layout', input)).ok, JSON.stringify(input)).toBe(false);
    expect(t.all()).toHaveLength(0);
  });
});

describe('partEntity', () => {
  it('stellt Seitenteile hochkant: Umriss in z/y, Dicke in x', () => {
    const e = partEntity({ name: 'Wange', shape: { kind: 'profile', outline: [[-0.2, 0], [0.3, 0], [0.3, 0.7], [-0.2, 0.7]], height: 0.04 }, pos: [1, 0.1, 0] }, [0, 0, 0], 0);
    const { box } = entityBox(e);
    const near = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 3));
    near(box.min, [0.98, 0.1, -0.2]);
    near(box.max, [1.02, 0.8, 0.3]);
  });
});
