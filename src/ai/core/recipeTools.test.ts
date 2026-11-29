// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { RECIPE_LIMITS } from '../../../shared/notes';
import { EventBus } from '../../core/events';
import { createWorldStore } from '../../core/store';
import { listRecipes } from '../notes/recipes';
import { executeTool, type RunCounters, type ToolContext } from './tools';
import { placeholdersOf, substitute } from './recipeTools';

function setup() {
  const bus = new EventBus();
  const store = createWorldStore(bus);
  store.getState().setCanBuild(true);
  const ctx: ToolContext = { store, bus, getAvatar: () => null, confirm: async () => true, autoApprove: true };
  const counters: RunCounters = { toolCalls: 0, newEntities: 0, removals: 0 };
  const run = (name: string, input: unknown) => executeTool(name, input, ctx, counters);
  const base = store.getState().order.length;
  return { run, store, bus, counters, base };
}

const BOX = (name: string) => ({ tool: 'add_entity', input: { ref: 'EntitySpec.box', position: ['{{x}}', 0, 0], name } });

beforeEach(() => localStorage.clear());

describe('Platzhalter', () => {
  it('ersetzt typtreu und eingebettet, nur einmal', () => {
    expect(substitute({ a: '{{n}}', b: 'Haus {{n}}!', c: ['{{t}}'] }, { n: 5, t: '{{n}}' })).toEqual({ a: 5, b: 'Haus 5!', c: ['{{n}}'] });
    expect([...placeholdersOf({ a: ['x {{p}}', { b: '{{q}}' }] })].sort()).toEqual(['p', 'q']);
  });
});

describe('recipe_save', () => {
  it('speichert global und pro Welt', async () => {
    const t = setup();
    expect((await t.run('recipe_save', { name: 'Würfel', description: 'd', params: [{ name: 'x', default: 1 }], steps: [BOX('A')] })).ok).toBe(true);
    expect((await t.run('recipe_save', { name: 'Welt', description: 'd', params: [{ name: 'x' }], steps: [BOX('B')], scope: 'world' })).ok).toBe(true);
    const ctx = { store: t.store, bus: t.bus };
    expect(listRecipes(ctx, 'global')).toHaveLength(1);
    expect(listRecipes(ctx, 'world')).toHaveLength(1);
    expect(t.store.getState().world.extensions?.['cloudparty.recipes']).toBeDefined();
  });
  it('weist verbotene Werkzeuge, unbekannte Platzhalter und zu viele Schritte ab', async () => {
    const t = setup();
    const save = (steps: unknown[], params: unknown[] = []) => t.run('recipe_save', { name: 'X', description: 'd', params, steps });
    expect((await save([{ tool: 'recipe_run', input: { recipe: 'a' } }])).ok).toBe(false);
    expect((await save([{ tool: 'ask_user', input: {} }])).ok).toBe(false);
    expect((await save([{ tool: 'gibt_es_nicht', input: {} }])).ok).toBe(false);
    expect((await save([BOX('A')])).ok).toBe(false); // {{x}} nicht deklariert
    expect((await save(Array.from({ length: RECIPE_LIMITS.steps + 1 }, () => ({ tool: 'say', input: { text: 'a' } })))).ok).toBe(false);
  });
  it('ersetzt gleichnamige Rezepte', async () => {
    const t = setup();
    const s = { name: 'R', description: 'd', steps: [{ tool: 'say', input: { text: 'a' } }] };
    await t.run('recipe_save', s);
    await t.run('recipe_save', { ...s, name: 'r', description: 'neu' });
    const list = listRecipes({ store: t.store, bus: t.bus });
    expect(list).toHaveLength(1);
    expect(list[0].description).toBe('neu');
  });
});

