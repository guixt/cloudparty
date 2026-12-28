// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { EventBus } from '../../core/events';
import { createWorldStore } from '../../core/store';
import { executeTool, type RunCounters, type ToolContext } from './tools';
import { fillPlaceholders, refsOf } from './batchTools';

function setup() {
  const bus = new EventBus();
  const store = createWorldStore(bus);
  store.getState().setCanBuild(true);
  const ctx: ToolContext = { store, bus, getAvatar: () => null, confirm: async () => true, autoApprove: true };
  const counters: RunCounters = { toolCalls: 0, newEntities: 0, removals: 0 };
  const run = (name: string, input: unknown) => executeTool(name, input, ctx, counters);
  return { run, store, counters };
}

const box = (x: number, name: string) => ({ tool: 'add_entity', input: { ref: 'EntitySpec.box', position: [x, 0.5, 0], name } });

describe('batch', () => {
  it('führt Schritte aus, zählt sie und meldet je Schritt eine Zeile', async () => {
    const t = setup();
    const base = t.store.getState().order.length;
    const r = await t.run('batch', { ops: [box(5, 'A'), box(8, 'B')] });
    expect(r.ok).toBe(true);
    expect(r.mutated).toBe(true);
    expect(t.store.getState().order.length).toBe(base + 2);
    expect(t.counters.toolCalls).toBe(2);
    expect(t.counters.newEntities).toBe(2);
    expect(r.content).toMatch(/1\. add_entity: .*\[id=/);
    expect(r.content).toMatch(/2\. add_entity/);
  });

  it('hängt die gebündelte Prüfung nur einmal an', async () => {
    const t = setup();
    const r = await t.run('batch', { ops: [box(5, 'A'), box(5, 'B'), box(5.2, 'C')] });
    expect(r.ok).toBe(true);
    expect(r.content.match(/Überschneid/g)?.length ?? 0).toBeGreaterThan(0);
    // Die Schrittzeilen selbst enthalten keine Hinweise (quiet).
    const stepLines = r.content.split('\n').filter((l) => /^\d+\. /.test(l));
    for (const l of stepLines) expect(l).not.toMatch(/Überschneid/);
  });

  it('nimmt bei atomic alles zurück und nennt den Schritt', async () => {
    const t = setup();
    const target = t.store.getState().order[0];
    const before = t.store.getState();
    const r = await t.run('batch', {
      ops: [box(5, 'A'), { tool: 'update_entity', input: { id: target, name: 'Umbenannt' } }, { tool: 'remove_entity', input: { id: target } }, { tool: 'add_entity', input: { ref: 'gibtsnicht', position: [0, 0, 0] } }],
    });
    expect(r.ok).toBe(false);
    expect(r.content).toMatch(/Schritt 4\. add_entity fehlgeschlagen: Unbekannter ref/);
    expect(r.content).toMatch(/zurückgenommen/);
    const after = t.store.getState();
    expect(after.order).toEqual(before.order);
    expect(after.entities[target]).toEqual(before.entities[target]);
    expect(Object.keys(after.entities).sort()).toEqual(Object.keys(before.entities).sort());
    expect(t.counters.newEntities).toBe(0);
  });

  it('macht bei atomic:false weiter', async () => {
    const t = setup();
    const base = t.store.getState().order.length;
    const r = await t.run('batch', { atomic: false, ops: [box(5, 'A'), { tool: 'add_entity', input: { ref: 'x', position: [0, 0, 0] } }, box(9, 'C')] });
    expect(r.ok).toBe(true);
    expect(r.content).toMatch(/2\. add_entity: FEHLER/);
    expect(t.store.getState().order.length).toBe(base + 2);
  });

  it('setzt $N.id aus früheren Schritten ein', async () => {
    const t = setup();
    const r = await t.run('batch', { ops: [box(5, 'A'), { tool: 'update_entity', input: { id: '$1.id', name: 'Neu' } }] });
    expect(r.ok).toBe(true);
    const s = t.store.getState();
    const last = s.entities[s.order[s.order.length - 1]];
    expect(last.name).toBe('Neu');
  });

  it('lehnt verbotene Werkzeuge und zu viele Schritte vorab ab', async () => {
    const t = setup();
    for (const tool of ['batch', 'recipe_run', 'ask_user', 'plan_create', 'note_add', 'tool_wish']) {
      const r = await t.run('batch', { ops: [box(5, 'A'), { tool, input: {} }] });
      expect(r.ok, tool).toBe(false);
      expect(r.content).toMatch(/nicht erlaubt/);
    }
    const many = await t.run('batch', { ops: Array.from({ length: 51 }, (_, i) => box(i, 'X')) });
    expect(many.ok).toBe(false);
    expect(t.counters.toolCalls).toBe(0);
  });
});

describe('Platzhalter', () => {
  it('ersetzt typtreu und eingebettet, nur frühere Schritte', () => {
    const refs = [{ id: 'a1', group: 'g1' }, null];
    expect(fillPlaceholders({ id: '$1.id', t: ['in $1.group'] }, refs, 3)).toEqual({ id: 'a1', t: ['in g1'] });
    expect(() => fillPlaceholders('$2.id', refs, 3)).toThrow(/fehlgeschlagen/);
    expect(() => fillPlaceholders('$3.id', refs, 3)).toThrow(/frühere/);
  });
  it('liest ids aus Ergebnissen', () => {
    expect(refsOf('Wand angelegt: group="g", 3 Teile, ids: a, b, c.', [])).toEqual({ id: 'a', group: 'g' });
    expect(refsOf('Objekt angelegt, id="x".', [])).toEqual({ id: 'x' });
    expect(refsOf('nichts', ['n1'])).toEqual({ id: 'n1' });
  });
});

describe('Urheber bei fehlgeschlagenen Werkzeugen', () => {
  it('teils ausgeführt: die KI bleibt Urheber, nicht der Nutzer', async () => {
    const t = setup();
    const target = t.store.getState().order[0];
    const r = await t.run('batch', { atomic: false, ops: [box(5, 'A'), { tool: 'update_entity', input: { id: target, name: 'Um' } }, { tool: 'add_entity', input: { ref: 'gibtsnicht', position: [0, 0, 0] } }] });
    expect(r.content).toMatch(/Unbekannter ref/);
    const s = t.store.getState();
    expect(s.entities[target].meta?.by).toBe('ki-app');
    expect(Object.values(s.entities).find((e) => e.name === 'A')?.meta?.by).toBe('ki-app');
  });

  it('Handler wirft nach einem Teil der Arbeit: trotzdem gestempelt', async () => {
    const t = setup();
    const add = t.store.getState().addEntity;
    let n = 0;
    t.store.setState({
      addEntity: (e, o) => {
        if (++n > 1) throw new Error('Abbruch');
        add(e, o);
      },
    });
    const known = new Set(t.store.getState().order);
    const r = await t.run('add_wall', { from: [20, 0], to: [24, 0], height: 3, openings: [{ at: 2, width: 1, height: 2 }] });
    expect(r.ok).toBe(false);
    const fresh = t.store.getState().order.filter((id) => !known.has(id));
    expect(fresh).toHaveLength(1);
    expect(t.store.getState().entities[fresh[0]].meta?.by).toBe('ki-app');
  });

  it('zurückgenommener batch lässt den Urheber des Nutzers stehen', async () => {
    const t = setup();
    const target = t.store.getState().order[0];
    t.store.getState().updateEntity(target, { name: 'von Hand' });
    const before = t.store.getState().entities[target];
    expect(before.meta?.by).toBe('nutzer');
    await t.run('batch', { ops: [{ tool: 'update_entity', input: { id: target, name: 'Um' } }, { tool: 'add_entity', input: { ref: 'gibtsnicht', position: [0, 0, 0] } }] });
    expect(t.store.getState().entities[target]).toEqual(before);
  });
});
