/**
 * Screenshot der Welt für die KI („look“). Rendert mit einer eigenen, kurzlebigen Kamera in eine Textur;
 * die Spielkamera bleibt unverändert. Ergebnis: Base64-JPEG ohne Präfix.
 */
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import type { Scene } from '@babylonjs/core/scene';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { CreateScreenshotUsingRenderTarget } from '@babylonjs/core/Misc/screenshotTools';
import type { RenderTargetTexture } from '@babylonjs/core/Materials/Textures/renderTargetTexture';
import { AI_LIMITS } from '../../../shared/aiTools';
import type { Vec3 } from '../../../shared/types';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Plane } from '@babylonjs/core/Maths/math.plane';
import type { Material } from '@babylonjs/core/Materials/material';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { TimingTools } from '@babylonjs/core/Misc/timingTools';
import { UtilityLayerRenderer } from '@babylonjs/core/Rendering/utilityLayerRenderer';
import type { GameContext } from '../../core/context';
import { HighlightProxies } from '../../world/highlightProxy';
import { FULL_TRANSIENT_CAMERA_PREFIX, TRANSIENT_CAMERA_PREFIX } from '../../engine/environment/post/transient';
import { isBuildOnly } from '../../world/entities/parts';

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
  /** Nur diese Entity-ids zeigen (Umgebung wie Insel und Himmel bleibt), alle anderen Objekte für die Aufnahme ausblenden. */
  isolate?: string[];
  /** Diese Entity-ids für die Aufnahme ausblenden. */
  hide?: string[];
  /** Schnittansicht: alles oberhalb dieser Höhe (Meter) ausblenden; schneidende Teile werden per Clip-Ebene gekappt. */
  cutAbove?: number;
}

/** Verständlicher Grund, warum eine Aufnahme nicht möglich ist (wird dem Modell als Text gemeldet). */
export class CaptureError extends Error {}

export const SCENE_LOADING_TEXT =
  'Die Szene lädt noch (keine aktive Kamera oder Objekte werden noch aufgebaut). Warte einen Moment und versuche look dann noch einmal; arbeite bis dahin mit get_world weiter.';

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
  // Baumodus-Hilfen (Griffe, Marker) gehören nicht in die Aufnahme.
  texture.renderList = list.filter((m) => !isBuildOnly(m) && (!m.isEnabled() || m.isReady(false)));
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

/** Aufnahmekameras je Szene: [ohne Zusatzeffekte, mit allen Effekten]. */
const captureCameras = new WeakMap<Scene, { bare?: ArcRotateCamera; full?: ArcRotateCamera }>();

/**
 * Legt eine Kamera an und meldet sie sofort bei der Nachbearbeitung an. Babylon verschickt `onNewCameraAddedObservable` erst
 * über einen Zeitgeber; bis dahin fehlen der Kamera alle Effekte. Eine Aufnahme direkt danach war zu dunkel oder ließ (mit
 * Verdeckung) das alte Bild der Spielkamera auf der Leinwand stehen. Im verborgenen Tab käme die Meldung noch viel später.
 */
export function createCameraNow(name: string, scene: Scene): ArcRotateCamera {
  const later = TimingTools.SetImmediate;
  const actions: Array<() => void> = [];
  TimingTools.SetImmediate = (action) => void actions.push(action);
  try {
    return new ArcRotateCamera(name, 0, 1, 10, Vector3.Zero(), scene);
  } finally {
    TimingTools.SetImmediate = later;
    for (const action of actions) action();
  }
}

/**
 * Kamera für die Aufnahme. Sie bleibt bestehen und wird wiederverwendet: Babylon merkt sich Kameras in den
 * Nachbearbeitungs-Pipelines nach NAMEN. Eine neue Kamera gleichen Namens bekam ab der zweiten Aufnahme gar keine
 * Nachbearbeitung mehr (falsche Belichtung, Treppenkanten). Außerdem entfällt der Umbau der Pipelines pro Bild.
 * Immer eine Orbit-Kamera (wie die Spielkamera): Mit einer FreeCamera blieb das Bild schwarz. Für die freie Kamera wird
 * sie per `setPosition` genau an den Standpunkt gelegt. Clip-Ebenen wie bei der Spielkamera: Himmel und Insel reichen
 * weit hinaus (mit maxZ 2000 fehlten Boden oder das ganze Bild).
 */
