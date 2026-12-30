import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { UtilityLayerRenderer } from '@babylonjs/core/Rendering/utilityLayerRenderer';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FULL_TRANSIENT_CAMERA_PREFIX, TRANSIENT_CAMERA_PREFIX } from '../../engine/environment/post/transient';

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

  it('Ersatzweg: Baumodus-Hilfen kommen nicht in die Render-Liste', () => {
    const mesh = (name: string, metadata?: unknown) => ({ name, metadata, isReady: () => true, isEnabled: () => true });
    const tex = { renderList: [mesh('haus'), mesh('bauplan', { buildOnly: true })] } as never as { renderList: { name: string }[] };
    keepReadyMeshes(tex as never);
    expect(tex.renderList.map((m) => m.name)).toEqual(['haus']);
  });
});

/** Leinwand-Weg mit nachgestellter Leinwand: hält fest, mit welcher Kamera zuletzt gezeichnet wurde. */
describe('captureView über die Haupt-Leinwand', () => {
  const g = globalThis as { document?: unknown };
  let visibility = 'visible';
  let read: string[] = [];
  beforeEach(() => {
    calls.length = 0;
    mode = 'ok';
    visibility = 'visible';
    read = [];
  });
  afterEach(() => {
    delete g.document;
  });

  function canvasSetup() {
    const t = setup();
    let drawnBy = '';
    vi.spyOn(t.engine, 'getRenderingCanvas').mockReturnValue({ width: 640, height: 360 } as never);
    const render = vi.spyOn(t.scene, 'render').mockImplementation(() => {
      t.scene.onBeforeRenderObservable.notifyObservers(t.scene);
      drawnBy = t.scene.activeCamera?.name ?? '';
    });
    g.document = {
      get visibilityState() {
        return visibility;
      },
      createElement: () => ({
        width: 0,
        height: 0,
        getContext: () => ({ drawImage: () => void read.push(drawnBy) }),
        toDataURL: () => 'data:image/jpeg;base64,TEVJTg==',
      }),
    };
    return { ...t, render };
  }
  const req = { center: [0, 1, 0] as [number, number, number], radius: 3, view: 'top' as const };

  it('wartet auf noch nicht bereite Objekte; dabei ist die Spielkamera aktiv', async () => {
    const t = canvasSetup();
    let n = 0;
    vi.spyOn(t.scene, 'isReady').mockImplementation(() => ++n > 3);
    const p = captureView(t.ctx, req);
    await new Promise((r) => setTimeout(r, 10));
    expect(read).toEqual([]);
    expect(t.scene.activeCamera).toBe(t.main);
    t.scene.render(); // Spielschleife zeichnet dazwischen
    expect(await p).toBe('TEVJTg==');
    expect(read).toEqual([`${FULL_TRANSIENT_CAMERA_PREFIX}look`]);
    expect(t.scene.activeCamera).toBe(t.main);
    expect(calls).toHaveLength(0);
  });

  it('liest nie aus, wenn die Nachbearbeitung nicht bereit ist oder eine andere Kamera gezeichnet hat', async () => {
    const t = canvasSetup();
    let blocked = 2;
    // Ein Handler stellt die Kamera während des Zeichnens um (wie Bau- oder Avatarkamera).
    const thief = t.scene.onBeforeRenderObservable.add(() => {
      if (blocked > 0) t.scene.activeCamera = t.main;
    });
    const p = captureView(t.ctx, req);
    await new Promise((r) => setTimeout(r, 90));
    expect(read).toEqual([]);
    blocked = 0;
    await p;
    t.scene.onBeforeRenderObservable.remove(thief);
    const cam = t.scene.cameras.find((c) => c.name === `${FULL_TRANSIENT_CAMERA_PREFIX}look`)!;
    let effects = false;
    vi.spyOn(cam, 'isReady').mockImplementation(() => effects);
    read = [];
    const q = captureView(t.ctx, req);
    await new Promise((r) => setTimeout(r, 90));
    expect(read).toEqual([]);
    effects = true;
    await q;
    expect(read).toEqual([cam.name]);
  });

  it('meldet die Aufnahmekamera sofort bei der Nachbearbeitung an, nicht erst nach einem Zeitgeber', async () => {
    const t = canvasSetup();
    const seen: string[] = [];
    t.scene.onNewCameraAddedObservable.clear();
    t.scene.onNewCameraAddedObservable.add((c) => void seen.push(c.name));
    let atFirstDraw: string[] | null = null;
    t.scene.onBeforeRenderObservable.addOnce(() => void (atFirstDraw = [...seen]));
    await captureView(t.ctx, req);
    expect(atFirstDraw).toContain(`${FULL_TRANSIENT_CAMERA_PREFIX}look`);
    await new Promise((r) => setTimeout(r, 20));
    expect(seen.filter((n) => n.startsWith(FULL_TRANSIENT_CAMERA_PREFIX))).toHaveLength(1);
  });

  it('verborgener Tab: Aufnahme ohne Zeitgeber, ohne Ersatzweg', async () => {
    const t = canvasSetup();
    visibility = 'hidden';
    let n = 0;
    vi.spyOn(t.scene, 'isReady').mockImplementation(() => ++n > 3);
    const timers = vi.spyOn(globalThis, 'setTimeout');
    expect(await captureView(t.ctx, req)).toBe('TEVJTg==');
    expect(timers).not.toHaveBeenCalled();
    timers.mockRestore();
    vi.spyOn(t.engine, 'getRenderingCanvas').mockReturnValue(null);
    expect(await captureView(t.ctx, req)).toBeNull();
    expect(calls).toHaveLength(0);
  });

  it('Baumodus-Hilfen sind nur während des Zeichnens aus und danach exakt wie vorher', async () => {
    const t = canvasSetup();
    const make = (name: string, visible: boolean, buildOnly: boolean) => {
      const m = new Mesh(name, t.scene);
      m.metadata = { buildOnly };
      m.isVisible = visible;
      return m;
    };
    const meshes = [make('griff', true, true), make('aus', false, true), make('haus', true, false)];
    const layer = UtilityLayerRenderer.DefaultUtilityLayer;
    const during: boolean[][] = [];
    t.scene.onBeforeRenderObservable.add(() => void during.push([...meshes.map((m) => m.isVisible), layer.shouldRender]));
    await captureView(t.ctx, req);
    expect(during.length).toBeGreaterThan(0);
    for (const d of during) expect(d).toEqual([false, false, true, false]);
    expect(meshes.map((m) => m.isVisible)).toEqual([true, false, true]);
    expect(layer.shouldRender).toBe(true);
  });

  it('gleichzeitige Aufrufe laufen nacheinander', async () => {
    const t = canvasSetup();
    const [a, b] = await Promise.all([captureView(t.ctx, req), captureView(t.ctx, { ...req, view: 'iso' })]);
    expect([a, b]).toEqual(['TEVJTg==', 'TEVJTg==']);
    expect(read).toHaveLength(2);
  });
});
