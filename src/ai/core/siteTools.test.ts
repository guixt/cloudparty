import { describe, expect, it } from 'vitest';
import { SITE_EXTENSION_KEY, SITE_LIMITS } from '../../../shared/site';
import type { EntitySpec, Vec3 } from '../../../shared/types';
import { EventBus } from '../../core/events';
import { createWorldStore } from '../../core/store';
import { getSite } from '../../site/core/api';
import { yawQuat } from './buildGeometry';
import { executeTool, type RunCounters, type ToolContext } from './tools';

function setup() {
  const bus = new EventBus();
  const store = createWorldStore(bus);
  store.getState().setCanBuild(true);
  // Startobjekte der neuen Welt entfernen
  for (const id of [...store.getState().order]) store.getState().removeEntity(id);
  const ctx: ToolContext = { store, bus, getAvatar: () => null, confirm: async () => true };
  const counters: RunCounters = { toolCalls: 0, newEntities: 0, removals: 0 };
  let changed = 0;
  bus.on('site.changed', () => changed++);
  const run = (name: string, input: unknown = {}) => executeTool(name, input, ctx, counters);
  /** Quader mit Mitte im Grundriss und Unterkante auf y. */
  const box = (id: string, x: number, z: number, size: Vec3, extra: Partial<EntitySpec> & { y?: number; yaw?: number } = {}) => {
    const { y = 0, yaw = 0, ...rest } = extra;
    store.getState().addEntity({ id, ref: 'EntitySpec.box', name: id, transform: { pos: [x, y + size[1] / 2, z], rot: yawQuat(yaw), scale: size }, ...rest } as EntitySpec);
  };
  const add = (e: Partial<EntitySpec> & { id: string; ref: string }, pos: Vec3, yaw = 0) => store.getState().addEntity({ transform: { pos, rot: yawQuat(yaw), scale: [1, 1, 1] }, ...e } as EntitySpec);
  return { store, ctx, run, box, add, site: () => getSite(ctx), changes: () => changed };
}

/** Raum 4 × 5 m auf y = 0, Tür 1 m breit in der Südseite (z = 0) bei x = 2. */
const ROOM = {
  levels: [{ id: 'eg', name: 'Erdgeschoss', floorY: 0, height: 3 }],
  zones: [{ id: 'z1', name: 'Zimmer 1', level: 'eg', polygon: [[0, 0], [4, 0], [4, 5], [0, 5]], use: 'zimmer', doors: [{ at: [2, 0], width: 1 }] }],
};
async function room() {
  const t = setup();
  expect((await t.run('site_set', ROOM)).ok).toBe(true);
  return t;
}

describe('site_get', () => {
  it('meldet einen leeren Bauplan', async () => {
    const t = setup();
    expect((await t.run('site_get')).content).toContain('noch leer');
    expect((await t.run('site_get', { zone: 'x' })).ok).toBe(false);
  });

  it('liefert Flächen und Maße, gefiltert nach Geschoss oder Zone (id oder Name), als Daten', async () => {
    const t = await room();
    await t.run('site_set', { levels: [{ id: 'og', floorY: 3.3 }], zones: [{ id: 'z2', name: 'L-Raum', level: 'og', polygon: [[0, 0], [4, 0], [4, 2], [2, 2], [2, 4], [0, 4]] }], lines: [{ id: 'achse', level: 'eg', path: [[0, 0], [9, 0]] }], conventions: { praefix: 'HL_' } });
    const parse = (c: string) => JSON.parse(c.replace(/<\/?welt_daten>/g, ''));
    const all = await t.run('site_get');
    expect(all.content.startsWith('<welt_daten>')).toBe(true);
    expect(parse(all.content).zones).toHaveLength(2);
    const og = parse((await t.run('site_get', { level: 'og' })).content);
    expect(og.zones[0]).toMatchObject({ id: 'z2', flaeche_m2: 12, masse: [4, 4], ecke: [0, 0] });
    expect(og.lines).toEqual([]);
    expect(og.conventions).toEqual({ praefix: 'HL_' });
    const z = parse((await t.run('site_get', { zone: 'zimmer 1' })).content);
    expect(z.levels.map((l: { id: string }) => l.id)).toEqual(['eg']);
    expect(z.zones[0].flaeche_m2).toBe(20);
    expect((await t.run('site_get', { zone: 'gibtsnicht' })).content).toContain('Vorhanden: z1, z2');
    expect((await t.run('site_get', { zone: 'z1', level: 'og' })).ok).toBe(false);
  });
});