function makeCamera(ctx: Pick<GameContext, 'scene'>, req: ViewRequest, view: ViewName, full = false): ArcRotateCamera {
  const slot = full ? 'full' : 'bare';
  const cams = captureCameras.get(ctx.scene) ?? {};
  captureCameras.set(ctx.scene, cams);
  let camera = cams[slot];
  if (!camera || camera.isDisposed()) {
    // Präfix: Post-Effekte erkennen die Aufnahmekamera schon beim Anmelden.
    camera = createCameraNow(`${full ? FULL_TRANSIENT_CAMERA_PREFIX : TRANSIENT_CAMERA_PREFIX}look`, ctx.scene);
    camera.lowerRadiusLimit = null;
    camera.upperRadiusLimit = null;
    cams[slot] = camera;
  }
  const game = ctx.scene.activeCamera;
  if (req.eye) {
    camera.setTarget(new Vector3(...(req.lookAt ?? [req.eye[0], req.eye[1], req.eye[2] + 1])));
    camera.setPosition(new Vector3(...req.eye));
    camera.fov = (Math.min(120, Math.max(20, req.fovDeg ?? FREE_FOV_DEFAULT)) * Math.PI) / 180;
  } else {
    const { alpha, beta } = viewAngles(view);
    camera.setTarget(new Vector3(...req.center));
    camera.alpha = alpha;
    camera.beta = beta;
    camera.radius = cameraDistance(req.radius, req.distance);
    camera.fov = CAPTURE_FOV;
  }
  camera.minZ = game ? Math.min(0.1, game.minZ) : 0.1;
  camera.maxZ = game ? Math.max(4000, game.maxZ) : 4000;
  camera.computeWorldMatrix();
  camera.getViewMatrix(true);
  return camera;
}

/** Bis hierhin wartet eine Aufnahme auf die ganze Szene (alle Meshes, Ebenen, Partikel). */
export const READY_WAIT_MS = 2500;
/** Bis hierhin wartet sie noch auf die Meshes der gebauten Objekte; danach fehlen hängende Teile im Bild. */
export const ENTITY_WAIT_MS = 8000;
/** Zeitrahmen aller Ansichten eines Aufrufs auf dem Hauptweg; mit dem Ersatzweg bleibt look unter TOOL_TIMEOUT_MS.look. */
export const CANVAS_WAIT_MS = 12_000;

const windowHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';

/** Gibt kurz ab. In verborgenen Tabs sind Zeitgeber auf 1 s (später 1 min) gedrosselt, Nachrichten nicht. */
function breathe(): Promise<void> {
  if (!windowHidden()) return new Promise((r) => setTimeout(r, 40));
  return new Promise((r) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      r();
    };
    port2.postMessage(0);
  });
}

/**
 * Blendet alles aus, was nur beim Bauen hilft (Marker, Griffe, Grundriss, Gizmos, Auswahlrahmen), und gibt eine Funktion
 * zurück, die den vorigen Zustand exakt wiederherstellt. Nur innerhalb eines Abschnitts ohne `await` verwenden.
 */
export function hideBuildHelpers(scene: Scene): () => void {
  const meshes = scene.meshes.filter((m) => m.isVisible && isBuildOnly(m));
  const gizmoLayers = [UtilityLayerRenderer._DefaultUtilityLayer, UtilityLayerRenderer._DefaultKeepDepthUtilityLayer].filter(
    (l): l is UtilityLayerRenderer => !!l && l.originalScene === scene && l.shouldRender,
  );
  const highlights = (scene.effectLayers ?? []).filter((l) => l.isEnabled && l.name.startsWith('build.'));
  for (const m of meshes) m.isVisible = false;
  for (const l of gizmoLayers) l.shouldRender = false;
  for (const l of highlights) l.isEnabled = false;
  return () => {
    for (const m of meshes) m.isVisible = true;
    for (const l of gizmoLayers) l.shouldRender = true;
    for (const l of highlights) l.isEnabled = true;
  };
}

/**
 * Ist die Szene für diese Kamera zeichenbereit? Die Nachbearbeitung ist Pflicht: Fehlt ein Effekt, zeichnet Babylon nichts
 * auf die Leinwand und dort steht weiter das Bild der Spielkamera. Ab READY_WAIT_MS genügen die Meshes der Objekte, ab
 * ENTITY_WAIT_MS nur noch die Nachbearbeitung (z. B. wenn ein Modell nie fertig lädt).
 */
