/**
 * Screenshot der Welt für die KI („look“). Rendert mit einer eigenen, kurzlebigen Kamera in eine Textur;
 * die Spielkamera bleibt unverändert. Ergebnis: Base64-JPEG ohne Präfix.
 */
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateScreenshotUsingRenderTarget } from '@babylonjs/core/Misc/screenshotTools';
import type { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture';
import { AI_LIMITS } from '../../../shared/aiTools';
import type { Vec3 } from '../../../shared/types';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { GameContext } from '../../core/context';
import { TRANSIENT_CAMERA_PREFIX } from '../../engine/environment/post/transient';

export const VIEW_NAMES = ['front', 'back', 'left', 'right', 'top', 'iso'] as const;
export type ViewName = (typeof VIEW_NAMES)[number];

export interface ViewRequest {
  center: Vec3;
  /** Radius der Kugel um das Ziel, die ins Bild passen soll (Meter). */
  radius: number;
  view: ViewName;
  /** Kameraabstand in Metern; fehlt er, wird er aus dem Radius berechnet. */
  distance?: number;
  /** Zwei Ansichten nebeneinander in einem Bild (ersetzt `view`). */
  views?: [ViewName, ViewName];
  /** Entity-ids, die farbig hervorgehoben werden. */
  highlight?: string[];
  /**
   * Freie Kamera: Standpunkt (Augenpunkt) in der Welt. Dann blickt die Kamera von hier auf `lookAt`
   * (statt als Orbit-Kamera um `center` zu kreisen); `view`, `views` und `distance` gelten nicht.
   */
  eye?: Vec3;
  /** Blickziel der freien Kamera. */
  lookAt?: Vec3;
  /** Bildwinkel der freien Kamera in Grad (senkrecht). */
  fovDeg?: number;
}

export const FREE_FOV_DEFAULT = 70;

/** Blickwinkel der Orbit-Kamera: alpha um die Y-Achse (von +X aus), beta von oben (0) nach unten. */
export function viewAngles(view: ViewName): { alpha: number; beta: number } {
  switch (view) {
    case 'front':
      return { alpha: -Math.PI / 2, beta: 1.2 }; // Kamera bei −Z
    case 'back':
      return { alpha: Math.PI / 2, beta: 1.2 }; // Kamera bei +Z
    case 'left':
      return { alpha: Math.PI, beta: 1.2 }; // Kamera bei −X
    case 'right':
      return { alpha: 0, beta: 1.2 }; // Kamera bei +X
    case 'top':
      return { alpha: -Math.PI / 2, beta: 0.05 };
    default:
      return { alpha: -Math.PI / 4, beta: 1.0 }; // schräg von −Z/+X
  }
}

export const CAPTURE_FOV = 0.9;

export function cameraDistance(radius: number, distance?: number): number {
  if (distance !== undefined && Number.isFinite(distance)) return Math.min(200, Math.max(2, distance));
  // So weit weg, dass die Kugel mit etwas Rand ins Bild passt.
  const fit = radius / Math.sin(CAPTURE_FOV / 2);
  return Math.min(200, Math.max(5, fit * 1.15));
}

/** So lange darf Babylon höchstens auf „alles bereit“ warten; währenddessen steht das Spielbild still. */
export const SHOT_TIMEOUT_MS = 8000;
let busy = false;

/** Objekte, die gerade noch laden (Modelle, Texturen) oder deren Material nicht bereit ist, blockieren den Screenshot nicht. */
export function keepReadyMeshes(texture: Pick<RenderTargetTexture, 'renderList'>): void {
  const list = texture.renderList ?? [];
  // isReady(false): nur Geometrie und Material. Die vollständige Prüfung (true) schließt Effekt-Ebenen und Schatten ein,
  // ist kurz nach Änderungen oft „nicht bereit“ und warf so zeitweise Himmel und Insel aus der Aufnahme (schwarzes Bild).
  texture.renderList = list.filter((m) => !m.isEnabled() || m.isReady(false));
}

/**
 * Eine Aufnahme mit Zeitgrenze. Nicht die Async-Variante von Babylon: Die meldet eine Zeitüberschreitung nie zurück
 * (das Versprechen bleibt offen), während das Spielbild bis zu 30 s einfriert.
 * antialiasing = false: Babylons Screenshot-FXAA hängt sich an `scene.activeCamera` (die Spielkamera!) und blieb nach
 * Abbrüchen dort; die Screenshot-Kamera bekommt das FXAA der Haupt-Pipeline ohnehin mit.
 */
function shoot(ctx: Pick<GameContext, 'engine'>, camera: ArcRotateCamera, width: number, height: number): Promise<string | null> {
  if (busy) return Promise.resolve(null); // Babylon unterstützt keine gleichzeitigen Aufnahmen
  busy = true;
  return new Promise<string | null>((resolve) => {
    let done = false;
    const finish = (value: string | null) => {
      if (done) return;
      done = true;
      busy = false;
      clearTimeout(guard);
      resolve(value);
    };
    // Sicherheitsnetz, falls Babylon weder Ergebnis noch Zeitüberschreitung meldet.
    const guard = setTimeout(() => finish(null), SHOT_TIMEOUT_MS + 2000);
    try {
      CreateScreenshotUsingRenderTarget(
        ctx.engine,
        camera,
        { width, height },
        (data) => finish(typeof data === 'string' ? data : null),
        'image/jpeg',
        1,
        false,
        undefined,
        false,
        false,
        true,
        0.72,
        keepReadyMeshes,
        undefined,
        SHOT_TIMEOUT_MS,
        () => finish(null),
      );
    } catch {
      finish(null);
    }
  });
}

/**
 * Kurzlebige Kamera für die Aufnahme. Immer eine Orbit-Kamera (wie die Spielkamera): Mit einer FreeCamera blieb das
 * Bild in Cloudparty schwarz. Für die freie Kamera wird sie per `setPosition` genau an den Standpunkt gelegt und blickt
 * auf `lookAt`. Clip-Ebenen wie bei der Spielkamera: Himmel und Insel reichen weit hinaus (mit maxZ 2000 fehlten Boden
 * oder das ganze Bild war schwarz).
 */
function makeCamera(ctx: Pick<GameContext, 'scene'>, req: ViewRequest, view: ViewName): ArcRotateCamera {
  // Präfix: Post-Effekte erkennen die kurzlebige Kamera und lassen die Spielkamera in Ruhe.
  const name = `${TRANSIENT_CAMERA_PREFIX}look`;
  const game = ctx.scene.activeCamera;
  const minZ = game ? Math.min(0.1, game.minZ) : 0.1;
  const maxZ = game ? Math.max(4000, game.maxZ) : 4000;
  let camera: ArcRotateCamera;
  if (req.eye) {
    const target = req.lookAt ?? [req.eye[0], req.eye[1], req.eye[2] + 1];
    camera = new ArcRotateCamera(name, 0, Math.PI / 2, 1, new Vector3(...target), ctx.scene);
    camera.lowerRadiusLimit = null;
    camera.upperRadiusLimit = null;
    camera.setPosition(new Vector3(...req.eye));
    camera.fov = (Math.min(120, Math.max(20, req.fovDeg ?? FREE_FOV_DEFAULT)) * Math.PI) / 180;
  } else {
    const { alpha, beta } = viewAngles(view);
    camera = new ArcRotateCamera(name, alpha, beta, cameraDistance(req.radius, req.distance), new Vector3(...req.center), ctx.scene);
    camera.fov = CAPTURE_FOV;
  }
  camera.minZ = minZ;
  camera.maxZ = maxZ;
  return camera;
}

async function renderView(ctx: Pick<GameContext, 'scene' | 'engine'>, req: ViewRequest, view: ViewName, width: number, height: number): Promise<string | null> {
  const camera = makeCamera(ctx, req, view);
  try {
    const url = await shoot(ctx, camera, width, height);
    const m = url ? /^data:image\/jpeg;base64,(.+)$/.exec(url) : null;
    return m ? m[1] : null;
  } catch {
    return null;
  } finally {
    camera.dispose();
    // Babylon schaltet während der Aufnahme das normale Zeichnen ab; nach Fehlern oder Abbruch nie so stehen lassen.
    ctx.engine.skipFrameRender = false;
  }
}

function loadImage(base64: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Bild nicht lesbar'));
    img.src = `data:image/jpeg;base64,${base64}`;
  });
}

