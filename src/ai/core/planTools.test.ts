import { describe, expect, it } from 'vitest';
import { EventBus } from '../../core/events';
import { createWorldStore } from '../../core/store';
import { listPlans } from '../../plan/core/api';
import { emptySite } from '../../../shared/site';
import { saveSite } from '../../site/core/api';
import { isQueueable, isRunnable, runOrder } from '../../../shared/plan';
import { buildSystemPrompt } from './prompt';
import { executeTool, type RunCounters, type ToolContext } from './tools';

function setup(canBuild = true) {
  const bus = new EventBus();
  const store = createWorldStore(bus);
  store.getState().setCanBuild(canBuild);
  const opened: (string | undefined)[] = [];
  bus.on('ui.openPlan', ({ planId }) => opened.push(planId));
  const ctx: ToolContext = { store, bus, getAvatar: () => null, confirm: async () => true };
  const counters: RunCounters = { toolCalls: 0, newEntities: 0, removals: 0 };
  const run = (name: string, input: unknown) => executeTool(name, input, ctx, counters);
  return { store, bus, ctx, run, opened };
}

const house = {
  title: 'Haus',
  nodes: [
    { id: 'f', title: 'Fundament', notes: '10 x 8 m' },
    { id: 'w', title: 'Wände', after: ['f'] },
  ],
};

