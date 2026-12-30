import { describe, expect, it } from 'vitest';
import { EventBus } from '../../core/events';
import { createWorldStore } from '../../core/store';
import { blenderKnotMode } from './freeformTools';
import { executeTool, type RunCounters, type ToolContext } from './tools';

function setup() {
  const bus = new EventBus();
  const store = createWorldStore(bus);
  const ctx = { store, bus, getAvatar: () => null, confirm: async () => true, autoApprove: true } as unknown as ToolContext;
  const counters: RunCounters = { toolCalls: 0, newEntities: 0, removals: 0 } as RunCounters;
  return { ctx, counters, store };
}

describe('add_nurbs_shape / get_freeform', () => {
  it('legt eine exakte Kugel an und liefert Blender-Daten', async () => {
    const { ctx, counters } = setup();
    const r = await executeTool('add_nurbs_shape', { shape: 'kugel', radius: 1, position: [2, 0, 3] }, ctx, counters);
    expect(r.ok).toBe(true);
    const id = /id="([^"]+)"/.exec(r.content)![1];
    const g = await executeTool('get_freeform', { id }, ctx, counters);
    expect(g.ok).toBe(true);
    const json = JSON.parse(/<freiform_daten>\n(.*)\n<\/freiform_daten>/s.exec(g.content)![1]);
    const b = json[0].blender;
    expect(b.order_u).toBe(3);
    expect(b.knot_mode_u).toBe('bezier');
    // Erster Kontrollpunkt (Südpol, Welt (2, 0, 3)) in Blender: (−2, −3, 0), Gewicht 1.
    expect(b.points[0][0]).toEqual([-2, -3, 0, 1]);
  });
  it('lehnt unbekannte Formen ab', async () => {
    const { ctx, counters } = setup();
    const r = await executeTool('add_nurbs_shape', { shape: 'würfel', radius: 1, position: [0, 0, 0] }, ctx, counters);
    expect(r.ok).toBe(false);
  });
  it('add_surface nimmt Gewichte und Knoten', async () => {
    const { ctx, counters } = setup();
    const grid = [[[0, 0, 0], [1, 0, 0], [2, 0, 0]], [[0, 1, 1], [1, 1, 1], [2, 1, 1]], [[0, 0, 2], [1, 0, 2], [2, 0, 2]]];
    const r = await executeTool('add_surface', { grid, degree: 2, weights: [[1, 2, 1], [1, 2, 1], [1, 2, 1]], knots_u: [0, 0, 0, 1, 1, 1], position: [0, 0, 0] }, ctx, counters);
    expect(r.ok).toBe(true);
    const bad = await executeTool('add_surface', { grid, degree: 2, knots_u: [0, 1], position: [0, 0, 0] }, ctx, counters);
    expect(bad.ok).toBe(false);
  });
  it('Knotenarten für Blender', () => {
    expect(blenderKnotMode([0, 0, 0, 0.5, 1, 1, 1], 4, 2)).toBe('endpoint');
    expect(blenderKnotMode([0, 0, 0, 1, 1, 2, 2, 2], 5, 2)).toBe('bezier');
    expect(blenderKnotMode([0, 0, 0, 0.2, 1, 1, 1], 4, 2)).toBe('nicht_darstellbar');
  });
});
