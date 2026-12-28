/**
 * Bearbeitungsschritte für Freiform-Punktlisten (Formular): neue Punkte, Löcher und Querschnitte so einfügen, dass
 * die Form gültig und möglichst unverändert bleibt. Reine Logik ohne React und Babylon.
 */
import type { ExtrudeParams, LoftSection, PathPoint, Vec2, Vec3 } from '../../../shared/freeform';
import { arcBetween, buildPolyline } from '../../../shared/freeform/path';

const round = (v: number) => Math.round(v * 1e6) / 1e6;

/** Teilt das Schlusssegment (letzter → erster Punkt) eines geschlossenen Umrisses; ein Bogen dort behält seine Form. */
export function splitClosingSegment(points: PathPoint[]): PathPoint[] {
  const last = points[points.length - 1];
  const a = last.p;
  const b = points[0].p;
  const bulge = last.bulge ?? 0;
  const mid: Vec2 = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const arc = arcBetween(a, b, bulge);
  if (arc.radius === Infinity) return [...points, { p: [round(mid[0]), round(mid[1])] }];
  // Scheitel: Sehnenmitte + Pfeilhöhe nach links (-dz, dx); jede Hälfte hat ein Viertel des Winkels je Seite.
  const c = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const top: Vec2 = [round(mid[0] - ((b[1] - a[1]) / c) * bulge), round(mid[1] + ((b[0] - a[0]) / c) * bulge)];
  const half = round(Math.sign(bulge) * arc.radius * (1 - Math.cos(arc.angle / 4)));
  return [...points.slice(0, -1), { ...last, bulge: half }, { p: top, bulge: half }];
}

/** Nächster Punkt einer Raumkurve: offen in Laufrichtung verlängert, geschlossen in der Mitte des Schlussstücks. */
export function nextTubePoint(path: Vec3[], closed: boolean): Vec3 {
  const last = path[path.length - 1];
  const other = closed ? path[0] : path[path.length - 2];
  return last.map((v, k) => round(closed ? (v + other[k]) / 2 : 2 * v - other[k])) as Vec3;
}

/** Neuer oberster Querschnitt: Kopie des letzten, um den letzten Abstand versetzt. */
export function nextLoftSection(sections: LoftSection[]): LoftSection {
  const last = sections[sections.length - 1];
  const prev = sections[sections.length - 2];
  const dy = last.at[1] - prev.at[1];
  return { ...structuredClone(last), at: [last.at[0], round(last.at[1] + (Math.abs(dy) < 1e-3 ? 0.4 : dy)), last.at[2]] };
}

/** Stellt einen Querschnitt auf eine andere Form um; Maße werden übernommen, nicht mehr passende Felder entfernt. */
export function convertSection(s: LoftSection, shape: LoftSection['shape']): LoftSection {
  if (s.shape === shape) return s;
  const { points, corner, size, ...rest } = s;
  if (shape === 'points') {
    const [w, d] = size ?? [1, 1];
    return { ...rest, shape, points: [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]] };
  }
  const extent = (k: 0 | 1) => {
    const v = (points ?? []).map((p) => p[k]);
    return v.length ? round(Math.max(...v) - Math.min(...v)) : 1;
  };
  return { ...rest, shape, size: s.shape === 'points' ? [extent(0), extent(1)] : (size ?? [1, 1]) };
}

function inside(poly: Vec2[], x: number, z: number): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, az] = poly[i];
    const [bx, bz] = poly[j];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) hit = !hit;
  }
  return hit;
}

/** Berührt die Strecke a–b das Quadrat mit Mitte (x, z) und halber Seite m? (Abschneiden je Achse) */
function crossesSquare(a: Vec2, b: Vec2, x: number, z: number, m: number): boolean {
  let t0 = 0;
  let t1 = 1;
  for (const [from, to, mid] of [[a[0], b[0], x], [a[1], b[1], z]]) {
    const d = to - from;
    if (Math.abs(d) < 1e-12) {
      if (Math.abs(from - mid) > m) return false;
      continue;
    }
    const u = (mid - m - from) / d;
    const v = (mid + m - from) / d;
    t0 = Math.max(t0, Math.min(u, v));
    t1 = Math.min(t1, Math.max(u, v));
  }
  return t0 <= t1;
}

const bounds = (pts: Vec2[]) => {
  const xs = pts.map((p) => p[0]);
  const zs = pts.map((p) => p[1]);
  return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
};

/** Quadratisches Loch an einer freien Stelle im Umriss, möglichst nah an der Mitte; wirft, wenn kein Platz ist. */
export function newHole(state: ExtrudeParams): PathPoint[] {
  const poly = (pts: PathPoint[]) => buildPolyline(pts, { closed: true, segments: state.segments }).pts;
  const outline = poly(state.outline);
  const taken = (state.holes ?? []).map((h) => bounds(poly(h)));
  const b = bounds(outline);
  const [w, d] = [b.x1 - b.x0, b.z1 - b.z0];
  const N = 9;
  const cells = Array.from({ length: N * N }, (_, i): Vec2 => [((i % N) + 1) / (N + 1) - 0.5, (Math.floor(i / N) + 1) / (N + 1) - 0.5]);
  cells.sort((p, q) => Math.hypot(p[0], p[1]) - Math.hypot(q[0], q[1]));
  for (let side = Math.min(w, d) * 0.2, tries = 0; tries < 3; side /= 2, tries++) {
    const h = side / 2;
    // Rand frei lassen, auch für die gerundete Kante von Umriss und Loch.
    const m = h * 1.2 + 2 * (state.bevel ?? 0);
    for (const [fx, fz] of cells) {
      const x = (b.x0 + b.x1) / 2 + fx * w;
      const z = (b.z0 + b.z1) / 2 + fz * d;
      const corners: Vec2[] = [[x - m, z - m], [x + m, z - m], [x + m, z + m], [x - m, z + m]];
      if (!corners.every((c) => inside(outline, c[0], c[1]))) continue;
      if (outline.some((p, i) => crossesSquare(p, outline[(i + 1) % outline.length], x, z, m))) continue;
      if (taken.some((t) => x + m > t.x0 && x - m < t.x1 && z + m > t.z0 && z - m < t.z1)) continue;
      return ([[x - h, z - h], [x + h, z - h], [x + h, z + h], [x - h, z + h]] as Vec2[]).map((p) => ({ p: [round(p[0]), round(p[1])] }));
    }
  }
  throw new Error('Kein freier Platz für ein weiteres Loch im Umriss.');
}