export function readyFor(ctx: Pick<GameContext, 'scene' | 'engine' | 'entityNodes'>, camera: ArcRotateCamera, waited: number): boolean {
  const { scene, engine } = ctx;
  scene.incrementRenderId(); // sonst gilt das Prüfergebnis des letzten Bildes weiter
  const all = scene.isReady(false); // auch bei „nein“ aufrufen: stößt das Übersetzen aller Materialien an
  if (!camera.isReady(true)) return false;
  // Eigene Render-Ziele der Kamera (Sonnenstrahlen): sonst fehlen dort die Verdecker.
  const targets = camera.customRenderTargets.every((t) => t.isReadyForRendering());
  if (all && targets) return true;
  if (waited < READY_WAIT_MS) return false;
  if (waited >= ENTITY_WAIT_MS) return true;
  const pass = engine.currentRenderPassId;
  engine.currentRenderPassId = camera.renderPassId;
  try {
    for (const node of ctx.entityNodes?.values() ?? []) {
      for (const m of meshesOf(node)) if (m.isEnabled() && m.isVisible && !m.isReady(true)) return false;
    }
    return true;
  } finally {
    engine.currentRenderPassId = pass;
  }
}

/** Schneidet die Leinwand mittig auf das Zielformat zu. */
function readCanvas(canvas: HTMLCanvasElement, width: number, height: number): string | null {
  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  const g = out.getContext('2d');
  if (!g) return null;
  const scale = Math.max(width / canvas.width, height / canvas.height);
  const sw = width / scale;
  const sh = height / scale;
  g.drawImage(canvas, (canvas.width - sw) / 2, (canvas.height - sh) / 2, sw, sh, 0, 0, width, height);
  return out.toDataURL('image/jpeg', 0.72);
}

/**
 * Weg 1 (Standard): normales Bild über die Haupt-Leinwand. Die Aufnahmekamera wird aktive Kamera, die Szene wird regulär
 * gezeichnet (wie bei Babylons CreateScreenshot; braucht keine Bildschleife, geht also auch im verborgenen Tab), die
 * Leinwand ausgelesen (preserveDrawingBuffer) und zugeschnitten.
 * Umstellen, Zeichnen, Auslesen und Zurückstellen laufen ohne `await`: Wird gewartet, ist die Spielkamera aktiv und
 * Spielschleife, Avatar- oder Baukamera können nicht dazwischenkommen.
 */
async function canvasShot(ctx: Pick<GameContext, 'scene' | 'engine' | 'entityNodes'>, camera: ArcRotateCamera, width: number, height: number, until: number): Promise<string | null> {
  const { scene, engine } = ctx;
  const canvas = engine.getRenderingCanvas();
  if (!canvas || !canvas.width || !canvas.height) return null;
  const started = Date.now();

  /** Ein Versuch: Bild, 'warten' (noch nicht bereit) oder null (nicht lesbar). */
  const attempt = (first: boolean): string | 'warten' | null => {
    const previous = scene.activeCamera;
    const prevCams = scene.activeCameras ? [...scene.activeCameras] : null;
    const wasSkip = engine.skipFrameRender;
    const showHelpers = hideBuildHelpers(scene);
    const draw = () => {
      // Vor jedem Bild neu setzen: Handler der Szene dürfen die Kamera im letzten Bild umgestellt haben.
      if (prevCams && prevCams.length > 0) scene.activeCameras = [camera];
      scene.activeCamera = camera;
      scene.render();
      return scene.activeCamera === camera;
    };
    try {
      engine.skipFrameRender = false;
      if (first) draw(); // legt Puffer und Effekte dieser Kamera an
      scene.activeCamera = camera;
      const ready = () => readyFor(ctx, camera, Date.now() - started);
      if (!ready()) return 'warten';
      // Mehrere Bilder: Schatten, Spiegel und Verdeckung brauchen Vorlauf. Danach erneut prüfen, ob dabei etwas Neues entstand.
      let own = true;
      for (let i = 0; i < 3; i++) own = draw();
      if (!own || !ready()) return 'warten';
      return readCanvas(canvas, width, height);
    } finally {
      showHelpers();
      if (prevCams) scene.activeCameras = prevCams;
      scene.activeCamera = previous;
      engine.skipFrameRender = wasSkip;
    }
  };

  try {
    for (let first = true; ; first = false) {
      const result = attempt(first);
      if (result !== 'warten') return result;
      if (Date.now() >= until) return null;
      await breathe();
      if (scene.isDisposed || camera.isDisposed()) return null;
    }
  } catch {
    return null;
  }
}

