import { describe, expect, it, vi } from 'vitest';
import type { Tour } from '../../../shared/tour';
import { EventBus } from '../../core/events';
import { createWorldStore } from '../../core/store';
import { getTours } from '../../tour/api';
import type { TourHost } from '../../tour/host';
import type { PathIssue } from '../../tour/probe';
import { getRunLimits } from './runLimits';
import { executeTool, type RunCounters, type ToolContext } from './tools';

function setup(more: Partial<TourHost> = {}, vision = true) {
  const bus = new EventBus();
  const store = createWorldStore(bus);
  store.getState().setCanBuild(true);
  const tours: TourHost = {
    probe: () => ({ cast: () => null, clearance: () => null }),
    issues: () => [],
    sheet: vi.fn(async () => ({ image: 'BILD', times: [0, 2] })),
    startExport: vi.fn(() => true),
    exportStatus: () => ({ running: null, last: null }),
    ...more,
  };
  const ctx: ToolContext = { store, bus, getAvatar: () => null, confirm: async () => true, vision, tours };
  const counters: RunCounters = { toolCalls: 0, newEntities: 0, removals: 0 };
  const run = (name: string, input: unknown = {}) => executeTool(name, input, ctx, counters);
  return { ctx, tours, counters, run, tour: (i = 0) => getTours(ctx)[i] as Tour };
}
const A = { pos: [0, 1.6, 0], target: [0, 1.6, 5] };
const B = { pos: [6, 1.6, 0], target: [6, 1.6, 5] };
const C = { pos: [6, 1.6, 9], target: [6, 1.6, 20] };

describe('tour_set', () => {
  it('legt an und berechnet fehlende Fahrzeiten aus Weg und Tempo', async () => {
    const t = setup();
    const r = await t.run('tour_set', { name: 'Haus', speed: 2, stops: [A, B, { ...C, seconds: 7 }] });
    expect(r.ok).toBe(true);
    expect(t.tour()).toMatchObject({ id: 'fahrt1', name: 'Haus', curve: 'soft' });
    expect(t.tour().stops[1].seconds).toBeGreaterThanOrEqual(3);
    expect(t.tour().stops[2].seconds).toBe(7);
  });

  it('ändert, fügt ein und entfernt nach alten Nummern, der Rest bleibt gleich', async () => {
    const t = setup();
    await t.run('tour_set', { stops: [A, B, C] });
    const before = t.tour().stops;
    const r = await t.run('tour_set', { tour: 'fahrt1', change: [{ stop: 3, fov: 80 }], insert: [{ after: 1, pos: [3, 1.6, 0], yaw: 90 }], remove_stops: [2] });
    expect(r.ok).toBe(true);
    const s = t.tour().stops;
    expect(s).toHaveLength(3);
    expect(s[0]).toEqual(before[0]);
    expect(s[1].target[0]).toBeCloseTo(8, 5);
    expect(s[2]).toEqual({ ...before[2], fov: 80 });
  });

  it('lehnt Unbrauchbares ab, ohne etwas zu ändern', async () => {
    const t = setup();
    for (const input of [{ stops: [A] }, {}, { stops: [A, { pos: [1, 2] }] }, { stops: [A, { pos: [1, 2, 3] }] }, { tour: 'x', stops: [A, B] }, { stops: [A, { ...B, seconds: -1 }] }]) expect((await t.run('tour_set', input)).ok, JSON.stringify(input)).toBe(false);
    expect(getTours(t.ctx)).toEqual([]);
    await t.run('tour_set', { stops: [A, B] });
    expect((await t.run('tour_set', { tour: 'fahrt1', change: [{ stop: 3, fov: 50 }] })).ok).toBe(false);
    expect((await t.run('tour_set', { tour: 'fahrt1', remove_stops: [1] })).ok).toBe(false);
    expect((await t.run('tour_set', { tour: 'fahrt1', delete: true })).ok).toBe(true);
    expect(getTours(t.ctx)).toEqual([]);
  });
});

describe('tour_template', () => {
  it('Rundflug um einen Punkt, Anhängen beginnt mit Schnitt', async () => {
    const t = setup();
    expect((await t.run('tour_template', { kind: 'orbit', target: [0, 2, 0], radius: 10, seconds: 12 })).ok).toBe(true);
    const n = t.tour().stops.length;
    expect((await t.run('tour_template', { kind: 'orbit', target: [0, 2, 0], radius: 20, append_to: 'Rundflug' })).ok).toBe(true);
    expect(getTours(t.ctx)).toHaveLength(1);
    expect(t.tour().stops[n].cut).toBe(true);
  });
  it('Rundgang verlangt einen Bauplan', async () => {
    const r = await setup().run('tour_template', { kind: 'rooms' });
    expect(r.ok).toBe(false);
    expect(r.content).toContain('Bauplan');
  });
});

describe('tour_check und tour_export', () => {
  it('meldet Hinweise und liefert die Vorschaubilder, zählt sie als Screenshot', async () => {
    const issue: PathIssue = { kind: 'through', from: 1, to: 1.4, stop: 0, what: '„Wand“' };
    const t = setup({ issues: () => [issue] });
    await t.run('tour_set', { stops: [A, { ...B, target: [6, 1.6, -5], seconds: 0.5 }] });
    const r = await t.run('tour_check', { tour: 'fahrt1' });
    expect(r.content).toContain('1–1,4 s (ab Station 1): fährt durch „Wand“');
    expect(r.content).toContain('schwenkt zu schnell');
    expect(r.image).toBe('BILD');
    expect(t.counters.screenshots).toBe(1);
    t.counters.screenshots = getRunLimits().maxScreenshots;
    const again = await t.run('tour_check', { tour: 'fahrt1' });
    expect([again.ok, again.image]).toEqual([true, undefined]);
  });
  it('prüft ohne Bilder, wenn Screenshots nicht erlaubt sind', async () => {
    const t = setup({}, false);
    await t.run('tour_set', { stops: [A, B] });
    const r = await t.run('tour_check', { tour: 'fahrt1' });
    expect(r.content).toContain('ohne Auffälligkeiten');
    expect(t.tours.sheet).not.toHaveBeenCalled();
  });
  it('startet den Export einmal und meldet einen laufenden', async () => {
    const start = vi.fn().mockReturnValueOnce(true).mockReturnValue(false);
    const t = setup({ startExport: start });
    await t.run('tour_set', { stops: [A, B] });
    expect((await t.run('tour_export', { tour: 'fahrt1', width: 1280, height: 720 })).ok).toBe(true);
    expect(start.mock.calls[0][1]).toEqual({ width: 1280, height: 720, fps: 30 });
    expect((await t.run('tour_export', { tour: 'fahrt1' })).ok).toBe(false);
  });
});
