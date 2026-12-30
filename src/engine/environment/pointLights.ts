/**
 * Unterstützung für Punktlichter (Laternen, Lichtquellen):
 * - Babylon beachtet pro Material standardmäßig nur 4 Lichter; Sonne und Himmelslicht belegen schon 2.
 *   Wir erlauben 8 und halten die nächsten MAX_POINT_LIGHTS Punktlichter eingeschaltet.
 * - Babylon wählt die Lichter sonst in Szenenreihenfolge, nicht nach Nähe. Darum schalten wir pro Bild
 *   die dem Betrachter nächsten gewollten Punktlichter ein und weiter entfernte aus.
 * - Damit beim Wechsel nichts aufblitzt, blendet das alte Licht erst aus und dann das neue ein (nach der Spieluhr,
 *   also auch im Video gleichmäßig). Bei Kamerawechsel oder Kamerasprung wird sofort umgeschaltet.
 * - Jedes Licht belegt im Shader einen Uniform-Block. Die Grafik erlaubt davon nur wenige (WebGL 2 mindestens 12);
 *   darüber lässt sich das Material nicht übersetzen und das Objekt fehlt im Bild. `lightLimitFor` hält das ein.
 * Ein Punktlicht gehört dazu, wenn es `metadata.cpMainLight` trägt (siehe Entity-Prefabs).
 */
import type { Camera } from '@babylonjs/core/Cameras/camera';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Material } from '@babylonjs/core/Materials/material';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import { gameClock } from '../../core/clock';
import type { GameContext } from '../../core/context';

/** Obergrenze für die Materialien (größte erlaubte Einstellung in quality.ts); die Zahl eingeschalteter Lichter folgt `ctx.quality.features().maxPointLights`. */
export const MAX_POINT_LIGHTS = 16;
/** Sonne + Himmelslicht + Punktlichter. */
export const MAX_LIGHTS_PER_MATERIAL = 2 + MAX_POINT_LIGHTS;
/** Dauer von Aus- bzw. Einblenden. */
const FADE_MS = 450;
/** Ab diesem Weg zwischen zwei Bildern (m) gilt die Kamera als gesprungen. */
const JUMP = 2.5;
/** Leuchtende Lichter gelten als etwas näher, damit zwei gleich weite nicht ständig tauschen. */
const KEEP = 0.9;

/** Uniform-Blöcke, die Szene, Mesh, Material und Reserve (Knochen, Vorpass) neben den Lichtern brauchen. */
const RESERVED_UNIFORM_BLOCKS = 4;
const GL_MAX_VERTEX_UNIFORM_BLOCKS = 0x8a2b;
const GL_MAX_FRAGMENT_UNIFORM_BLOCKS = 0x8a2d;

/** Höchstzahl Lichter je Material bei `blocks` erlaubten Uniform-Blöcken je Shader (unbekannt: WebGL-2-Mindestwert 12). */
export function lightLimitFor(blocks: number | null | undefined): number {
  const n = typeof blocks === 'number' && Number.isFinite(blocks) && blocks > 0 ? blocks : 12;
  return Math.max(4, Math.min(MAX_LIGHTS_PER_MATERIAL, Math.floor(n) - RESERVED_UNIFORM_BLOCKS));
}

/** Liest die Grenze der Grafik (kleinerer Wert aus Vertex- und Fragment-Shader). */
function uniformBlocks(scene: Scene): number | null {
  const gl = (scene.getEngine() as unknown as { _gl?: WebGL2RenderingContext })._gl;
  if (!gl || typeof gl.getParameter !== 'function') return null;
  const values = [GL_MAX_VERTEX_UNIFORM_BLOCKS, GL_MAX_FRAGMENT_UNIFORM_BLOCKS].map((key) => gl.getParameter(key) as unknown).filter((v): v is number => typeof v === 'number' && v > 0);
  return values.length > 0 ? Math.min(...values) : null;
}

export function raiseLightLimit(material: Material, limit = MAX_LIGHTS_PER_MATERIAL): void {
  if (material instanceof StandardMaterial || material instanceof PBRMaterial) material.maxSimultaneousLights = limit;
}

/**
 * Nächste Stärke 0…1 je Licht. Die nächsten `max` gewollten sollen leuchten; `step` ist der Anteil des Blendens, der
 * seit dem letzten Bild vergangen ist (Infinity: sofort). Nie leuchten mehr als `max` zugleich: neue warten auf Platz.
 */