/** Zwei JPEGs (Base64) nebeneinander zu einem Bild zusammenfügen. */
async function stitch(a: string, b: string, width: number, height: number): Promise<string | null> {
  try {
    const [ia, ib] = await Promise.all([loadImage(a), loadImage(b)]);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const g = canvas.getContext('2d');
    if (!g) return null;
    g.drawImage(ia, 0, 0, width / 2, height);
    g.drawImage(ib, width / 2, 0, width / 2, height);
    g.fillStyle = '#ffffff';
    g.fillRect(width / 2 - 1, 0, 2, height);
    const m = /^data:image\/jpeg;base64,(.+)$/.exec(canvas.toDataURL('image/jpeg', 0.72));
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

/** Markiert die Meshes der Objekte farbig und gibt eine Funktion zurück, die alles zurücksetzt. */
function highlightEntities(ctx: Pick<GameContext, 'entityNodes'>, ids: readonly string[]): () => void {
  const saved: Array<{ mesh: AbstractMesh; overlay: boolean; color: Color3; alpha: number }> = [];
  for (const id of ids.slice(0, 400)) {
    const node = ctx.entityNodes?.get(id);
    if (!node) continue;
    const meshes = [...node.getChildMeshes(false)] as AbstractMesh[];
    if (typeof (node as AbstractMesh).getTotalVertices === 'function') meshes.push(node as AbstractMesh);
    for (const mesh of meshes) {
      saved.push({ mesh, overlay: mesh.renderOverlay, color: mesh.overlayColor, alpha: mesh.overlayAlpha });
      mesh.renderOverlay = true;
      mesh.overlayColor = new Color3(1, 0.15, 0.75);
      mesh.overlayAlpha = 0.4;
    }
  }
  return () => {
    for (const s of saved) {
      s.mesh.renderOverlay = s.overlay;
      s.mesh.overlayColor = s.color;
      s.mesh.overlayAlpha = s.alpha;
    }
  };
}

export async function captureView(ctx: Pick<GameContext, 'scene' | 'engine' | 'entityNodes'>, req: ViewRequest): Promise<string | null> {
  const restore = req.highlight && req.highlight.length > 0 ? highlightEntities(ctx, req.highlight) : () => {};
  try {
    const W = AI_LIMITS.screenshotWidth;
    const H = AI_LIMITS.screenshotHeight;
    if (req.views && !req.eye) {
      const a = await renderView(ctx, req, req.views[0], W / 2, H);
      const b = await renderView(ctx, req, req.views[1], W / 2, H);
      if (a && b) return (await stitch(a, b, W, H)) ?? a;
      return a ?? b;
    }
    return await renderView(ctx, req, req.view, W, H);
  } finally {
    restore();
  }
}
