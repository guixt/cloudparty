import { afterEach, describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Scene } from '@babylonjs/core/scene';
import { MeshBuilder } from '@babylonjs/core/Meshes/meshBuilder';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { AI_STORAGE_KEYS } from '../../../shared/aiTools';
import { EventBus } from '../../core/events';
import { createWorldStore } from '../../core/store';
import { applyCaptureFilter, CaptureError, SCENE_LOADING_TEXT, type ViewRequest } from './capture';
import { installLocalStorage } from './testUtils';
import { executeTool, type RunCounters, type ToolContext } from './tools';

function scene() {
  const engine = new NullEngine();
  const s = new Scene(engine);
  const node = (id: string, y: number, h: number) => {
    const t = new TransformNode(id, s);
    const m = MeshBuilder.CreateBox(`${id}-m`, { width: 1, height: h, depth: 1 }, s);
    m.parent = t;
    m.position = new Vector3(0, y, 0);
    m.material = new StandardMaterial(`${id}-mat`, s);
    return { t, m };
  };
  const floor = node('floor', 0.5, 1); // 0 … 1
  const wall = node('wall', 1.5, 3); // 0 … 3
  const roof = node('roof', 4, 1); // 3,5 … 4,5
  const entityNodes = new Map<string, TransformNode>([
    ['floor', floor.t],
    ['wall', wall.t],
    ['roof', roof.t],
  ]);
  return { entityNodes, floor, wall, roof };
}

describe('look: Objekte für die Aufnahme ausblenden', () => {
  it('isolate zeigt nur die gewählten Objekte und stellt danach alles exakt wieder her', () => {
    const s = scene();
    s.wall.m.isVisible = false; // war schon unsichtbar: bleibt so
    const f = applyCaptureFilter(s, { isolate: ['floor'] });
    expect(s.floor.m.isVisible).toBe(true);
    expect(s.roof.m.isVisible).toBe(false);
    f.restore();
    expect(s.floor.m.isVisible).toBe(true);
    expect(s.wall.m.isVisible).toBe(false);
    expect(s.roof.m.isVisible).toBe(true);
  });

  it('isolate eines Kindes bleibt sichtbar, auch wenn das Elternobjekt ausgeblendet wird', () => {
    const s = scene();
    s.roof.t.parent = s.wall.t;
    const f = applyCaptureFilter(s, { isolate: ['roof'] });
    expect(s.roof.m.isVisible).toBe(true);
    expect(s.wall.m.isVisible).toBe(false);
    f.restore();
    expect(s.wall.m.isVisible).toBe(true);
  });

  it('hide blendet aus, cut_above blendet Teile darüber aus und schneidet Teile per Clip-Ebene', () => {
    const s = scene();
    const f = applyCaptureFilter(s, { hide: ['floor'], cutAbove: 2 });
    expect(s.floor.m.isVisible).toBe(false);
    expect(s.roof.m.isVisible).toBe(false);
    expect(s.wall.m.isVisible).toBe(true);
    expect(s.wall.m.material!.clipPlane).toBeTruthy();
    expect(s.wall.m.material!.clipPlane!.d).toBeCloseTo(-2);
    expect(f.straddling).toEqual([s.wall.m]);
    f.restore();
    expect(s.floor.m.isVisible).toBe(true);
    expect(s.roof.m.isVisible).toBe(true);
    expect(s.wall.m.material!.clipPlane).toBeNull();
  });
});

describe('look: Parameter, Fehlertexte und Bildlimit', () => {
  afterEach(() => installLocalStorage());

  async function setup(capture?: (req: ViewRequest) => Promise<string | null>) {
    const bus = new EventBus();
    const store = createWorldStore(bus);
    store.getState().setCanBuild(true);
    const requests: ViewRequest[] = [];
    const ctx: ToolContext = {
      store,
      bus,
      getAvatar: () => null,
      confirm: async () => true,
      autoApprove: true,
      vision: true,
      captureView:
        capture ??
        (async (req) => {
          requests.push(req);
          return 'QUJD';
        }),
    };
    const counters: RunCounters = { toolCalls: 0, newEntities: 0, removals: 0 };
    const add = await executeTool('add_entity', { ref: 'EntitySpec.box', position: [0, 0.5, 0] }, ctx, counters);
    const id = Object.keys(store.getState().entities)[0];
    expect(add.ok).toBe(true);
    return { ctx, counters, requests, id, run: (input: unknown) => executeTool('look', input, ctx, counters) };
  }

  it('isolate, hide und cut_above gehen an die Aufnahme, auch bei freier Kamera', async () => {
    installLocalStorage();
    const t = await setup();
    const r = await t.run({ isolate: t.id, hide: [t.id], cut_above: 3 });
    expect(r.ok).toBe(true);
    expect(r.content).toMatch(/isoliert.*ausgeblendet.*Schnitt oberhalb y = 3/);
    expect(t.requests[0]).toMatchObject({ isolate: [t.id], hide: [t.id], cutAbove: 3 });
    await t.run({ from: [0, 1.6, -5], cut_above: 2.5 });
    expect(t.requests[1].cutAbove).toBe(2.5);
    expect((await t.run({ isolate: 'gibt-es-nicht' })).ok).toBe(false);
  });

  it('Bildlimit kommt aus der Einstellung', async () => {
    installLocalStorage({ [AI_STORAGE_KEYS.runLimits]: JSON.stringify({ maxScreenshots: 4 }) });
    const t = await setup();
    for (let i = 0; i < 4; i++) expect((await t.run({})).ok).toBe(true);
    const r = await t.run({});
    expect(r.ok).toBe(false);
    expect(r.content).toMatch(/höchstens 4 Screenshots.*KI-Einstellungen/);
  });

  it('verständliche Fehler: Szene lädt noch, Aufnahme fehlgeschlagen', async () => {
    installLocalStorage();
    const loading = await setup(async () => {
      throw new CaptureError(SCENE_LOADING_TEXT);
    });
    expect((await loading.run({})).content).toMatch(/Szene lädt noch/);
    const failed = await setup(async () => null);
    expect((await failed.run({})).content).toMatch(/verdeckt oder im Hintergrund/);
  });
});