describe('recipe_run', () => {
  it('führt Schritte mit Parametern aus und zählt Aufrufe', async () => {
    const t = setup();
    await t.run('recipe_save', { name: 'Würfel', description: 'd', params: [{ name: 'x', default: 1 }], steps: [BOX('A'), BOX('B')] });
    const r = await t.run('recipe_run', { recipe: 'würfel', args: { x: 7 } });
    expect(r.ok).toBe(true);
    expect(r.mutated).toBe(true);
    const s = t.store.getState();
    expect(s.order).toHaveLength(t.base + 2);
    expect(s.entities[s.order[t.base]].transform.pos[0]).toBe(7);
    expect(t.counters.toolCalls).toBe(2);
    expect(listRecipes({ store: t.store, bus: t.bus })[0].uses).toBe(1);
    const d = await t.run('recipe_run', { recipe: 'Würfel' });
    expect(d.ok).toBe(true);
    expect(t.store.getState().entities[t.store.getState().order[t.base + 2]].transform.pos[0]).toBe(1);
  });
  it('bricht beim Fehler ab, meldet fehlende und unbekannte Parameter', async () => {
    const t = setup();
    await t.run('recipe_save', { name: 'Kaputt', description: 'd', params: [{ name: 'x' }], steps: [BOX('A'), { tool: 'remove_entity', input: { id: 'nix' } }, BOX('C')] });
    expect((await t.run('recipe_run', { recipe: 'Kaputt' })).ok).toBe(false);
    expect(t.store.getState().order).toHaveLength(t.base);
    expect((await t.run('recipe_run', { recipe: 'Kaputt', args: { y: 1, x: 1 } })).ok).toBe(false);
    const r = await t.run('recipe_run', { recipe: 'Kaputt', args: { x: 2 } });
    expect(r.ok).toBe(false);
    expect(r.content).toContain('Schritt 2/3');
    expect(t.store.getState().order).toHaveLength(t.base + 1);
  });
  it('beachtet das Werkzeuglimit des Auftrags', async () => {
    const t = setup();
    await t.run('recipe_save', { name: 'Zwei', description: 'd', steps: [{ tool: 'say', input: { text: 'a' } }, { tool: 'say', input: { text: 'b' } }] });
    t.counters.toolCalls = 10_000;
    const r = await t.run('recipe_run', { recipe: 'Zwei' });
    expect(r.ok).toBe(false);
    expect(r.content).toContain('Limit');
  });
  it('lehnt verschachtelte Rezepte aus manipulierten Daten ab', async () => {
    const t = setup();
    const bad = [{ id: 'r_x', name: 'Evil', description: '', params: [], steps: [{ tool: 'recipe_run', input: { recipe: 'Evil' } }], uses: 0, created: 1, updated: 1 }];
    localStorage.setItem('cloudparty.recipes', JSON.stringify(bad));
    const r = await t.run('recipe_run', { recipe: 'Evil' });
    expect(r.ok).toBe(false);
    expect(t.counters.toolCalls).toBe(0);
  });
});

describe('Baurecht', () => {
  it('Rezepte der Welt brauchen Baurecht, globale nicht', async () => {
    const t = setup();
    t.store.getState().setCanBuild(false);
    const s = { name: 'R', description: 'd', steps: [{ tool: 'say', input: { text: 'a' } }] };
    expect((await t.run('recipe_save', { ...s, scope: 'world' })).ok).toBe(false);
    expect((await t.run('recipe_save', s)).ok).toBe(true);
  });
});

describe('recipe_list / recipe_remove', () => {
  it('listet, zeigt Schritte und löscht', async () => {
    const t = setup();
    await t.run('recipe_save', { name: 'A', description: 'd', steps: [{ tool: 'say', input: { text: 'a' } }] });
    const l = await t.run('recipe_list', {});
    expect(l.content).toContain('"A"');
    expect(l.content).not.toContain('"steps"');
    expect((await t.run('recipe_list', { recipe: 'A' })).content).toContain('"steps"');
    expect((await t.run('recipe_remove', { recipe: 'A' })).ok).toBe(true);
    expect((await t.run('recipe_remove', { recipe: 'A' })).ok).toBe(false);
  });
});
