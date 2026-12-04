import { describe, expect, it } from 'vitest';
import { EventBus } from '../../core/events';
import { createWorldStore } from '../../core/store';
import { executeTool, type RunCounters, type ToolContext } from './tools';
import { INTENDED_KEY, categoryOf, pairCategory, readIntended } from './overlap';
import type { EntitySpec, Vec3 } from '../../../shared/types';

function box(id: string, name: string, pos: Vec3, scale: Vec3 = [1, 1, 1]): EntitySpec {
  return { id, ref: 'EntitySpec.box', name, transform: { pos, rot: [0, 0, 0, 1], scale } } as EntitySpec;
}

function setup() {
  const bus = new EventBus();
  const store = createWorldStore(bus);
  store.getState().setCanBuild(true);
  const ctx: ToolContext = { store, bus, getAvatar: () => null, confirm: async () => true };
  const counters: RunCounters = { toolCalls: 0, newEntities: 0, removals: 0 };
  const s = store.getState();
  // Tisch steckt tief in der Bodenplatte; Balken flacher in der Wand; Baum und Fels weit weg.
  s.addEntity(box('platte', 'Bodenplatte', [0, 0.5, 0], [4, 1, 4]));
  s.addEntity(box('tisch', 'Tisch', [0, 1.0, 0], [1, 1, 1]));
  s.addEntity(box('wand', 'Wand Nord', [20, 1, 0], [4, 2, 0.6]));
  s.addEntity(box('balken', 'Balken', [20, 1, 0.5], [1, 1, 1]));
  s.addEntity(box('baum', 'Baum', [40, 1, 0], [1, 2, 1]));
  s.addEntity(box('fels', 'Fels', [40.5, 1, 0], [1, 2, 1]));
  return { store, run: (name: string, input: unknown) => executeTool(name, input, ctx, counters) };
}

describe('check_overlaps: Filter, Ausnahmen, JSON', () => {
  it('Kategorien grob aus Namen', () => {
    expect(categoryOf(box('a', 'Wand Süd', [0, 0, 0]))).toBe('Struktur');
    expect(categoryOf(box('a', 'Esstisch', [0, 0, 0]))).toBe('Möbel');
    expect(categoryOf(box('a', 'Kleiner Baum', [0, 0, 0]))).toBe('Natur');
    expect(categoryOf(box('a', 'Ding', [0, 0, 0]))).toBe('Sonstiges');
    const ents = { a: box('a', 'Tisch', [0, 0, 0]), b: box('b', 'Boden', [0, 0, 0]) };
    expect(pairCategory(ents, { a: 'a', b: 'b' })).toBe('Struktur ↔ Möbel');
  });

  it('ohne Filter alle Paare, nach Kategorie gegliedert', async () => {
    const t = setup();
    const r = await t.run('check_overlaps', {});
    expect(r.content).toContain('3 Paare');
    expect(r.content).toContain('[Struktur ↔ Möbel]');
    expect(r.content).toContain('[Natur]');
    expect(r.mutated).toBe(false);
  });

  it('ids, bbox, min_depth und limit filtern', async () => {
    const t = setup();
    const byIds = await t.run('check_overlaps', { ids: ['tisch'] });
    expect(byIds.content).toContain('1 Paar');
    expect(byIds.content).toContain('Tisch');
    expect(byIds.content).not.toContain('Baum');
    const inBox = await t.run('check_overlaps', { bbox: [[35, -1, -5], [45, 5, 5]] });
    expect(inBox.content).toContain('Fels');
    expect(inBox.content).not.toContain('Tisch');
    const deep = await t.run('check_overlaps', { min_depth: 0.4 });
    expect(deep.content).toContain('Tisch');
    expect(deep.content).not.toContain('Balken');
    const limited = await t.run('check_overlaps', { limit: 1 });
    expect(limited.content).toContain('… und 2 weitere');
  });

  it('JSON liefert die vollständige Liste', async () => {
    const t = setup();
    const r = await t.run('check_overlaps', { format: 'json', limit: 1 });
    const json = JSON.parse(r.content.slice(r.content.indexOf('{'), r.content.lastIndexOf('}') + 1));
    expect(json.total).toBe(3);
    expect(json.overlaps).toHaveLength(3);
    const row = json.overlaps.find((o: { a: string; b: string }) => [o.a, o.b].includes('tisch'));
    expect(row).toMatchObject({ category: 'Struktur ↔ Möbel', axis: 'y' });
    expect(row.depth).toBeGreaterThan(0.2);
    expect(json.by_category.Natur).toBe(1);
  });

  it('mark_intended und intended_ids blenden dauerhaft aus', async () => {
    const t = setup();
    const m = await t.run('check_overlaps', { mark_intended: [['tisch', 'Bodenplatte']], intended_ids: ['baum'] });
    expect(m.mutated).toBe(true);
    expect(m.content).toContain('2 gewollte Einträge gespeichert');
    expect(m.content).toContain('1 Paar');
    expect(m.content).toContain('2 gewollte ausgeblendet');
    expect(readIntended(t.store.getState().world.extensions?.[INTENDED_KEY])).toEqual({ pairs: ['platte|tisch'], ids: ['baum'] });
    const again = await t.run('check_overlaps', { ids: ['tisch'] });
    expect(again.content).toContain('Keine Überschneidungen gefunden (1 gewollte ausgeblendet)');
    expect((await t.run('check_overlaps', { mark_intended: [['tisch']] })).ok).toBe(false);
  });

  it('mark_intended mit Gruppen-ids gilt für alle Mitglieder', async () => {
    const t = setup();
    const s = t.store.getState();
    s.addEntity({ ...box('s1', 'Spindel 1', [60, 1, 0]), group: 'grp_sp', groupName: 'Spindel' } as EntitySpec);
    s.addEntity({ ...box('s2', 'Spindel 2', [60, 3, 0]), group: 'grp_sp', groupName: 'Spindel' } as EntitySpec);
    s.addEntity(box('st1', 'Stufe 1', [60.3, 1, 0], [1, 0.5, 1]));
    s.addEntity(box('st2', 'Stufe 2', [60.3, 3, 0], [1, 0.5, 1]));
    expect((await t.run('check_overlaps', { group: 'grp_sp' })).content).toContain('2 Paare');
    await t.run('check_overlaps', { mark_intended: [['grp_sp', 'st1'], ['Spindel', 'st2']] });
    expect((await t.run('check_overlaps', { group: 'grp_sp' })).content).toContain('Keine Überschneidungen gefunden (2 gewollte ausgeblendet)');
  });

  it('ungültige Eingaben werden abgewiesen', async () => {
    const t = setup();
    expect((await t.run('check_overlaps', { format: 'xml' })).ok).toBe(false);
    expect((await t.run('check_overlaps', { bbox: [[0, 0, 0]] })).ok).toBe(false);
  });
});
