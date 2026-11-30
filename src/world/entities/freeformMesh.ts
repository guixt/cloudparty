/**
 * Freiform-Prefab: baut aus dem Parametersatz im `state` ein einzelnes Babylon-Netz (Kind des Root-Knotens).
 * Fehlerhafte States führen nie zu einem Wurf, sondern zu einem sichtbaren Platzhalter-Quader.
 */
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { boxMeshData, buildFreeformMesh, sanitizeFreeformState, type FreeformState, type MeshData } from '../../../shared/freeform';
import type { EntitySpec } from '../../../shared/types';
import type { GameContext } from '../../core/context';
import { createMainMaterial } from './materials';
import { applyCuts } from './freeformCuts';

/** Fläche, die der Platzhalter bei Fehlern zeigt (1 m Würfel, Boden bei y = 0). */
function fallbackData(): MeshData {
  return boxMeshData([-0.5, 0, -0.5], [0.5, 1, 0.5]);
}

/**
 * Richtet jedes Dreieck so aus, wie Babylon (links-händig) eine Vorderseite erwartet: Das Kreuzprodukt der Kanten zeigt
 * ENTGEGEN der gespeicherten Normale. Die Freiform-Generatoren liefern die umgekehrte Reihenfolge; im normalen Bild fiel das
 * wegen der beidseitigen Darstellung kaum auf, aber SSAO und die beidseitige Beleuchtung leiten daraus die Seite ab und
 * zeichneten Freiformen auf hohen Grafikstufen schwarz.
 */
export function orientForBabylon(positions: ArrayLike<number>, normals: ArrayLike<number>, indices: ArrayLike<number>): number[] {
  const out = Array.from(indices);
  for (let t = 0; t + 2 < out.length; t += 3) {
    const a = out[t] * 3;
    const b = out[t + 1] * 3;
    const c = out[t + 2] * 3;
    const e1x = positions[b] - positions[a];
    const e1y = positions[b + 1] - positions[a + 1];
    const e1z = positions[b + 2] - positions[a + 2];
    const e2x = positions[c] - positions[a];
    const e2y = positions[c + 1] - positions[a + 1];
    const e2z = positions[c + 2] - positions[a + 2];
    const gx = e1y * e2z - e1z * e2y;
    const gy = e1z * e2x - e1x * e2z;
    const gz = e1x * e2y - e1y * e2x;
    const nx = normals[a] + normals[b] + normals[c];
    const ny = normals[a + 1] + normals[b + 1] + normals[c + 1];
    const nz = normals[a + 2] + normals[b + 2] + normals[c + 2];
    if (gx * nx + gy * ny + gz * nz > 0) [out[t + 1], out[t + 2]] = [out[t + 2], out[t + 1]];
  }
  return out;
}

export function meshDataToVertexData(data: MeshData): VertexData {
  const vd = new VertexData();
  vd.positions = data.positions;
  vd.normals = data.normals;
  vd.uvs = data.uvs;
  vd.indices = data.normals.length === data.positions.length ? orientForBabylon(data.positions, data.normals, data.indices) : data.indices;
  return vd;
}

/** Netzdaten des States; bei Fehler oder leerem Ergebnis der Platzhalter. */
export function freeformMeshData(raw: unknown): { data: MeshData; state: FreeformState | null } {
  try {
    const state = sanitizeFreeformState(raw);
    const data = buildFreeformMesh(state);
    if (data.positions.length >= 9 && data.indices.length >= 3 && data.positions.every(Number.isFinite)) return { data, state };
    console.warn('[freeform] leeres Netz, zeige Platzhalter');
  } catch (error) {
    console.warn('[freeform] ungültiger State, zeige Platzhalter:', error instanceof Error ? error.message : error);
  }
  return { data: fallbackData(), state: null };
}

export function buildFreeform(ctx: GameContext, entity: EntitySpec, root: TransformNode): void {
  const { scene } = ctx;
  const { data, state } = freeformMeshData(entity.state);
  let mesh = new Mesh('freeform', scene);
  meshDataToVertexData(data).applyToMesh(mesh);
  mesh.parent = root;
  if (state?.cuts?.length) {
    try {
      const cut = applyCuts(mesh, state.cuts, scene);
      if (cut !== mesh) {
        if (!mesh.isDisposed()) mesh.dispose(false, true);
        mesh = cut;
        mesh.parent = root;
      }
    } catch (error) {
      console.warn('[freeform] Schnitte fehlgeschlagen:', error instanceof Error ? error.message : error);
    }
  }
  if (mesh.getTotalVertices() === 0) meshDataToVertexData(fallbackData()).applyToMesh(mesh);
  const mat = createMainMaterial(scene, 'main', entity.material, { color: '#c9a477', roughness: 0.7 });
  // Einseitige Flächen müssen von beiden Seiten sichtbar und beleuchtet sein.
  mat.backFaceCulling = false;
  mat.twoSidedLighting = true;
  mesh.material = mat;
}
