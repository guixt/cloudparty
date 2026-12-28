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

function primitiveInstance(scene: Scene, ref: string, make: () => Mesh, mat: PBRMaterial): InstancedMesh {
  let map = masters.get(scene);
  if (!map) masters.set(scene, (map = new Map()));
  const known = map;
  // Das Material-Objekt ist der Schlüssel: wird ein allein genutztes in place umgefärbt, bleibt der Master.
  const key = `${ref}|${mat.uniqueId}`;
  let master = known.get(key);
  if (!master || master.isDisposed()) {
    master = asMaster(sharedMesh(scene, ref, make), `master.${partName(ref)}`);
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

interface Part {
  mesh: AbstractMesh;
  make: () => Mesh;
  paints: number;
  paintedAt: number;
}
const parts = new WeakMap<TransformNode, Part>();

function mount(root: TransformNode, ref: string, make: () => Mesh, mat: PBRMaterial, instanced: boolean): AbstractMesh {
  const scene = root.getScene();
  if (instanced) return place(primitiveInstance(scene, ref, make, mat), root, null);
  const mesh = place(sharedMesh(scene, ref, make), root, mat);
  mesh.name = partName(ref); // die geteilte Geometrie kann von einem Master stammen
  return mesh;
}

/** Baut das Teil einer Grundform unter `root`. */
export function buildPrimitive(entity: EntitySpec, root: TransformNode, make: () => Mesh, mat: PBRMaterial): void {
  parts.set(root, { mesh: mount(root, entity.ref, make, mat, canInstance(entity)), make, paints: 0, paintedAt: -Infinity });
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
  const remount = (mat: PBRMaterial) => {
    const old = part.mesh;
    if (!instanced && !old.isAnInstance) {
      old.material = mat;
      return;
    }
    if (instanced && old.isAnInstance && old.material === mat) return;
    // Erst das neue Teil, dann das alte weg: so bleibt die geteilte Geometrie am Leben.
    part.mesh = mount(root, entity.ref, part.make, mat, instanced);
    old.dispose(false, false);
  };
  if (painted) updateMainMaterials(root, entity.material, (_mesh, mat) => remount(mat));
  remount(part.mesh.material as PBRMaterial);
  return part.mesh !== before;
}
