import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TRANSIENT_CAMERA_PREFIX } from '../../engine/environment/post/transient';

type Args = unknown[];
const calls: Args[] = [];
let mode: 'ok' | 'timeout' | 'hang' = 'ok';
vi.mock('@babylonjs/core/Misc/screenshotTools', () => ({
  CreateScreenshotUsingRenderTarget: (...args: Args) => {
    calls.push(args);
    const engine = args[0] as { skipFrameRender: boolean };
    // Babylon schaltet während der Aufnahme das normale Zeichnen ab.
    engine.skipFrameRender = true;
    const success = args[3] as (d: string) => void;
    const onTimeout = args[15] as () => void;
    if (mode === 'ok') {
      engine.skipFrameRender = false;
      success('data:image/jpeg;base64,QUJD');
    } else if (mode === 'timeout') {
      engine.skipFrameRender = false;
      onTimeout();
    }
    // 'hang': Babylon meldet nichts (so verhielt sich die Async-Variante bei Zeitüberschreitung)
  },
}));

const { captureView, keepReadyMeshes, SHOT_TIMEOUT_MS } = await import('./capture');

function setup() {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  const main = new ArcRotateCamera('main', 0, 1, 5, Vector3.Zero(), scene);
  scene.activeCamera = main;
  return { engine, scene, main, ctx: { scene, engine, entityNodes: new Map() } as never };
}

describe('captureView (KI-Screenshot)', () => {
  beforeEach(() => {
    calls.length = 0;
    mode = 'ok';
  });
  afterEach(() => vi.useRealTimers());

  it('ohne Babylon-FXAA, mit Zeitgrenze; die Aufnahmekamera wird wiederverwendet', async () => {
    const t = setup();
    const before = t.main._postProcesses.length;
    expect(await captureView(t.ctx, { center: [0, 1, 0], radius: 3, view: 'iso' })).toBe('QUJD');
    expect(calls).toHaveLength(1);
    expect(calls[0][6]).toBe(false); // antialiasing
    expect(calls[0][14]).toBe(SHOT_TIMEOUT_MS); // Zeitgrenze an Babylon übergeben
    expect(typeof calls[0][12]).toBe('function'); // customizeTexture: nur bereite Objekte
    expect((calls[0][1] as { name: string }).name.startsWith(TRANSIENT_CAMERA_PREFIX)).toBe(true);
    expect(t.main._postProcesses.length).toBe(before);
    expect(t.scene.activeCamera?.name).toBe('main');
    // Zweite Aufnahme: keine neue Kamera (Babylon verwaltet Nachbearbeitung nach Kameranamen)
    const cams = [...t.scene.cameras];
    await captureView(t.ctx, { center: [5, 1, 0], radius: 3, view: 'top' });
    expect([...t.scene.cameras]).toEqual(cams);
    expect(calls[1][1]).toBe(calls[0][1]);
  });

  it('Zeitüberschreitung von Babylon: sofort null, Zeichnen wieder an', async () => {
    const t = setup();
    mode = 'timeout';
    expect(await captureView(t.ctx, { center: [0, 1, 0], radius: 3, view: 'front' })).toBeNull();
    expect(t.engine.skipFrameRender).toBe(false);
    expect(t.scene.activeCamera?.name).toBe('main');
  });

  it('Babylon meldet gar nichts: eigene Sicherheitsgrenze greift, danach geht der nächste Screenshot', async () => {
    vi.useFakeTimers();
    const t = setup();
    mode = 'hang';
    const p = captureView(t.ctx, { center: [0, 1, 0], radius: 3, view: 'front' });
    await vi.advanceTimersByTimeAsync(SHOT_TIMEOUT_MS + 2500);
    expect(await p).toBeNull();
    expect(t.engine.skipFrameRender).toBe(false);
    mode = 'ok';
    expect(await captureView(t.ctx, { center: [0, 1, 0], radius: 3, view: 'front' })).toBe('QUJD');
  });

  it('keepReadyMeshes lässt noch ladende Objekte weg', () => {
    const mesh = (name: string, ready: boolean, enabled = true) => ({ name, isReady: () => ready, isEnabled: () => enabled });
    const tex = { renderList: [mesh('fertig', true), mesh('laedt', false), mesh('aus', false, false)] } as never as { renderList: { name: string }[] };
    keepReadyMeshes(tex as never);
    expect(tex.renderList.map((m) => m.name)).toEqual(['fertig', 'aus']);
  });
});