describe('Plan-Werkzeuge', () => {
  it('plan_create legt den Plan an, öffnet das Fenster und nennt die Knoten-ids', async () => {
    const t = setup();
    const r = await t.run('plan_create', house);
    expect(r.ok).toBe(true);
    const [plan] = listPlans(t.ctx);
    expect(plan.nodes).toHaveLength(2);
    expect(r.content).toContain(plan.id);
    expect(r.content).toContain(plan.nodes[1].id);
    expect(t.opened).toEqual([plan.id]);
  });

  it('plan_get: Übersicht, ganzer Plan, einzelner Knoten – alles als Daten umrahmt', async () => {
    const t = setup();
    await t.run('plan_create', house);
    const [plan] = listPlans(t.ctx);
    const list = await t.run('plan_get', {});
    expect(list.content).toContain('welt_daten');
    expect(list.content).toContain('0/2 fertig');
    const one = await t.run('plan_get', { plan: plan.id, node: plan.nodes[1].id });
    expect(one.content).toContain('Fundament');
    expect(one.content).toContain('Wände');
    expect((await t.run('plan_get', { plan: 'nix' })).ok).toBe(false);
    expect((await t.run('plan_get', { plan: plan.id, node: 'nix' })).ok).toBe(false);
  });

  it('plan_complete_node verknüpft nur vorhandene Objekte und setzt den Status', async () => {
    const t = setup();
    await t.run('plan_create', house);
    const [plan] = listPlans(t.ctx);
    const add = await t.run('add_entity', { ref: 'EntitySpec.box', position: [0, 0.5, 0] });
    const id = /id="([^"]+)"/.exec(add.content)?.[1] ?? Object.keys(t.store.getState().entities).at(-1)!;
    const r = await t.run('plan_complete_node', { plan: plan.id, node: plan.nodes[0].id, summary: 'Platte 10 x 8', entity_ids: [id, 'gibt-es-nicht'] });
    expect(r.ok).toBe(true);
    expect(r.content).toContain('1 unbekannte');
    const done = listPlans(t.ctx)[0].nodes[0];
    expect(done.status).toBe('done');
    expect(done.result?.entityIds).toEqual([id]);
  });

  it('plan_complete_node: Gruppen-id wird aufgelöst, leere Liste nimmt neue Objekte, lange Summary wird gekürzt', async () => {
    const t = setup();
    await t.run('plan_create', house);
    const [plan] = listPlans(t.ctx);
    const startIds = new Set(t.store.getState().order);
    t.ctx.createdSince = () => t.store.getState().order.filter((i) => !startIds.has(i));
    const w = await t.run('add_wall', { from: [0, 0], to: [6, 0], height: 3, openings: [{ at: 2, width: 1, height: 2 }] });
    const group = /group="(grp_[^"]+)"/.exec(w.content)![1];
    const members = t.store.getState().order.filter((i) => t.store.getState().entities[i].group === group);
    const a = await t.run('plan_complete_node', { plan: plan.id, node: plan.nodes[0].id, summary: 'x'.repeat(900), entity_ids: [group] });
    expect(a.ok).toBe(true);
    const n0 = listPlans(t.ctx)[0].nodes[0];
    expect([...(n0.result?.entityIds ?? [])].sort()).toEqual([...members].sort());
    expect(n0.result?.summary.length).toBeLessThanOrEqual(400);
    expect(n0.result?.group).toBe(group);
    // Ohne ids: die Objekte gehören schon Knoten 1 und lagen vor dessen Abschluss vor – nichts wird doppelt zugeordnet.
    const b = await t.run('plan_complete_node', { plan: plan.id, node: plan.nodes[1].id, summary: 'ohne ids' });
    expect(b.ok).toBe(true);
    expect(listPlans(t.ctx)[0].nodes[1].result?.entityIds.length).toBe(0);
    expect(b.content).toContain('entity_ids oder group');
  });

  it('plan_complete_node ohne ids ordnet nur seit dem letzten Abschluss neu Gebautes zu und meldet die Zahl', async () => {
    const t = setup();
    await t.run('plan_create', { title: 'Drei', nodes: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }, { id: 'c', title: 'C' }] });
    const [plan] = listPlans(t.ctx);
    const startIds = new Set(t.store.getState().order);
    t.ctx.createdSince = () => t.store.getState().order.filter((i) => !startIds.has(i));
    await t.run('add_entity', { ref: 'EntitySpec.box', position: [0, 0, 0] });
    await t.run('add_entity', { ref: 'EntitySpec.box', position: [2, 0, 0] });
    const a = await t.run('plan_complete_node', { plan: plan.id, node: plan.nodes[0].id, summary: 'A' });
    expect(a.content).toContain('2 seit dem letzten Knotenabschluss');
    await t.run('add_entity', { ref: 'EntitySpec.box', position: [4, 0, 0] });
    const b = await t.run('plan_complete_node', { plan: plan.id, node: plan.nodes[1].id, summary: 'B' });
    expect(b.content).toContain('1 seit dem letzten Knotenabschluss');
    const nodes = listPlans(t.ctx)[0].nodes;
    expect(nodes[0].result?.entityIds.length).toBe(2);
    expect(nodes[1].result?.entityIds.length).toBe(1);
    expect(nodes[0].result?.entityIds).not.toContain(nodes[1].result?.entityIds[0]);
    // Neuer Auftrag (neue createdSince-Funktion): Objekte, die schon einem Knoten gehören, bleiben bei ihm.
    t.ctx.createdSince = () => t.store.getState().order.filter((i) => !startIds.has(i));
    const c = await t.run('plan_complete_node', { plan: plan.id, node: plan.nodes[2].id, summary: 'C' });
    expect(listPlans(t.ctx)[0].nodes[2].result?.entityIds.length).toBe(0);
    expect(c.content).toContain('keine Objekte zugeordnet');
  });

  it('plan_complete_node mit status partial: Nachfolger werden ausführbar, Knoten zählt nicht als fertig', async () => {
    const t = setup();
    await t.run('plan_create', house);
    const [plan] = listPlans(t.ctx);
    const r = await t.run('plan_complete_node', { plan: plan.id, node: plan.nodes[0].id, summary: 'halb', status: 'partial' });
    expect(r.ok).toBe(true);
    expect(r.content).toContain('teilweise fertig');
    const after = listPlans(t.ctx)[0];
    expect(after.nodes[0].status).toBe('partial');
    expect(isRunnable(after, after.nodes[1].id)).toBe(true);
    expect(isQueueable(after, after.nodes[1].id)).toBe(true);
    expect(runOrder(after)).toEqual([after.nodes[1].id]);
    const list = await t.run('plan_get', {});
    expect(list.content).toContain('0/2 fertig, 1 teilweise');
    expect((await t.run('plan_complete_node', { plan: plan.id, node: plan.nodes[1].id, summary: 's', status: 'failed' })).ok).toBe(false);
  });

  it('plan_complete_node ohne summary setzt einen Standardtext, falscher Typ erklärt mit Beispiel', async () => {
    const t = setup();
    await t.run('plan_create', house);
    const [plan] = listPlans(t.ctx);
    const r = await t.run('plan_complete_node', { plan: plan.id, node: plan.nodes[0].id });
    expect(r.ok).toBe(true);
    expect(r.content).toContain('summary fehlte');
    expect(listPlans(t.ctx)[0].nodes[0].result?.summary).toContain('Fundament');
    const bad = await t.run('plan_complete_node', { plan: plan.id, node: plan.nodes[1].id, summary: 42 });
    expect(bad.ok).toBe(false);
    expect(bad.content).toContain('z. B. summary:');
  });

  it('plan_update_node verbietet „done“ und „running“, erlaubt open/failed/disabled', async () => {
    const t = setup();
    await t.run('plan_create', house);
    const [plan] = listPlans(t.ctx);
    const node = plan.nodes[0].id;
    expect((await t.run('plan_update_node', { plan: plan.id, node, status: 'done' })).ok).toBe(false);
    expect((await t.run('plan_update_node', { plan: plan.id, node, status: 'running' })).ok).toBe(false);
    expect((await t.run('plan_update_node', { plan: plan.id, node, status: 'disabled', title: 'Neu' })).ok).toBe(true);
    expect(listPlans(t.ctx)[0].nodes[0]).toMatchObject({ status: 'disabled', title: 'Neu' });
  });

  it('plan_add_node und plan_remove_node, Kreise werden gemeldet', async () => {
    const t = setup();
    await t.run('plan_create', house);
    const [plan] = listPlans(t.ctx);
    const add = await t.run('plan_add_node', { plan: plan.id, title: 'Dach', after: [plan.nodes[1].id] });
    expect(add.ok).toBe(true);
    expect(listPlans(t.ctx)[0].nodes).toHaveLength(3);
    expect((await t.run('plan_add_node', { plan: plan.id, title: 'X', after: ['nix'] })).ok).toBe(false);
    const cyc = await t.run('plan_create', { title: 'K', nodes: [{ id: 'a', title: 'A', after: ['b'] }, { id: 'b', title: 'B', after: ['a'] }] });
    expect(cyc.ok).toBe(false);
    expect(cyc.content).toContain('Kreis');
    expect((await t.run('plan_remove_node', { plan: plan.id, node: plan.nodes[0].id })).ok).toBe(true);
    expect(listPlans(t.ctx)[0].nodes).toHaveLength(2);
  });

  it('ohne Baurecht ändern Plan-Werkzeuge nichts, lesen geht', async () => {
    const t = setup(false);
    const r = await t.run('plan_create', house);
    expect(r.ok).toBe(false);
    expect(listPlans(t.ctx)).toHaveLength(0);
    expect((await t.run('plan_get', {})).ok).toBe(true);
  });

  it('ungültige Argumente werden abgewiesen, der Systemprompt kennt den Plan-Ablauf', async () => {
    const t = setup();
    expect((await t.run('plan_create', { title: 'x', nodes: 'kaputt' })).ok).toBe(false);
    expect((await t.run('plan_create', { title: 'x', nodes: [{ title: 5 }] })).ok).toBe(false);
    expect((await t.run('plan_complete_node', { plan: 'a', node: 'b' })).ok).toBe(false);
    expect(buildSystemPrompt(t.store.getState())).toContain('plan_create');
  });
});

