/** Quader mit gerundeten Kanten. PLATZHALTER des Koordinators (Netz = Quader); die zuständige Einheit ersetzt Prüfung und Netz, die Signaturen bleiben. */
import { isRec, num, req, vec2, vec3, type Rec } from './check';
import { FREEFORM_LIMITS as L, type MeshData, type RboxParams } from './types';
import { boxMeshData } from './util';

export function sanitizeRbox(r: Rec): RboxParams {
  return { ...(r as object), kind: 'rbox', size: vec3(r.size, 'size', 0.02, L.maxSize), radius: req(r.radius, 'radius', 0, L.maxSize) } as RboxParams;
}

export function buildRbox(p: RboxParams): MeshData {
  const [w, h, d] = p.size;
  return boxMeshData([-w / 2, 0, -d / 2], [w / 2, h, d / 2]);
}