export function stepWeights(entries: { distance: number; wanted: boolean; weight: number }[], max: number, step: number): number[] {
  const near = (e: (typeof entries)[number]) => (step !== Infinity && e.weight > 0 ? e.distance * KEEP : e.distance);
  const chosen = entries
    .map((_, i) => i)
    .filter((i) => entries[i].wanted)
    .sort((a, b) => near(entries[a]) - near(entries[b]))
    .slice(0, max);
  const target = new Set(chosen);
  // Ausgeschaltete (nicht gewollte) Lichter gehen sofort aus: das hat jemand so geschaltet.
  const next = entries.map((e, i) => (target.has(i) ? e.weight : e.wanted ? Math.max(0, e.weight - step) : 0));
  let free = max - next.filter((w) => w > 0).length;
  for (const i of chosen) {
    if (next[i] === 0 && free-- <= 0) continue;
    next[i] = Math.min(1, next[i] + step);
  }
  return next;
}

/** Schwächt das Licht nur beim Zeichnen; `intensity` gehört der Entity und bleibt unberührt. */
const weightOf = new WeakMap<PointLight, number>();
function setWeight(light: PointLight, weight: number): void {
  if (!weightOf.has(light)) {
    light.getScaledIntensity = () => {
      const w = weightOf.get(light) ?? 1;
      return PointLight.prototype.getScaledIntensity.call(light) * w * w * (3 - 2 * w);
    };
  }
  weightOf.set(light, weight);
}

export function installPointLightSupport(ctx: GameContext): () => void {
  const { scene, store } = ctx;
  const limit = lightLimitFor(uniformBlocks(scene));
  for (const material of scene.materials) raiseLightLimit(material, limit);
  const materialObserver = scene.onNewMaterialAddedObservable.add((material) => raiseLightLimit(material, limit));

  const lastPos = new Vector3();
  let lastCamera: Camera | null = null;
  let lastCount = -1;
  let lastTime = gameClock.now();
  const update = (scene: Scene) => {
    const maxLights = Math.max(0, Math.min(limit - 2, ctx.quality.features().maxPointLights));
    const lights = scene.lights.filter((light): light is PointLight => light instanceof PointLight && !!(light.metadata as { cpMainLight?: boolean } | null)?.cpMainLight);
    const camera = scene.activeCamera;
    const origin = camera?.globalPosition ?? Vector3.ZeroReadOnly;
    const now = gameClock.now();
    // Neue Lichter sind zunächst alle an, eine Aufnahmekamera steht woanders: dann nicht blenden.
    // Anzahl statt onNewLightAddedObservable, weil Babylon das erst über einen Zeitgeber meldet.
    const snap = camera !== lastCamera || scene.lights.length !== lastCount || Vector3.Distance(origin, lastPos) > JUMP;
    const step = snap ? Infinity : Math.max(0, now - lastTime) / FADE_MS;
    lastCamera = camera;
    lastCount = scene.lights.length;
    lastPos.copyFrom(origin);
    lastTime = now;
    const entries = lights.map((light) => {
      // Babylon rechnet die Weltposition nur für eingeschaltete Lichter nach.
      light.computeTransformedInformation();
      return { distance: Vector3.Distance(origin, light.getAbsolutePosition()), wanted: isWanted(light), weight: light.isEnabled(false) ? (weightOf.get(light) ?? 1) : 0 };
    });
    const weights = stepWeights(entries, maxLights, step);
    lights.forEach((light, i) => {
      const on = weights[i] > 0;
      if (on) setWeight(light, weights[i]);
      if (light.isEnabled(false) !== on) light.setEnabled(on);
    });
  };
  /** Ein Licht ist gewollt, solange die Entity es nicht ausdrücklich ausschaltet (Laterne: state.on === false). */
  function isWanted(light: PointLight): boolean {
    const id = (light.parent?.metadata as { entityId?: string } | null)?.entityId;
    const entity = id ? store.getState().entities[id] : undefined;
    return entity?.state?.on !== false;
  }

  const frameObserver = scene.onBeforeRenderObservable.add(update);
  return () => {
    scene.onNewMaterialAddedObservable.remove(materialObserver);
    scene.onBeforeRenderObservable.remove(frameObserver);
  };
}
