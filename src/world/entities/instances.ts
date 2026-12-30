/**
 * Instanzen für Grundformen: Undurchsichtige, unbewegte Teile ohne Skript mit gleicher Form und gleichem Material teilen
 * sich einen unsichtbaren Master und kosten zusammen einen Zeichenaufruf. Alles andere bleibt ein echtes Mesh. Ändert
 * sich die Eignung, wechselt nur das Kind-Mesh; Wurzelknoten und Physikkörper bleiben.
 */
import type { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
// Registriert createInstance.
import '@babylonjs/core/Meshes/instancedMesh';
import type { InstancedMesh } from '@babylonjs/core/Meshes/instancedMesh';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { EntitySpec } from '../../../shared/types';
import { resolveMaterial } from './materialPresets';
import { updateMainMaterials } from './materials';
import { place, sharedMesh } from './parts';

/** Instanz eines Masters; `onEmpty` läuft, sobald die letzte Instanz entsorgt ist. */
export function countedInstance(master: Mesh, name: string, onEmpty: () => void): InstancedMesh {
  const instance = master.createInstance(name);
  // Babylon trägt die Instanz vor diesem Ereignis beim Master aus.
  instance.onDisposeObservable.addOnce(() => {
    if (master.instances.length === 0 && !master.isDisposed()) onEmpty();
  });
  return instance;
}

/** Richtet ein Mesh als Master ein: selbst unsichtbar und nicht anwählbar, sichtbar sind nur seine Instanzen. */
export function asMaster(mesh: Mesh, name: string): Mesh {
  mesh.name = name;
  mesh.isVisible = false;
  mesh.isPickable = false;
  mesh.receiveShadows = true;
  return mesh;
}

/** „EntitySpec.box“ → „box“. */
const partName = (ref: string) => ref.replace(/^EntitySpec\./, '');

const masters = new WeakMap<Scene, Map<string, Mesh>>();

function primitiveInstance(scene: Scene, ref: string, shape: string, make: () => Mesh, mat: PBRMaterial): InstancedMesh {
  let map = masters.get(scene);
  if (!map) masters.set(scene, (map = new Map()));
  const known = map;
  // Das Material-Objekt ist der Schlüssel: wird ein allein genutztes in place umgefärbt, bleibt der Master.
  const key = `${shape}|${mat.uniqueId}`;
  let master = known.get(key);
  if (!master || master.isDisposed()) {
    master = asMaster(sharedMesh(scene, shape, make), `master.${partName(ref)}`);
    master.material = mat;
    known.set(key, master);
  }
  const source = master;
  return countedInstance(source, partName(ref), () => {
    if (known.get(key) === source) known.delete(key);
    source.dispose(false, false); // das Material gehört dem Pool
  });
}

/** Anzahl der Master von Grundformen (für Tests und Diagnose). */
export function primitiveMasterCount(scene: Scene): number {
  return masters.get(scene)?.size ?? 0;
}

/** Darf das Hauptteil dieser Entity als Instanz gezeichnet werden? */
export function canInstance(entity: EntitySpec): boolean {
  if (entity.graph || entity.media || entity.script?.source.trim() || entity.physics?.mode === 'dynamic') return false;
  const m = resolveMaterial(entity.material);
  return !m.mirror && !(m.glass && m.glass > 0) && (m.alpha ?? 1) >= 1;
}

/** Folgen Farbwechsel dichter als `FLICKER_MS` aufeinander, bleibt das Teil ab dem `FLICKER_COUNT`-ten ein echtes Mesh. */
export const FLICKER_MS = 1000;
export const FLICKER_COUNT = 4;

/** Feinheit runder Grundformen: 0 = voll, 1 = fein, 2 = mittel, 3 = grob. */
export type Detail = 0 | 1 | 2 | 3;
/** Kleine Kugeln, Zylinder und Kegel (Blätter, Lämpchen, Stäbe) brauchen kein feines Netz; eine volle Kugel hat 4600 Dreiecke. */
export function detailOf(entity: Pick<EntitySpec, 'ref' | 'transform'>): Detail {
  const [x, y, z] = entity.transform.scale.map(Math.abs);
  if (entity.ref === 'EntitySpec.sphere') {
    const [, mid, max] = [x, y, z].sort((a, b) => a - b);
    return max >= 2.6 ? 0 : max >= 0.6 ? 1 : mid < 0.18 ? 3 : 2;
  }
  if (entity.ref === 'EntitySpec.cylinder' || entity.ref === 'EntitySpec.cone') {
    const d = Math.max(x, z);
    return d >= 0.25 ? 0 : d < 0.06 ? 3 : 2;
  }
  return 0;
}
/** Grundform in der gewünschten Feinheit; ohne `detail` gibt es nur eine. */
export type MakePrimitive = (detail: Detail) => Mesh;

interface Part {
  mesh: AbstractMesh;
  make: MakePrimitive;
  detail: Detail;
  paints: number;
  paintedAt: number;
}
const parts = new WeakMap<TransformNode, Part>();

function mount(root: TransformNode, ref: string, make: MakePrimitive, detail: Detail, mat: PBRMaterial, instanced: boolean): AbstractMesh {
  const scene = root.getScene();
  const shape = detail === 0 ? ref : `${ref}#${detail}`;
  if (instanced) return place(primitiveInstance(scene, ref, shape, () => make(detail), mat), root, null);
  const mesh = place(sharedMesh(scene, shape, () => make(detail)), root, mat);
  mesh.name = partName(ref); // die geteilte Geometrie kann von einem Master stammen
  return mesh;
}

/** Baut das Teil einer Grundform unter `root`. */
export function buildPrimitive(entity: EntitySpec, root: TransformNode, make: MakePrimitive, mat: PBRMaterial): void {
  const detail = detailOf(entity);
  parts.set(root, { mesh: mount(root, entity.ref, make, detail, mat, canInstance(entity)), make, detail, paints: 0, paintedAt: -Infinity });
}

/**
 * Gleicht das Teil nach einer Änderung ab (`painted`: das Material hat sich geändert).
 * Ergebnis true: Das Kind-Mesh wurde ausgetauscht; Tags und Schatten müssen neu gesetzt werden.
 */
export function updatePrimitive(entity: EntitySpec, root: TransformNode, painted: boolean): boolean {
  const part = parts.get(root);
  if (!part) return false;
  if (painted) {
    const now = performance.now();
    part.paints = now - part.paintedAt < FLICKER_MS ? part.paints + 1 : 1;
    part.paintedAt = now;
  }
  const instanced = canInstance(entity) && part.paints < FLICKER_COUNT;
  const before = part.mesh;
  const detail = detailOf(entity);
  const remount = (mat: PBRMaterial) => {
    const old = part.mesh;
    const same = detail === part.detail;
    if (same && !instanced && !old.isAnInstance) {
      old.material = mat;
      return;
    }
    if (same && instanced && old.isAnInstance && old.material === mat) return;
    // Erst das neue Teil, dann das alte weg: so bleibt die geteilte Geometrie am Leben.
    part.mesh = mount(root, entity.ref, part.make, detail, mat, instanced);
    part.detail = detail;
    old.dispose(false, false);
  };
  if (painted) updateMainMaterials(root, entity.material, (_mesh, mat) => remount(mat));
  remount(part.mesh.material as PBRMaterial);
  return part.mesh !== before;
}
