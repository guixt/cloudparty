import { describe, expect, it } from 'vitest';
import { EventBus } from '../../core/events';
import { createWorldStore } from '../../core/store';
import { createEntityFromPrefab } from '../../world/entities/prefabs';
import type { Vec3 } from '../../../shared/types';
import { executeTool, type RunCounters } from './tools';
import { DATA_CLOSE, DATA_OPEN, boundsMatch } from './summary';

function setup() {
  const bus = new EventBus();
  const store = createWorldStore(bus);
  // Startwelt leeren, damit nur die Testobjekte zählen
  for (const id of [...store.getState().order]) store.getState().removeEntity(id, { source: 'local' });
  const add = (id: string, pos: Vec3, group?: string) => {
    const e = createEntityFromPrefab('EntitySpec.box', pos);
    e.id = id;
    e.name = id;
    if (group) {
      e.group = group;
      e.groupName = 'Turm';
    }
    store.getState().addEntity(e, { source: 'local' });
  };
  const ctx = { store, bus, getAvatar: () => null, confirm: async () => true, autoApprove: true };
  const counters = (): RunCounters => ({ toolCalls: 0, newEntities: 0, removals: 0 });
  return { store, ctx, add, counters };
}
const data = (content: string) => JSON.parse(content.slice(content.indexOf(DATA_OPEN) + DATA_OPEN.length, content.lastIndexOf(DATA_CLOSE)));

describe('get_world räumlich, Paging und Zusammenfassung', () => {
  it('boundsMatch: Quader, Höhenbereich und Kreis', () => {
    expect(boundsMatch([0, 0, 0], [1, 1, 1], { bbox: { min: [0.5, 0.5, 0.5], max: [2, 2, 2] } })).toBe(true);
    expect(boundsMatch([0, 0, 0], [1, 1, 1], { bbox: { min: [2, 0, 0], max: [3, 1, 1] } })).toBe(false);
    expect(boundsMatch([0, 3, 0], [1, 4, 1], { yRange: [0, 2.9] })).toBe(false);
    expect(boundsMatch([10, 0, 0], [11, 1, 1], { radius: 5 })).toBe(false);
    expect(boundsMatch([10, 0, 0], [11, 1, 1], { radius: 5, center: [8, 0, 0] })).toBe(true);
  });

  it('filtert nach bbox, y_range und radius ohne Katalog', async () => {
    const s = setup();
    s.add('unten', [0, 0.5, 0]);
    s.add('oben', [0, 5.5, 0]);
    s.add('weit', [30, 0.5, 0]);
    const ids = async (input: Record<string, unknown>) => {
      const r = await executeTool('get_world', input, s.ctx, s.counters());
      expect(r.ok, r.content).toBe(true);
      const d = data(r.content);
      expect(d.katalog).toBeUndefined();
      return (d.objekte as { id: string }[]).map((o) => o.id);
    };
    expect(await ids({ y_range: [4, 7] })).toEqual(['oben']);
    expect(await ids({ bbox: [[-2, -1, -2], [2, 2, 2]] })).toEqual(['unten']);
    expect(await ids({ radius: 3, center: [30, 0, 0] })).toEqual(['weit']);
    expect(await ids({ radius: 3 })).toEqual(['unten', 'oben']);
    const bad = await executeTool('get_world', { center: [0, 0, 0] }, s.ctx, s.counters());
    expect(bad.ok).toBe(false);
  });

  it('blättert mit limit und cursor', async () => {
    const s = setup();
    for (let i = 0; i < 5; i++) s.add(`o${i}`, [i * 2, 0.5, 0]);
    const r1 = data((await executeTool('get_world', { limit: 2 }, s.ctx, s.counters())).content);
    expect(r1.objekte.map((o: { id: string }) => o.id)).toEqual(['o0', 'o1']);
    expect(r1.naechster_cursor).toBe('2');
    const r2 = data((await executeTool('get_world', { limit: 2, cursor: r1.naechster_cursor }, s.ctx, s.counters())).content);
    expect(r2.objekte.map((o: { id: string }) => o.id)).toEqual(['o2', 'o3']);
    const r3 = data((await executeTool('get_world', { limit: 2, cursor: '4' }, s.ctx, s.counters())).content);
    expect(r3.objekte.map((o: { id: string }) => o.id)).toEqual(['o4']);
    expect(r3.naechster_cursor).toBeUndefined();
    expect((await executeTool('get_world', { cursor: 'abc' }, s.ctx, s.counters())).ok).toBe(false);
  });

  it('summary: true liefert nur Zähler und Rahmen', async () => {
    const s = setup();
    s.add('a', [0, 0.5, 0], 'g1');
    s.add('b', [0, 1.5, 0], 'g1');
    s.add('c', [5, 0.5, 0]);
    const d = data((await executeTool('get_world', { summary: true }, s.ctx, s.counters())).content);
    expect(d.objekte).toBeUndefined();
    expect(d.zusammenfassung.anzahl).toBe(3);
    expect(d.zusammenfassung.lose_objekte).toBe(1);
    expect(d.zusammenfassung.je_ref).toEqual({ box: 3 });
    expect(d.zusammenfassung.gruppen).toEqual([{ gruppe: 'g1', gruppenname: 'Turm', anzahl: 2 }]);
    expect(d.zusammenfassung.rahmen.max[0]).toBeCloseTo(5.5);
    const near = data((await executeTool('get_world', { summary: true, radius: 1 }, s.ctx, s.counters())).content);
    expect(near.zusammenfassung.anzahl).toBe(2);
  });

  it('ungefilterter Aufruf bleibt wie bisher (mit Katalog)', async () => {
    const s = setup();
    s.add('a', [0, 0.5, 0]);
    const d = data((await executeTool('get_world', {}, s.ctx, s.counters())).content);
    expect(d.katalog).toBeDefined();
    expect(d.objekte).toHaveLength(1);
  });
});

describe('quiet bei verändernden Werkzeugen', () => {
  it('unterdrückt die Überschneidungs-Hinweise und wird nicht an den Handler gereicht', async () => {
    const s = setup();
    s.add('fest', [0, 0.5, 0]);
    const loud = await executeTool('add_entity', { ref: 'EntitySpec.box', position: [0.2, 0.5, 0] }, s.ctx, s.counters());
    expect(loud.content).toContain('Überschneidung');
    const input = { ref: 'EntitySpec.box', position: [-0.2, 0.5, 0], quiet: true };
    const silent = await executeTool('add_entity', input, s.ctx, s.counters());
    expect(silent.ok).toBe(true);
    expect(silent.content).not.toContain('Überschneidung');
    expect(input.quiet).toBe(true);
    expect((await executeTool('add_entity', { ref: 'EntitySpec.box', position: [0, 0.5, 0], quiet: 'ja' }, s.ctx, s.counters())).ok).toBe(false);
  });
});

describe('get_world: Freiformen im Bereich', () => {
  it('findet eine Freiform über ihre echte Hülle, nicht über die Skalierung', async () => {
    const { store, ctx, counters } = setup();
    const e = createEntityFromPrefab('EntitySpec.freeform', [0, 0, 0]);
    e.id = 'w1';
    e.state = { kind: 'sweep', path: [{ p: [0, 10] }, { p: [0, 20] }], height: 0.05, thickness: 2 };
    store.getState().addEntity(e, { source: 'local' });
    const r = await executeTool('get_world', { bbox: [[-5, -1, 15], [5, 1, 16]] }, ctx, counters());
    expect(data(r.content).im_bereich).toBe(1);
  });
});