/** Mittlere Helligkeit (0–255) eines JPEG-Bildes, grob abgetastet; null, wenn nicht lesbar. */
export async function meanBrightness(base64: string): Promise<number | null> {
  try {
    const img = await loadImage(base64);
    const c = document.createElement('canvas');
    c.width = 32;
    c.height = 18;
    const g = c.getContext('2d');
    if (!g) return null;
    g.drawImage(img, 0, 0, 32, 18);
    const d = g.getImageData(0, 0, 32, 18).data;
    let sum = 0;
    for (let i = 0; i < d.length; i += 4) sum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    return sum / (d.length / 4);
  } catch {
    return null;
  }
}
/** Unter dieser mittleren Helligkeit gilt ein Bild als schwarz (fehlgeschlagene Aufnahme). */
export const BLACK_THRESHOLD = 6;

const b64 = (url: string | null): string | null => {
  const m = url ? /^data:image\/jpeg;base64,(.+)$/.exec(url) : null;
  return m ? m[1] : null;
};

async function renderView(ctx: Pick<GameContext, 'scene' | 'engine' | 'entityNodes'>, req: ViewRequest, view: ViewName, width: number, height: number, until: number): Promise<string | null> {
  // Voll-Kamera: dieselben Effekte (Verdeckung, Look) wie im Spielbild des Nutzers.
  try {
    // Erst die Haupt-Leinwand (echtes Bild mit allen Effekten), bei schwarzem Ergebnis die Render-Textur als Ersatz.
    const first = b64(await canvasShot(ctx, makeCamera(ctx, req, view, true), width, height, until));
    const firstOk = first ? ((await meanBrightness(first)) ?? 255) >= BLACK_THRESHOLD : false;
    if (first && firstOk) return first;
    // Der Ersatzweg wartet auf Zeitgeber und die Bildschleife: im verborgenen Tab sinnlos, ohne Restzeit ebenso.
    if (windowHidden() || Date.now() > until) return null;
    const second = b64(await shoot(ctx, makeCamera(ctx, req, view), width, height));
    if (second && ((await meanBrightness(second)) ?? 255) >= BLACK_THRESHOLD) return second;
    return null; // beide Wege schwarz oder leer: lieber ehrlich scheitern als ein schwarzes Bild liefern
  } catch {
    return null;
  } finally {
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

/**
 * Markiert die Meshes der Objekte farbig und gibt eine Funktion zurück, die alles zurücksetzt. Über Hilfs-Meshes statt
 * `renderOverlay`: das wirkt bei Instanzen nicht und folgt nicht dem Warten auf fertige Materialien (`scene.isReady`).
 */
function highlightEntities(ctx: Pick<GameContext, 'scene' | 'entityNodes'>, ids: readonly string[]): () => void {
  const sources = ids.slice(0, 400).flatMap((id) => {
    const node = ctx.entityNodes?.get(id);
    return node ? meshesOf(node) : [];
  });
  if (sources.length === 0) return () => {};
  const proxies = new HighlightProxies(ctx.scene, sources, { color: new Color3(1, 0.15, 0.75), alpha: 0.4 });
  return () => proxies.dispose();
}

function meshesOf(node: TransformNode): AbstractMesh[] {
  const meshes = [...node.getChildMeshes(false)] as AbstractMesh[];
  if (typeof (node as AbstractMesh).getTotalVertices === 'function') meshes.push(node as AbstractMesh);
  return meshes;
}

function materialsOf(mesh: AbstractMesh): Material[] {
  const m = mesh.material;
  if (!m) return [];
  const subs = (m as Material & { subMaterials?: Array<Material | null> }).subMaterials;
  return subs ? subs.filter((x): x is Material => !!x) : [m];
}

/**
 * Blendet für die Aufnahme Objekte aus (isolate, hide, cutAbove) und gibt eine Funktion zurück, die alles exakt
 * wiederherstellt (Sichtbarkeit und Clip-Ebenen der Materialien). Nur Entity-Meshes sind betroffen; Insel, Himmel
 * und Wasser der Umgebung bleiben sichtbar. `straddling` = Meshes, die von der Schnittebene geteilt werden.
 */
export function applyCaptureFilter(
  ctx: Pick<GameContext, 'entityNodes'>,
  req: Pick<ViewRequest, 'isolate' | 'hide' | 'cutAbove'>,
): { restore: () => void; straddling: AbstractMesh[] } {
  const visibility = new Map<AbstractMesh, boolean>();
  const clips = new Map<Material, Plane | null | undefined>();
  const straddling: AbstractMesh[] = [];
  const nodes = ctx.entityNodes ?? new Map<string, TransformNode>();
  const keep = req.isolate && req.isolate.length > 0 ? new Set(req.isolate) : null;
  // Meshes isolierter Objekte bleiben sichtbar, auch wenn sie unter einem ausgeblendeten Elternobjekt hängen.
  const kept = new Set<AbstractMesh>();
  if (keep) for (const id of keep) {
    const node = nodes.get(id);
    if (node) for (const mesh of meshesOf(node)) kept.add(mesh);
  }
  const hideMesh = (mesh: AbstractMesh, force = false) => {
    if (!force && kept.has(mesh)) return;
    if (!visibility.has(mesh)) visibility.set(mesh, mesh.isVisible);
    mesh.isVisible = false;
  };
  const hidden = new Set(req.hide ?? []);
  const cut = req.cutAbove !== undefined && Number.isFinite(req.cutAbove) ? req.cutAbove : undefined;
  const plane = cut !== undefined ? new Plane(0, 1, 0, -cut) : null; // verwirft Punkte mit y > cut
  for (const [id, node] of nodes) {
    const meshes = meshesOf(node);
    if (hidden.has(id) || (keep && !keep.has(id))) {
      for (const mesh of meshes) hideMesh(mesh, hidden.has(id));
      continue;
    }
    if (cut === undefined || !plane) continue;
    for (const mesh of meshes) {
      if (!mesh.isVisible) continue;
      mesh.computeWorldMatrix(true);
      const box = mesh.getBoundingInfo().boundingBox;
      if (box.minimumWorld.y >= cut) hideMesh(mesh, true);
      else if (box.maximumWorld.y > cut) {
        straddling.push(mesh);
        for (const mat of materialsOf(mesh)) {
          if (clips.has(mat)) continue;
          clips.set(mat, mat.clipPlane);
          mat.clipPlane = plane;
          mat.markDirty(true);
        }
      }
    }
  }
  return {
    straddling,
    restore: () => {
      for (const [mesh, v] of visibility) mesh.isVisible = v;
      for (const [mat, c] of clips) {
        mat.clipPlane = c ?? null;
        mat.markDirty(true);
      }
    },
  };
}

let queue: Promise<unknown> = Promise.resolve();
/** Gesetzt, solange Kamerafahrt-Bilder oder ein Video entstehen: Einzelaufnahmen scheitern dann sofort statt zu warten. */
let lockedBy: string | null = null;

/** Hält alle Einzelaufnahmen an, bis die zurückgegebene Funktion gerufen wird (wartet laufende ab). */
export async function lockCaptures(reason: string): Promise<() => void> {
  if (lockedBy) throw new CaptureError(lockedBy);
  lockedBy = reason;
  await queue;
  return () => {
    lockedBy = null;
  };
}

/** Aufnahme; gleichzeitige Aufrufe laufen nacheinander (gemeinsame Kamera, Filter und Markierungen). */
export function captureView(ctx: Pick<GameContext, 'scene' | 'engine' | 'entityNodes'>, req: ViewRequest): Promise<string | null> {
  if (lockedBy) return Promise.reject(new CaptureError(lockedBy));
  const run = queue.then(() => captureNow(ctx, req));
  queue = run.catch(() => undefined);
  return run;
}

async function captureNow(ctx: Pick<GameContext, 'scene' | 'engine' | 'entityNodes'>, req: ViewRequest): Promise<string | null> {
  if (!ctx.scene.activeCamera) throw new CaptureError(SCENE_LOADING_TEXT);
  const unhighlight = req.highlight && req.highlight.length > 0 ? highlightEntities(ctx, req.highlight) : () => {};
  const filter = req.isolate?.length || req.hide?.length || req.cutAbove !== undefined ? applyCaptureFilter(ctx, req) : null;
  const restore = () => {
    filter?.restore();
    unhighlight();
  };
  try {
    const until = Date.now() + CANVAS_WAIT_MS;
    const W = AI_LIMITS.screenshotWidth;
    const H = AI_LIMITS.screenshotHeight;
    if (req.views && !req.eye) {
      const a = await renderView(ctx, req, req.views[0], W / 2, H, until);
      const b = await renderView(ctx, req, req.views[1], W / 2, H, until);
      if (a && b) return (await stitch(a, b, W, H)) ?? a;
      return a ?? b;
    }
    return await renderView(ctx, req, req.view, W, H, until);
  } finally {
    restore();
  }
}
