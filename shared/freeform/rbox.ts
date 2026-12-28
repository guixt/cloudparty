/** Quader mit gerundeten Kanten (Viertelzylinder) und Ecken (Achtelkugeln). Ursprung = Mitte der Unterseite. */
import { num, req, vec3, type Rec } from './check';
import { MeshBuilder } from './meshBuilder';
import { FREEFORM_LIMITS as L, type MeshData, type RboxParams, type Vec2 } from './types';

/** Höchstzahl Stufen je Viertelkreis. */
const MAX_STEPS = 32;
/** Kleinere Radien (m) ergeben scharfe Kanten. */
const MIN_RADIUS = 1e-4;

export function sanitizeRbox(r: Rec): RboxParams {
  return {
    kind: 'rbox',
    size: vec3(r.size, 'size', 0.02, L.maxSize),
    radius: req(r.radius, 'radius', 0, L.maxSize),
    segments: Math.round(num(r.segments, 'segments', 4, 1, MAX_STEPS)),
  };
}

export function buildRbox(p: RboxParams): MeshData {
  const [w, h, d] = p.size;
  const wanted = Math.min(p.radius, w / 2, h / 2, d / 2);
  const r = wanted < MIN_RADIUS ? 0 : wanted;
  const steps = r ? Math.max(1, Math.min(MAX_STEPS, Math.round(p.segments ?? 4))) : 1;
  const mb = new MeshBuilder();
  /** Halbe Maße der ebenen Ober- und Unterseite. */
  const ix = w / 2 - r;
  const iz = d / 2 - r;

  // Spalten rundum (gegen den Uhrzeigersinn in x/z, Beginn an der Seite +x): je Ecke ein Viertelkreis um den Eckmittelpunkt.
  const cols: Array<{ c: Vec2; n: Vec2; u: number }> = [];
  const centers: Vec2[] = [[ix, iz], [-ix, iz], [-ix, -iz], [ix, -iz]];
  let u = 0;
  for (let k = 0; k <= 4; k++) {
    const c = centers[k % 4];
    if (k > 0) u += k % 2 ? 2 * ix : 2 * iz;
    // Bei k = 4 schließt nur noch die Texturnaht (erste Spalte erneut).
    for (let i = 0; i <= (k < 4 ? steps : 0); i++) {
      const a = (Math.PI / 2) * (k + i / steps);
      if (i > 0) u += ((Math.PI / 2) * r) / steps;
      cols.push({ c, n: [Math.cos(a), Math.sin(a)], u });
    }
  }
  // Zeilen von unten nach oben: Winkel über der Waagerechten und Höhe des Kreismittelpunkts.
  const rows: Array<{ th: number; yc: number; v: number }> = [];
  for (let i = r ? 0 : steps; i <= steps; i++) rows.push({ th: (Math.PI / 2) * (i / steps - 1), yc: r, v: ((Math.PI / 2) * r * i) / steps });
  const v1 = (Math.PI / 2) * r + h - 2 * r;
  for (let i = 0; i <= (r ? steps : 0); i++) rows.push({ th: ((Math.PI / 2) * i) / steps, yc: h - r, v: v1 + ((Math.PI / 2) * r * i) / steps });

  let below: number[] = [];
  for (const { th, yc, v } of rows) {
    const co = Math.cos(th);
    const si = Math.sin(th);
    const row = cols.map(({ c, n, u: cu }) => mb.vertex([c[0] + n[0] * r * co, yc + r * si, c[1] + n[1] * r * co], [n[0] * co, si, n[1] * co], [cu, v]));
    if (below.length) for (let k = 1; k < cols.length; k++) mb.quad(below[k - 1], below[k], row[k], row[k - 1]);
    below = row;
  }
  for (const up of [1, -1]) {
    // Unten gespiegeltes u, damit Texturen von außen gesehen nicht spiegelverkehrt sind.
    const [a, b, c, e] = centers.map((q) => mb.vertex([q[0], up > 0 ? h : 0, q[1]], [0, up, 0], [q[0] * up, q[1]]));
    mb.quad(a, b, c, e);
  }
  return mb.toMeshData();
}