describe('Plan: eigene Kennungen und aktuelle Gruppen', () => {
  it('plan_add_node(after=["n07"]) findet Knoten über key, Nummer oder Titel; Fehler nennt die Liste', async () => {
    const t = setup();
    await t.run('plan_create', { title: 'T', nodes: [{ id: 'n01', title: '1 Start' }, { id: 'n02', title: '2 Boden', after: ['n01'] }] });
    const [plan] = listPlans(t.ctx);
    const a = await t.run('plan_add_node', { plan: plan.id, title: '3 Wände', key: 'n03', after: ['n02'] });
    expect(a.ok).toBe(true);
    const b = await t.run('plan_add_node', { plan: plan.id, title: '4 Dach', after: ['n03'] }); // über key
    expect(b.ok).toBe(true);
    const c = await t.run('plan_add_node', { plan: plan.id, title: '5 Tür', after: ['4'] }); // über Nummer im Titel
    expect(c.ok).toBe(true);
    const bad = await t.run('plan_add_node', { plan: plan.id, title: 'x', after: ['n99'] });
    expect(bad.ok).toBe(false);
    expect(bad.content).toContain('Vorhandene Knoten');
    expect(listPlans(t.ctx)[0].nodes).toHaveLength(5);
  });
  it('plan_get zeigt die aktuelle Gruppen-id, auch nach group_entities', async () => {
    const t = setup();
    await t.run('plan_create', { title: 'T', nodes: [{ id: 'a', title: 'A' }] });
    const [plan] = listPlans(t.ctx);
    const w = await t.run('add_wall', { from: [0, 0], to: [6, 0], height: 3, name: 'Q', openings: [{ at: 2, width: 1, height: 2 }] });
    const oldGroup = /group="(grp_[^"]+)"/.exec(w.content)![1];
    const ids = t.store.getState().order.filter((i) => t.store.getState().entities[i].group === oldGroup);
    await t.run('plan_complete_node', { plan: plan.id, node: plan.nodes[0].id, summary: 's', entity_ids: ids, group: oldGroup });
    await t.run('group_entities', { ids, name: 'Neu' });
    const got = await t.run('plan_get', { plan: plan.id });
    const newGroup = t.store.getState().entities[ids[0]].group!;
    expect(newGroup).not.toBe(oldGroup);
    expect(got.content).toContain(newGroup);
    expect(got.content).not.toContain(oldGroup);
  });
});

