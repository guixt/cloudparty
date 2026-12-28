/** Übergang zwischen Querschnitten. PLATZHALTER des Koordinators (Netz = Quader); die zuständige Einheit ersetzt Prüfung und Netz, die Signaturen bleiben. */
import { isRec, num, req, vec2, vec3, type Rec } from './check';
import { FREEFORM_LIMITS as L, type MeshData, type LoftParams } from './types';
import { boxMeshData } from './util';

export function sanitizeLoft(r: Rec): LoftParams {
  if (!Array.isArray(r.sections) || r.sections.length < 2) throw new Error('Freiform: sections braucht mindestens 2 Querschnitte.');
  return {
    ...(r as object),
    kind: 'loft',
    sections: r.sections.map((q, i) => {
      if (!isRec(q)) throw new Error(`Freiform: sections[${i}] muss { at, shape, size } sein.`);
      return { ...(q as object), at: vec3(q.at, `sections[${i}].at`, -L.maxSize, L.maxSize), shape: q.shape === 'rect' || q.shape === 'points' ? q.shape : 'circle' };
    }),
  } as LoftParams;
}

export function buildLoft(p: LoftParams): MeshData {
  let [x, z] = [0.1, 0.1];
  for (const s of p.sections) {
    x = Math.max(x, Math.abs(s.at[0]) + (s.size?.[0] ?? 1) / 2);
    z = Math.max(z, Math.abs(s.at[2]) + (s.size?.[1] ?? 1) / 2);
  }
  const ys = p.sections.map((s) => s.at[1]);
  return boxMeshData([-x, Math.min(...ys), -z], [x, Math.max(...ys), z]);
}