describe('site_set', () => {
  it('führt nach id zusammen: nur genannte Felder ändern sich', async () => {
    const t = await room();
    const r = await t.run('site_set', { zones: [{ id: 'z1', name: 'Suite' }], levels: [{ id: 'eg', height: 2.6 }] });
    expect(r.ok).toBe(true);
    // Kein Undo-Schritt: „Rückgängig“ darf nach dem Auftrag nicht den letzten Bauschritt treffen
    expect(r.mutated).toBe(false);
    expect(t.site().zones[0]).toMatchObject({ name: 'Suite', use: 'zimmer', doors: [{ at: [2, 0], width: 1 }] });
    expect(t.site().zones[0].polygon).toHaveLength(4);
    expect(t.site().levels[0]).toMatchObject({ name: 'Erdgeschoss', floorY: 0, height: 2.6 });
    expect(r.content).not.toContain('Hinweise');
    expect(t.changes()).toBe(2);
  });

  it('nennt abgelehnte Einträge mit Grund und speichert den Rest', async () => {
    const t = await room();
    const r = await t.run('site_set', {
      zones: [
        { id: 'gut', level: 'eg', polygon: [[5, 0], [7, 0], [7, 2], [5, 2], [5, 0]] },
        { id: 'ohne', level: 'keller', polygon: [[0, 0], [1, 0], [1, 1]] },
        { id: 'linie', level: 'eg', polygon: [[0, 0], [1, 0], [2, 0]] },
        { id: 'kaputt', level: 'eg', polygon: [[0, 0], [1, 'a'], [2, 0], [2, 2]] },
        { id: 'z1', polygon: [[0, 0], [1, 1]] },
        { id: 'schlechte id', level: 'eg' },
        { id: 'gut', name: 'doppelt' },
      ],
      openings: [{ id: 'auge', levels: ['eg'], center: [1, 1], size: [0, 1] }],
    });
    expect(r.ok).toBe(true);
    expect(t.site().zones.map((z) => z.id)).toEqual(['z1', 'gut']);
    expect(t.site().zones[1].polygon).toHaveLength(4);
    expect(t.site().zones[0].polygon).toHaveLength(4);
    for (const text of ['Abgelehnt (7)', '„keller“ gibt es nicht (vorhanden: eg)', 'polygon hat keine Fläche', 'Zone „kaputt“: polygon muss', 'der bisherige Eintrag bleibt', '„schlechte id“: id fehlt oder ist ungültig', 'doppelt', 'Öffnung „auge“: size']) expect(r.content).toContain(text);
  });

  it('schlägt fehl und speichert nichts, wenn alles abgelehnt wird', async () => {
    const t = setup();
    const r = await t.run('site_set', { zones: [{ id: 'z', level: 'eg', polygon: [[0, 0], [1, 0], [1, 1]] }] });
    expect(r.ok).toBe(false);
    expect(r.content).toContain('noch keine Geschosse');
    expect(t.changes()).toBe(0);
    expect(t.store.getState().world.extensions?.[SITE_EXTENSION_KEY]).toBeUndefined();
    expect((await t.run('site_set', {})).ok).toBe(false);
    expect((await t.run('site_set', { raeume: [] })).content).toContain('Unbekannte Angabe: raeume');
  });

  it('nennt Kürzungen, unbekannte Felder, sich kreuzende Umrisse und Türen abseits des Rands', async () => {
    const t = await room();
    const r = await t.run('site_set', { zones: [{ id: 'x', name: 'n'.repeat(SITE_LIMITS.name + 5), hoehe: 3, level: 'eg', polygon: [[0, 0], [4, 4], [4, 0], [0, 3]], doors: [{ at: [9, 9] }] }] });
    for (const text of ['name wurde gekürzt', 'ignoriert (hoehe)', 'kreuzt sich selbst', 'liegt nicht am Rand']) expect(r.content).toContain(text);
  });

  it('entfernt nach id, nennt mitgelöschte Zonen und verlangt bei doppelten ids die Art', async () => {
    const t = await room();
    await t.run('site_set', { zones: [{ id: 'eg', level: 'eg', polygon: [[0, 0], [1, 0], [1, 1]] }] });
    const both = await t.run('site_set', { remove: ['eg', 'fehlt'] });
    expect(both.ok).toBe(false);
    expect(both.content).toContain('„levels:eg“ oder „zones:eg“');
    expect((await t.run('site_set', { remove: ['zones:eg'] })).ok).toBe(true);
    expect(t.site().zones.map((z) => z.id)).toEqual(['z1']);
    await t.run('site_set', { lines: [{ id: 'innen', level: 'eg', path: [[0, 0], [4, 0]] }, { id: 'weg', path: [[0, 0], [9, 0]] }] });
    const r = await t.run('site_set', { remove: ['eg'] });
    expect(r.content).toContain('Mit Geschoss eg entfernt: Zone z1, Linie innen');
    expect(t.site().lines.map((l) => l.id)).toEqual(['weg']);
    expect(t.site().levels).toEqual([]);
  });

  it('nimmt die Pfad-Kurzform an, löscht freiwillige Felder mit null und pflegt Vereinbarungen', async () => {
    const t = await room();
    await t.run('site_set', { lines: [{ id: 'l', level: 'eg', path: [[0, 0], { p: [4, 0], bulge: 1 }, [4, 4]] }], conventions: { a: '1', b: '2' } });
    expect(t.site().lines[0].path).toEqual([{ p: [0, 0] }, { p: [4, 0], bulge: 1 }, { p: [4, 4] }]);
    const r = await t.run('site_set', { lines: [{ id: 'l', level: null }], zones: [{ id: 'z1', use: null }], conventions: { a: '' } });
    expect(r.content).not.toContain('Hinweise');
    expect(t.site().lines[0].level).toBeUndefined();
    expect(t.site().zones[0].use).toBeUndefined();
    expect(t.site().conventions).toEqual({ b: '2' });
  });

  it('braucht Baurecht', async () => {
    const t = setup();
    t.store.getState().setCanBuild(false);
    const r = await t.run('site_set', ROOM);
    expect(r.ok).toBe(false);
    expect(r.content).toContain('Baurecht');
    expect(t.site().levels).toEqual([]);
  });
});

