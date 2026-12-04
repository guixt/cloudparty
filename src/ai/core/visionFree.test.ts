import { describe, expect, it, vi } from 'vitest';
import { EventBus } from '../../core/events';
import { createWorldStore } from '../../core/store';
import type { ViewRequest } from './capture';
import { executeTool, type RunCounters, type ToolContext } from './tools';
import { AVATAR_EYE_HEIGHT, directionFrom, freeCameraFor } from './visionTools';

function setup(avatar = { position: [2, 0, 6] as [number, number, number], yaw: Math.PI / 2 }) {
  const bus = new EventBus();
  const store = createWorldStore(bus);
  store.getState().setCanBuild(true);
  const requests: ViewRequest[] = [];
  const ctx: ToolContext = {
    store,
    bus,
    getAvatar: () => avatar,
    confirm: async () => true,
    vision: true,
    captureView: async (req) => {
      requests.push(req);
      return 'QUJD';
    },
  };
  const counters: RunCounters = { toolCalls: 0, newEntities: 0, removals: 0 };
  return { store, ctx, requests, run: (input: unknown) => executeTool('look', input, ctx, counters) };
}

const close = (a: number[], b: number[]) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 3));

describe('look mit freier Kamera', () => {
  it('directionFrom: 0° = +Z, 90° = +X, Neigung nach oben positiv', () => {
    close(directionFrom(0, 0), [0, 0, 1]);
    close(directionFrom(90, 0), [1, 0, 0]);
    expect(directionFrom(0, 30)[1]).toBeGreaterThan(0.49);
  });

  it('ohne from und ohne view avatar: weiter die Orbit-Ansicht', () => {
    const t = setup();
    expect(freeCameraFor(t.ctx, { view: 'front' })).toBeNull();
  });

  it('from + Punkt-Ziel: Kamera steht dort und blickt auf das Ziel', async () => {
    const t = setup();
    const r = await t.run({ from: [0, 1.6, 0], target: [5, 1.6, 0], fov: 95 });
    expect(r.ok).toBe(true);
    expect(r.image).toBe('QUJD');
    const req = t.requests[0];
    expect(req.eye).toEqual([0, 1.6, 0]);
    expect(req.lookAt).toEqual([5, 1.6, 0]);
    expect(req.fovDeg).toBe(95);
    expect(r.content).toMatch(/vom Standpunkt/);
  });

  it('from + yaw/pitch: Blickrichtung aus den Winkeln', async () => {
    const t = setup();
    await t.run({ from: [3, 1.6, 3], yaw: 90, pitch: 0 });
    const req = t.requests[0];
    close(req.lookAt!, [13, 1.6, 3]);
  });

  it('from ohne Ziel und Winkel: waagerecht zur Inselmitte', async () => {
    const t = setup();
    await t.run({ from: [10, 1.6, 0] });
    const req = t.requests[0];
    expect(req.lookAt![0]).toBeLessThan(10);
    close([req.lookAt![1], req.lookAt![2]], [1.6, 0]);
  });

  it('from + Objekt-id: blickt auf die Objektmitte und markiert es', async () => {
    const t = setup();
    t.store.getState().addEntity({ id: 'kiste', ref: 'EntitySpec.box', transform: { pos: [4, 0.5, -2], rot: [0, 0, 0, 1], scale: [1, 1, 1] } });
    await t.run({ from: [0, 1.6, 0], target: 'kiste' });
    const req = t.requests[0];
    close(req.lookAt!, [4, 0.5, -2]);
    expect(req.highlight).toEqual(['kiste']);
  });

  it('view avatar: aus den Augen des Avatars in seine Blickrichtung (Bogenmaß → Grad)', async () => {
    const t = setup({ position: [2, 0, 6], yaw: Math.PI / 2 }); // schaut nach +X
    const r = await t.run({ view: 'avatar' });
    expect(r.content).toMatch(/aus Sicht des Avatars/);
    const req = t.requests[0];
    expect(req.eye![1]).toBeCloseTo(AVATAR_EYE_HEIGHT);
    expect(req.eye![0]).toBeGreaterThan(2); // leicht vor dem Kopf
    expect(req.lookAt![0]).toBeGreaterThan(req.eye![0] + 5);
    expect(req.lookAt![1]).toBeLessThan(req.eye![1]); // Standard leicht nach unten
  });

  it('ungültige Angaben werden abgewiesen', async () => {
    const t = setup();
    expect((await t.run({ from: [0, 1.6] })).ok).toBe(false);
    expect((await t.run({ from: [0, 1.6, 0], target: [0, 1.6, 0] })).ok).toBe(false);
    expect((await t.run({ from: [0, 1.6, 0], fov: 170 })).ok).toBe(false);
  });

  it('Kamera in capture: Orbit-Kamera genau am Standpunkt, Clip-Ebenen weit, Ansichten nicht nebeneinander', async () => {
    const calls: unknown[][] = [];
    vi.resetModules();
    vi.doMock('@babylonjs/core/Misc/screenshotTools', () => ({
      CreateScreenshotUsingRenderTarget: (...args: unknown[]) => {
        calls.push(args);
        (args[3] as (d: string) => void)('data:image/jpeg;base64,QUJD');
      },
    }));
    const { captureView } = await import('./capture');
    const { NullEngine } = await import('@babylonjs/core/Engines/nullEngine');
    const { Scene } = await import('@babylonjs/core/scene');
    const { Vector3 } = await import('@babylonjs/core/Maths/math.vector');
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const { FreeCamera } = await import('@babylonjs/core/Cameras/freeCamera');
    scene.activeCamera = new FreeCamera('spiel', new Vector3(0, 2, -5), scene); // ohne Kamera gilt die Szene als ladend
    const shot = await captureView({ scene, engine, entityNodes: new Map() } as never, { center: [5, 1.6, 0], radius: 4, view: 'iso', views: ['front', 'top'], eye: [0, 1.6, 0], lookAt: [5, 1.6, 0], fovDeg: 90 });
    expect(shot).toBe('QUJD');
    expect(calls).toHaveLength(1);
    const cam = calls[0][1] as { getClassName(): string; position: { x: number; y: number; z: number }; fov: number; maxZ: number; minZ: number; target: { x: number } };
    expect(cam.getClassName()).toBe('ArcRotateCamera');
    expect(cam.position.x).toBeCloseTo(0, 3);
    expect(cam.position.y).toBeCloseTo(1.6, 3);
    expect(cam.position.z).toBeCloseTo(0, 3);
    expect(cam.target.x).toBeCloseTo(5);
    expect(cam.fov).toBeCloseTo(Math.PI / 2);
    expect(cam.maxZ).toBeGreaterThanOrEqual(4000);
    expect(cam.minZ).toBeLessThanOrEqual(0.1);
    vi.doUnmock('@babylonjs/core/Misc/screenshotTools');
  });
});
