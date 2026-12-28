/** Rohr entlang einer 3D-Kurve. PLATZHALTER des Koordinators (Netz = Quader); die zuständige Einheit ersetzt Prüfung und Netz, die Signaturen bleiben. */
import { isRec, num, req, vec2, vec3, type Rec } from './check';
import { FREEFORM_LIMITS as L, type MeshData, type TubeParams } from './types';
import { boxMeshData } from './util';

export function sanitizeTube(r: Rec): TubeParams {
  if (!Array.isArray(r.path) || r.path.length < 2) throw new Error('Freiform: path braucht mindestens 2 Punkte [x, y, z].');
  return { ...(r as object), kind: 'tube', path: r.path.map((q, i) => vec3(q, `path[${i}]`, -L.maxSize, L.maxSize)), radius: req(r.radius, 'radius', 0.002, 20) } as TubeParams;
}

export function buildTube(p: TubeParams): MeshData {
  const c = [0, 1, 2].map((k) => p.path.map((q) => q[k]));
  const R = p.radius;
  return boxMeshData([Math.min(...c[0]) - R, Math.min(...c[1]) - R, Math.min(...c[2]) - R], [Math.max(...c[0]) + R, Math.max(...c[1]) + R, Math.max(...c[2]) + R]);
}
