/**
 * Unterstützung für Punktlichter (Laternen, Lichtquellen):
 * - Babylon beachtet pro Material standardmäßig nur 4 Lichter; Sonne und Himmelslicht belegen schon 2.
 *   Wir erlauben 8 und halten die nächsten MAX_POINT_LIGHTS Punktlichter eingeschaltet.
 * - Babylon wählt die Lichter sonst in Szenenreihenfolge, nicht nach Nähe. Darum schalten wir pro Bild
 *   (alle paar Frames, sofort bei neuen Lichtern und bei Kamerawechsel) die dem Betrachter nächsten gewollten
 *   Punktlichter ein und weiter entfernte aus.
 * - Jedes Licht belegt im Shader einen Uniform-Block. Die Grafik erlaubt davon nur wenige (WebGL 2 mindestens 12);
 *   darüber lässt sich das Material nicht übersetzen und das Objekt fehlt im Bild. `lightLimitFor` hält das ein.
 * Ein Punktlicht gehört dazu, wenn es `metadata.cpMainLight` trägt (siehe Entity-Prefabs).
 */
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import type { Material } from '@babylonjs/core/Materials/material';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { Scene } from '@babylonjs/core/scene';
import type { GameContext } from '../../core/context';

/** Obergrenze für die Materialien (größte erlaubte Einstellung in quality.ts); die Zahl eingeschalteter Lichter folgt `ctx.quality.features().maxPointLights`. */
export const MAX_POINT_LIGHTS = 16;
/** Sonne + Himmelslicht + Punktlichter. */
export const MAX_LIGHTS_PER_MATERIAL = 2 + MAX_POINT_LIGHTS;
const UPDATE_EVERY_FRAMES = 6;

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

/** Wählt aus (Abstand, gewollt)-Einträgen die Indizes der einzuschaltenden Lichter: die nächsten `max` gewollten. */
export function pickNearest(entries: { distance: number; wanted: boolean }[], max: number): Set<number> {
  const order = entries
    .map((entry, index) => ({ ...entry, index }))
    .filter((entry) => entry.wanted)
    .sort((a, b) => a.distance - b.distance)
    .slice(0, max);
  return new Set(order.map((entry) => entry.index));
}

export function installPointLightSupport(ctx: GameContext): () => void {
  const { scene, store } = ctx;
  const limit = lightLimitFor(uniformBlocks(scene));
  for (const material of scene.materials) raiseLightLimit(material, limit);
  const materialObserver = scene.onNewMaterialAddedObservable.add((material) => raiseLightLimit(material, limit));

  let frame = 0;
  let lastCamera = scene.activeCamera;
  let lastCount = -1;
  const cam = new Vector3();
  const update = (scene: Scene) => {
    const maxLights = Math.max(0, Math.min(limit - 2, ctx.quality.features().maxPointLights));
    const lights = scene.lights.filter((light): light is PointLight => light instanceof PointLight && !!(light.metadata as { cpMainLight?: boolean } | null)?.cpMainLight);
    if (lights.length <= maxLights && lights.every((light) => isWanted(light))) {
      for (const light of lights) if (!light.isEnabled(false)) light.setEnabled(true);
      return;
    }
    const origin = scene.activeCamera?.globalPosition ?? cam;
    const entries = lights.map((light) => ({ distance: Vector3.Distance(origin, light.getAbsolutePosition()), wanted: isWanted(light) }));
    const on = pickNearest(entries, maxLights);
    lights.forEach((light, i) => {
      const shouldBeOn = on.has(i);
      if (light.isEnabled(false) !== shouldBeOn) light.setEnabled(shouldBeOn);
    });
  };
  /** Ein Licht ist gewollt, solange die Entity es nicht ausdrücklich ausschaltet (Laterne: state.on === false). */
  function isWanted(light: PointLight): boolean {
    const id = (light.parent?.metadata as { entityId?: string } | null)?.entityId;
    const entity = id ? store.getState().entities[id] : undefined;
    return entity?.state?.on !== false;
  }

  const frameObserver = scene.onBeforeRenderObservable.add(() => {
    frame += 1;
    // Neue Lichter sind zunächst alle an, eine Aufnahmekamera steht woanders: dann nicht auf den Takt warten.
    // Anzahl statt onNewLightAddedObservable, weil Babylon das erst über einen Zeitgeber meldet.
    if (scene.lights.length === lastCount && scene.activeCamera === lastCamera && frame % UPDATE_EVERY_FRAMES !== 0) return;
    lastCount = scene.lights.length;
    lastCamera = scene.activeCamera;
    update(scene);
  });
  return () => {
    scene.onNewMaterialAddedObservable.remove(materialObserver);
    scene.onBeforeRenderObservable.remove(frameObserver);
  };
}