describe('Pläne nachträglich verbinden und bearbeiten', () => {
  const unlinked = { title: 'Stadt', nodes: ['A1', 'A2', 'A3', 'A4'].map((t, i) => ({ id: `a${i + 1}`, title: t })) };

  it('plan_get weist auf Knoten ohne Verbindungen hin, plan_connect setzt eine Kette ohne Neuanlage', async () => {
    const t = setup();
    await t.run('plan_create', unlinked);
    const [plan] = listPlans(t.ctx);
    const ids = plan.nodes.map((n) => n.id);
    expect((await t.run('plan_get', { plan: plan.id })).content).toContain('plan_connect');
    const r = await t.run('plan_connect', { plan: plan.id, chain: ['a1', 'a2', 'a3', 'a4'] });
    expect(r.ok).toBe(true);
    expect(r.summary).toContain('3 Verbindungen');
    const after = listPlans(t.ctx)[0];
    expect(after.nodes.map((n) => n.id)).toEqual(ids);
    expect(after.edges).toEqual([{ from: ids[0], to: ids[1] }, { from: ids[1], to: ids[2] }, { from: ids[2], to: ids[3] }]);
    expect((await t.run('plan_get', { plan: plan.id })).content).not.toContain('keine Verbindungen');
    const again = await t.run('plan_connect', { plan: plan.id, chain: ['a1', 'a2'] });
    expect(again.content).toContain('schon vorhanden: 1');
  });

  it('plan_connect: einzelne Kanten, Lösen, Kreise und unbekannte Knoten werden abgewiesen', async () => {
    const t = setup();
    await t.run('plan_create', unlinked);
    const [plan] = listPlans(t.ctx);
    await t.run('plan_connect', { plan: plan.id, edges: [{ from: 'a1', to: 'a2' }, { from: 'a2', to: 'a3' }] });
    expect(listPlans(t.ctx)[0].edges).toHaveLength(2);
    expect((await t.run('plan_connect', { plan: plan.id, edges: [{ from: 'a3', to: 'a1' }] })).content).toContain('Kreis');
    expect((await t.run('plan_connect', { plan: plan.id, edges: [{ from: 'a1', to: 'zz' }] })).ok).toBe(false);
    expect((await t.run('plan_connect', { plan: plan.id })).ok).toBe(false);
    await t.run('plan_connect', { plan: plan.id, remove: true, edges: [{ from: 'a1', to: 'a2' }] });
    expect(listPlans(t.ctx)[0].edges).toHaveLength(1);
  });

  it('plan_add_node mit before fügt in eine Kette ein; plan_edit benennt um und löscht (mit Rückfrage)', async () => {
    const t = setup();
    await t.run('plan_create', house);
    const [plan] = listPlans(t.ctx);
    const r = await t.run('plan_add_node', { plan: plan.id, title: 'Keller', before: ['f'] });
    expect(r.ok).toBe(true);
    const p = listPlans(t.ctx)[0];
    const keller = p.nodes.find((n) => n.title === 'Keller')!;
    expect(p.edges).toContainEqual({ from: keller.id, to: 'f'.length ? p.nodes.find((n) => n.title === 'Fundament')!.id : '' });
    expect((await t.run('plan_edit', { plan: plan.id, title: 'Villa' })).ok).toBe(true);
    expect(listPlans(t.ctx)[0].title).toBe('Villa');
    const noWay = await (async () => {
      const ctx2: ToolContext = { ...t.ctx, confirm: async () => false };
      return executeTool('plan_edit', { plan: plan.id, delete: true }, ctx2, { toolCalls: 0, newEntities: 0, removals: 0 });
    })();
    expect(noWay.ok).toBe(false);
    expect(listPlans(t.ctx)).toHaveLength(1);
    expect((await t.run('plan_edit', { plan: plan.id, delete: true })).ok).toBe(true);
    expect(listPlans(t.ctx)).toHaveLength(0);
  });
});

