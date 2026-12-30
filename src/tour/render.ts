/**
 * Bilder einer Kamerafahrt Bild für Bild zeichnen (Vorschaubogen und Video). Solange eine Sitzung offen ist, ruht die
 * normale Bildschleife und die Spieluhr steht; `frame` stellt sie weiter und zeichnet genau ein Bild auf die Leinwand.
 * Braucht keine Bildschleife des Browsers, läuft also auch im verdeckten Tab weiter.
 */
import type { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { TourPose } from '../../shared/tour';
import { createCameraNow, hideBuildHelpers, lockCaptures, readyFor } from '../ai/core/capture';
import { gameClock } from '../core/clock';
import type { GameContext } from '../core/context';
import { avatarView } from '../engine/avatar/view';
import { FULL_TRANSIENT_CAMERA_PREFIX } from '../engine/environment/post/transient';

const READY_TIMEOUT_MS = 12_000;
/** Bilder ohne Zeitfortschritt nach einem Schnitt: Schatten, Spiegel und die Auswahl der Lampen brauchen Vorlauf. */
const SETTLE_FRAMES = 6;

const cameras = new WeakMap<Scene, ArcRotateCamera>();
/** Eigene Kamera mit allen Effekten; bleibt bestehen (siehe makeCamera in ai/core/capture.ts). */
export function tourCamera(scene: Scene): ArcRotateCamera {
  let camera = cameras.get(scene);
  if (!camera || camera.isDisposed()) {
    camera = createCameraNow(`${FULL_TRANSIENT_CAMERA_PREFIX}tour`, scene);
    camera.lowerRadiusLimit = null;
    camera.upperRadiusLimit = null;
    camera.lowerBetaLimit = null;
    camera.upperBetaLimit = null;
    camera.minZ = 0.05;
    camera.maxZ = 4000;
    cameras.set(scene, camera);
  }
  return camera;
}
export function applyPose(camera: ArcRotateCamera, pose: TourPose): void {
  camera.setTarget(new Vector3(...pose.target));
  camera.setPosition(new Vector3(...pose.pos));
  camera.fov = (pose.fov * Math.PI) / 180;
  camera.computeWorldMatrix();
  camera.getViewMatrix(true);
}

/** Lässt den Browser kurz arbeiten; Nachrichten sind auch im verdeckten Tab nicht gedrosselt. */
export function yieldNow(): Promise<void> {
  return new Promise((r) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      r();
    };
    port2.postMessage(0);
  });
}

export interface RenderSession {
  canvas: HTMLCanvasElement;
  /** Zeit um `ms` weiterstellen und zeichnen. `settle`: nach einem Sprung der Kamera erst einschwingen lassen. */
  frame(pose: TourPose, ms: number, settle: boolean): Promise<void>;
  close(): void;
}

export async function openRenderSession(ctx: GameContext, width: number, height: number, reason: string): Promise<RenderSession> {
  const unlock = await lockCaptures(reason);
  const { scene } = ctx;
  // Zeitmessung und Animationszeit gehören Babylon; für die Dauer der Sitzung liefern sie die feste Bildzeit.
  const engine = ctx.engine as GameContext['engine'] & { getDeltaTime(): number };
  const timed = scene as Scene & { _animate(ms?: number): void };
  const canvas = engine.getRenderingCanvas() as HTMLCanvasElement;
  const camera = tourCamera(scene);
  const loops = [...engine.activeRenderLoops];
  const figure = avatarView.getState().figure;
  const css = { fit: canvas.style.objectFit, background: canvas.style.background };
  const wasSkip = engine.skipFrameRender;
  let delta = 1;
  let closed = false;

  engine.stopRenderLoop();
  gameClock.hold();
  avatarView.setState({ figure: 'hidden' });
  engine.getDeltaTime = () => delta;
  timed._animate = () => (Object.getPrototypeOf(scene) as typeof timed)._animate.call(scene, delta);
  canvas.style.objectFit = 'contain';
  canvas.style.background = '#000';

  const draw = (pose: TourPose, ms: number) => {
    delta = Math.max(0.001, ms);
    // Fenstergröße kann sich zwischendurch ändern und die Leinwand zurücksetzen.
    if (engine.getRenderWidth() !== width || engine.getRenderHeight() !== height) engine.setSize(width, height, true);
    const previous = scene.activeCamera;
    const previousAll = scene.activeCameras ? [...scene.activeCameras] : null;
    const showHelpers = hideBuildHelpers(scene);
    try {
      engine.skipFrameRender = false;
      applyPose(camera, pose);
      if (previousAll?.length) scene.activeCameras = [camera];
      scene.activeCamera = camera;
      scene.render();
    } finally {
      showHelpers();
      if (previousAll) scene.activeCameras = previousAll;
      scene.activeCamera = previous;
    }
  };
  const isReady = (waited: number): boolean => {
    const previous = scene.activeCamera;
    scene.activeCamera = camera;
    try {
      return readyFor(ctx, camera, waited);
    } finally {
      scene.activeCamera = previous;
    }
  };

  return {
    canvas,
    async frame(pose, ms, settle) {
      if (closed) throw new Error('Die Aufnahme wurde beendet.');
      if (ms > 0) await gameClock.step(ms);
      if (settle) {
        const started = Date.now();
        draw(pose, 0);
        while (!isReady(Date.now() - started) && Date.now() - started < READY_TIMEOUT_MS) {
          await new Promise((r) => setTimeout(r, 30));
          draw(pose, 0);
        }
        for (let i = 0; i < SETTLE_FRAMES; i++) draw(pose, 0);
      }
      draw(pose, ms);
    },
    close() {
      if (closed) return;
      closed = true;
      delete (engine as Partial<typeof engine>).getDeltaTime;
      delete (timed as Partial<typeof timed>)._animate;
      engine.skipFrameRender = wasSkip;
      gameClock.release();
      avatarView.setState({ figure });
      canvas.style.objectFit = css.fit;
      canvas.style.background = css.background;
      engine.resize(true);
      for (const loop of loops) engine.runRenderLoop(loop);
      unlock();
    },
  };
}
