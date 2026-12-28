/** Extrusion eines Umrisses. PLATZHALTER des Koordinators (Netz = Quader); die zuständige Einheit ersetzt Prüfung und Netz, die Signaturen bleiben. */
import { isRec, num, req, vec2, vec3, type Rec } from './check';
import { FREEFORM_LIMITS as L, type MeshData, type ExtrudeParams } from './types';
import { boxMeshData } from './util';

export function sanitizeExtrude(r: Rec): ExtrudeParams {
  if (!Array.isArray(r.outline) || r.outline.length < 3) throw new Error('Freiform: outline braucht mindestens 3 Punkte.');
  const point = (q: unknown) => {
    if (!isRec(q)) throw new Error('Freiform: outline-Punkte sind { p: [x, z], bulge? }.');
    return { p: vec2(q.p, 'outline', -L.maxSize, L.maxSize), ...(q.bulge ? { bulge: num(q.bulge, 'bulge', 0, -L.maxSize, L.maxSize) } : {}) };
  };
  return { ...(r as object), kind: 'extrude', outline: r.outline.map(point), height: req(r.height, 'height', 0.01, L.maxSize) } as ExtrudeParams;
}

export function buildExtrude(p: ExtrudeParams): MeshData {
  const xs = p.outline.map((q) => q.p[0]);
  const zs = p.outline.map((q) => q.p[1]);
  const y0 = p.y0 ?? 0;
  return boxMeshData([Math.min(...xs), y0, Math.min(...zs)], [Math.max(...xs), y0 + p.height, Math.max(...zs)]);
}