describe('Bereich und Abnahme in den Plan-Werkzeugen', () => {
  const prepare = async () => {
    const t = setup();
    saveSite(t.ctx, { ...emptySite(), levels: [{ id: 'eg', name: 'Erdgeschoss', floorY: 0, height: 3 }], zones: [{ id: 'z1', name: 'Bad', level: 'eg', polygon: [[0, 0], [3, 0], [3, 2]] }] });
    const r = await t.run('plan_create', { title: 'Haus', nodes: [{ id: 'a', title: 'Bad bauen', scope: { zone: 'bad', level: 'og' }, acceptance: ['Tür frei', 'Boden bündig'] }, { id: 'b', title: 'Flur', after: ['a'] }] });
    const plan = listPlans(t.ctx)[0];
    return { ...t, r, plan, first: () => listPlans(t.ctx)[0].nodes[0], base: { plan: plan.id, node: plan.nodes[0].id } };
  };

  it('plan_create löst Zonennamen auf, meldet Unbekanntes; plan_get zeigt beides', async () => {
    const t = await prepare();
    expect(t.first().scope).toEqual({ zone: 'z1', level: 'og' });
    expect(t.r.content).toContain('Geschoss „og“ gibt es im Bauplan (noch) nicht');
    const one = await t.run('plan_get', t.base);
    expect(one.content).toContain('2. Boden bündig');
    expect(one.content).toContain('"bereich"');
    expect((await t.run('plan_get', { plan: t.plan.id })).content).toContain('"abnahme":2');
  });

  it('ohne checks nur teilweise fertig; Nachreichen erhält die Objekte und macht fertig', async () => {
    const t = await prepare();
    await t.run('add_entity', { ref: 'EntitySpec.box', position: [0, 0.5, 0] });
    const id = t.store.getState().order.at(-1)!;
    const r = await t.run('plan_complete_node', { ...t.base, summary: 'Bad 3 x 2', entity_ids: [id] });
    expect(r.ok).toBe(true);
    expect(r.content).toContain('2 von 2 Kriterien');
    expect(t.first().status).toBe('partial');

    const bad = await t.run('plan_complete_node', { ...t.base, summary: 'Bad 3 x 2', status: 'done', checks: [{ criterion: 1, ok: true }, { criterion: 2, ok: false, note: '2 cm zu hoch' }] });
    expect(bad.content).toContain('Boden bündig – nicht erfüllt: 2 cm zu hoch');
    expect(bad.content).not.toContain('1. Tür frei');
    expect(t.first().status).toBe('partial');

    const good = await t.run('plan_complete_node', { ...t.base, checks: [{ criterion: 1, ok: true }, { criterion: 2, ok: true }] });
    expect(good.content).toContain('als fertig');
    expect(t.first()).toMatchObject({ status: 'done', result: { entityIds: [id], summary: 'Bad 3 x 2' } });
  });

  it('partial bleibt partial, auch wenn alle Kriterien erfüllt sind; falsche checks sind ein Fehler', async () => {
    const t = await prepare();
    await t.run('plan_complete_node', { ...t.base, summary: 's', status: 'partial', checks: [{ criterion: 1, ok: true }, { criterion: 2, ok: true }] });
    expect(t.first().status).toBe('partial');
    expect((await t.run('plan_complete_node', { ...t.base, summary: 's', checks: 'ja' })).ok).toBe(false);
  });

  it('plan_update_node, plan_add_node und plan_edit setzen und entfernen die Felder', async () => {
    const t = await prepare();
    await t.run('plan_update_node', { ...t.base, title: 'Bad neu' });
    expect(t.first().acceptance).toHaveLength(2);
    await t.run('plan_update_node', { ...t.base, scope: {}, acceptance: [] });
    expect(t.first().scope).toBeUndefined();
    expect(t.first().acceptance).toBeUndefined();
    await t.run('plan_add_node', { plan: t.plan.id, title: 'Dach', scope: { group: 'Dach' }, acceptance: ['dicht'] });
    expect(listPlans(t.ctx)[0].nodes[2]).toMatchObject({ scope: { group: 'Dach' }, acceptance: ['dicht'] });

    const nodes = [{ node: 'a', acceptance: ['x'] }, { node: 'b', scope: { zone: 'z1' } }];
    expect((await t.run('plan_edit', { plan: t.plan.id, nodes: [...nodes, { node: 'nix', acceptance: ['y'] }] })).ok).toBe(false);
    expect(t.first().acceptance).toBeUndefined();
    expect((await t.run('plan_edit', { plan: t.plan.id, nodes })).ok).toBe(true);
    expect(listPlans(t.ctx)[0].nodes.map((n) => [n.acceptance, n.scope])).toEqual([[['x'], undefined], [undefined, { zone: 'z1' }], [['dicht'], { group: 'Dach' }]]);
  });
});