describe('check_zone', () => {
  it('leerer Raum: alles frei, Tür so breit wie im Plan', async () => {
    const t = await room();
    const r = await t.run('check_zone', { zone: 'z1' });
    expect(r.ok).toBe(true);
    expect(r.content).toContain('Keine Auffälligkeiten');
    expect(r.content).toContain('20 m², belegt 0 m² (0 %), frei 20 m²');
    expect(r.content).toContain('frei, schmalste Stelle ca. 1 m');
  });

  it('misst die belegte Fläche; Boden, Decke, Teppich, Deckenlampe und Wände zählen nicht', async () => {
    const t = await room();
    t.box('Bett', 1, 4, [2, 0.6, 2]);
    t.box('Boden', 2, 2.5, [4.4, 0.2, 5.4], { y: -0.2 });
    t.box('Decke', 2, 2.5, [4.4, 0.2, 5.4], { y: 3 });
    t.box('Teppich', 2, 2, [2, 0.02, 2]);
    t.box('Pendelleuchte', 2, 2, [0.4, 0.4, 0.4], { y: 2.2 });
    t.box('Westwand', -0.1, 2.5, [0.2, 3, 5]);
    t.box('Nebenan', 6, 2, [1, 1, 1]);
    const r = await t.run('check_zone', { zone: 'Zimmer 1' });
    expect(r.content).toContain('belegt 4 m² (20 %), frei 16 m²; 2 Objekte');
    expect(r.content).toContain('„Bett“ (Bett): 2 × 0.6 × 2 m');
    expect(r.content).toContain('Keine Auffälligkeiten');
  });

  it.each([0, 0.03, 0.05, 0.08])('misst eine Engstelle von 0,7 m unabhängig von der Lage im Raster (%f)', async (o) => {
    const t = await room();
    // Zwei Schränke quer durch den Raum, dazwischen 0,7 m Lücke
    t.box('A', (1 + o) / 2, 2, [1 + o, 1, 0.5]);
    t.box('B', (1.7 + o + 4) / 2, 2, [4 - 1.7 - o, 1, 0.5]);
    const r = await t.run('check_zone', { zone: 'z1' });
    const width = Number(/ENG, schmalste Stelle ca\. ([\d.]+) m/.exec(r.content)?.[1]);
    expect(Math.abs(width - 0.7)).toBeLessThanOrEqual(0.05);
    expect(r.content).toMatch(/durch „A“ \(A\), „B“ \(B\) \(verlangt 0\.8 m\)/);
    expect((await t.run('check_zone', { zone: 'z1', min_passage: 0.6 })).content).toContain('Keine Auffälligkeiten');
  });

  it('meldet blockierte Türen mit dem Objekt davor; ein Türblatt in der Öffnung stört nicht', async () => {
    const t = await room();
    t.box('Türblatt', 2, -0.05, [1, 2, 0.05]);
    expect((await t.run('check_zone', { zone: 'z1' })).content).toContain('Keine Auffälligkeiten');
    t.box('Schrank', 2, 0.35, [1.6, 2, 0.6]);
    const r = await t.run('check_zone', { zone: 'z1' });
    expect(r.content).toContain('BLOCKIERT');
    expect(r.content).toContain('„Schrank“');
  });

  it('erkennt eine Wand, die durch die Tür läuft, und einen Riegel quer durch den Raum', async () => {
    const t = await room();
    t.box('Südwand', 2, -0.1, [4.4, 3, 0.2]);
    expect((await t.run('check_zone', { zone: 'z1' })).content).toMatch(/BLOCKIERT.*„Südwand“/);
    const f = await room();
    f.box('Wand Füllung', 2, -0.1, [1, 2, 0.2]);
    expect((await f.run('check_zone', { zone: 'z1' })).content).toMatch(/BLOCKIERT.*„Wand Füllung“/);
    const u = await room();
    u.box('Riegel', 2, 1.5, [4, 1, 0.04]);
    const r = await u.run('check_zone', { zone: 'z1' });
    expect(r.content).toContain('Tür bei [2, 0] (1 m): BLOCKIERT');
  });

  it('zählt Möbel-Bausteine bei Fläche und Überschneidungen und blendet gewollte aus', async () => {
    const t = await room();
    t.add({ id: 'tisch', ref: 'EntitySpec.table', name: 'Esstisch' }, [2, 0, 3], 90);
    t.add({ id: 'stuhl', ref: 'EntitySpec.chair', name: 'Stuhl' }, [2, 0, 3.6]);
    const r = await t.run('check_zone', { zone: 'z1' });
    expect(r.content).toContain('„Esstisch“ (tisch): 0.9 × 0.79 × 1.6 m');
    expect(r.content).toContain('Überschneidungen (1)');
    expect(r.content).toMatch(/„Stuhl“ \(stuhl\) ↔ „Esstisch“ \(tisch\)/);
    await t.run('check_overlaps', { mark_intended: [['tisch', 'stuhl']] });
    expect((await t.run('check_zone', { zone: 'z1' })).content).not.toContain('Überschneidungen (');
  });

  it('meldet hinausragende Möbel, Überschneidungen mit Wänden und hereinragende Wände', async () => {
    const t = await room();
    t.box('Westwand', -0.1, 2.5, [0.2, 3, 5]);
    t.box('Regal', 0.2, 4, [1, 2, 0.4]);
    t.box('Ostwand', 4, 2.5, [0.4, 3, 5]);
    const r = await t.run('check_zone', { zone: 'z1' });
    expect(r.content).toMatch(/Überschneidungen \(1\):\n- „Regal“ \(Regal\) ↔ „Westwand“/);
    expect(r.content).toMatch(/Ragt aus der Zone \(1\):\n- „Regal“ \(Regal\): 0\.3 m/);
    expect(r.content).toMatch(/Ragt von außen herein \(1.*\n- „Ostwand“ \(Ostwand\): 1 m²/);
  });

  it('rechnet gedrehte Quader genau und fasst Gruppen zusammen', async () => {
    const t = await room();
    t.box('Schräg', 2, 2.5, [2, 1, 0.5], { yaw: 45, group: 'g', groupName: 'Sitzecke' });
    t.box('Teil2', 3.5, 4.5, [0.5, 1, 0.5], { group: 'g', groupName: 'Sitzecke' });
    const r = await t.run('check_zone', { zone: 'z1' });
    expect(r.content).toContain('1 Objekt/Gruppen');
    expect(r.content).toContain('Gruppe „Sitzecke“ (g), 2 Teile');
    const area = Number(/belegt ([\d.]+) m²/.exec(r.content)?.[1]);
    expect(Math.abs(area - 1.25)).toBeLessThan(0.07);
  });

  it('nimmt gekrümmte Wände über ihr Netz: der runde Raum bleibt frei, die Säule darin ist belegt', async () => {
    const t = setup();
    const ring = Array.from({ length: 24 }, (_, i) => [3 * Math.cos((i * Math.PI) / 12), 3 * Math.sin((i * Math.PI) / 12)]);
    await t.run('site_set', { levels: [{ id: 'eg', floorY: 0 }], zones: [{ id: 'rund', level: 'eg', polygon: ring, doors: [{ at: [3, 0], width: 1 }] }] });
    // Drehkörper-Wand, Öffnung bei +X ausgeschnitten
    t.add({ id: 'wand', ref: 'EntitySpec.freeform', name: 'Rundwand', state: { kind: 'lathe', profile: [[3.05, 0], [3.25, 0], [3.25, 3], [3.05, 3], [3.05, 0]], cuts: [{ shape: 'box', pos: [3.1, 1.05, 0], size: [1, 2.2, 1.4] }] } }, [0, 0, 0]);
    t.add({ id: 'saeule', ref: 'EntitySpec.freeform', name: 'Säule', state: { kind: 'lathe', profile: [[0, 0], [0.5, 0], [0.5, 3], [0, 3]] } }, [0, 0, 0]);
    const r = await t.run('check_zone', { zone: 'rund' });
    const occupied = Number(/belegt ([\d.]+) m²/.exec(r.content)?.[1]);
    expect(Math.abs(occupied - Math.PI * 0.25)).toBeLessThan(0.12);
    expect(r.content).toContain('1 Objekt/Gruppen');
    expect(r.content).toContain('Keine Auffälligkeiten');
  });

  it('prüft ein ganzes Geschoss, Zonen mit Befund zuerst, andere Geschosse zählen nicht', async () => {
    const t = await room();
    await t.run('site_set', { levels: [{ id: 'og', floorY: 3.2, height: 2.8 }], zones: [{ id: 'z2', level: 'eg', polygon: [[4.2, 0], [8, 0], [8, 5], [4.2, 5]], doors: [{ at: [6, 0] }] }, { id: 'o1', level: 'og', polygon: [[0, 0], [4, 0], [4, 5], [0, 5]] }] });
    t.box('Kiste', 6, 0.5, [2, 1, 0.9]);
    t.box('Oben', 1, 1, [1, 1, 1], { y: 3.2 });
    const r = await t.run('check_zone', { level: 'eg' });
    expect(r.content.indexOf('(z2)')).toBeLessThan(r.content.indexOf('(z1'));
    expect(r.content).not.toContain('(o1)');
    expect(r.content).toContain('Zimmer 1“ (z1, zimmer): 20 m², belegt 0 m²');
    const og = await t.run('check_zone', { zone: 'o1' });
    expect(og.content).toContain('„Oben“');
    expect(og.content).toContain('Keine Türen im Bauplan');
  });

  it('verlangt genau eine Angabe und gültige Grenzen', async () => {
    const t = await room();
    expect((await t.run('check_zone')).content).toContain('Zonen: z1');
    expect((await t.run('check_zone', { zone: 'z1', level: 'eg' })).ok).toBe(false);
    expect((await t.run('check_zone', { zone: 'z1', min_passage: 9 })).ok).toBe(false);
    await t.run('site_set', { levels: [{ id: 'leer', floorY: 9 }] });
    expect((await t.run('check_zone', { level: 'leer' })).content).toContain('keine Zonen');
  });

  it('bleibt bei einem großen Raum mit vielen Möbeln schnell', async () => {
    const t = setup();
    await t.run('site_set', { levels: [{ id: 'eg', floorY: 0 }], zones: [{ id: 'saal', level: 'eg', polygon: [[0, 0], [40, 0], [40, 30], [0, 30]], doors: [{ at: [20, 0], width: 2 }] }] });
    for (let i = 0; i < 300; i++) t.box(`t${i}`, 1.5 + (i % 20) * 1.95, 2 + Math.floor(i / 20) * 1.9, [0.8, 0.75, 0.8]);
    const start = performance.now();
    const r = await t.run('check_zone', { zone: 'saal' });
    expect(r.content).toContain('Keine Auffälligkeiten');
    expect(performance.now() - start).toBeLessThan(5000);
  });
});

describe('Fenster im Bauplan', () => {
  it('erkennt Fenster aus add_wall, meldet Verdecktes und warnt bei place', async () => {
    const t = await room();
    const wall = await t.run('add_wall', { from: [0, 5.1], to: [4, 5.1], height: 3, thickness: 0.2, name: 'Nordwand', openings: [{ at: 1, width: 2, height: 1.4, sill: 0.9 }] });
    expect(wall.ok, wall.content).toBe(true);
    expect((await t.run('site_get', { zone: 'z1' })).content).toContain('"windows":[{"at":[2,5]');
    expect((await t.run('check_zone', { zone: 'z1' })).content).not.toContain('Fenster verdeckt');
    t.box('Schrank', 2, 4.7, [1, 2.2, 0.6]);
    const r = await t.run('check_zone', { zone: 'z1' });
    expect(r.content).toContain('Fenster verdeckt (1)');
    expect(r.content).toContain('„Schrank“');
    expect((await t.run('place', { ref: 'EntitySpec.box', zone: 'z1', wall: 'south', scale: [0.8, 0.6, 0.06], lift: 1.3 })).content).toContain('verdeckt ein Fenster');
    // Erkannte Fenster werden nicht mitgespeichert.
    await t.run('site_set', { zones: [{ id: 'z1', use: 'büro' }] });
    expect(t.site().zones[0].windows).toBeUndefined();
  });
  it('nimmt eigene Fenster an und lehnt Unbrauchbares ab', async () => {
    const t = await room();
    expect((await t.run('site_set', { zones: [{ id: 'z1', windows: [{ at: [0, 2], width: 1 }] }] })).ok).toBe(true);
    expect(t.site().zones[0].windows).toEqual([{ at: [0, 2], width: 1, sill: 0.9, height: 1.3 }]);
    expect((await t.run('site_set', { zones: [{ id: 'z1', windows: [{ width: 1 }] }] })).ok).toBe(false);
    expect((await t.run('site_set', { zones: [{ id: 'z1', windows: [{ at: [2, 2.5] }] }] })).content).toContain('Fenster bei');
  });
});
