/**
 * Übergang (Loft) zwischen waagerechten Querschnitten in der Reihenfolge der Eingabe. Damit sich nichts verdreht und Ecken
 * auf Ecken treffen, werden alle Querschnitte auf dieselbe Eckenzahl gebracht:
 *  - nur eckige Umrisse mit gleicher Eckenzahl: Ecke auf Ecke (kleinste Verschiebung),
 *  - nur Kreise/Ovale/Rechtecke: vier Eckbögen und vier Seiten (Rechteck = Bogenradius 0, Kreis = Seitenlänge 0),
 *  - sonst: gleicher Startwinkel (+x) und gleicher Anteil am Umfang; Ecken aller Umrisse bleiben als Punkte erhalten.
 * Kanten über 40° sind hart. UVs in Metern: Mantel u = Umfang, v = Verlauf; Deckel x/z.
 */
import { bool, isRec, num, vec2, vec3, type Rec } from './check';
import { MeshBuilder } from './meshBuilder';
import { catmullTangents, hermite } from './spline';
import { FREEFORM_LIMITS as L, type LoftParams, type LoftSection, type MeshData, type Vec2, type Vec3 } from './types';

const HARD_COS = Math.cos((40 * Math.PI) / 180);
/** Zwischenstufen je Querschnittspaar bei weichem Verlauf. */
const SMOOTH_STEPS = 8;
/** Höchste Eckenzahl des gemeinsamen Umrisses bei gemischten Formen. */
const MAX_RING = 256;
const EPS = 1e-9;

const cross2 = (a: Vec2, b: Vec2, c: Vec2): number => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const dist2 = (a: Vec2, b: Vec2): number => Math.hypot(a[0] - b[0], a[1] - b[1]);
const area2 = (c: readonly Vec2[]): number => c.reduce((s, p, i) => s + p[0] * c[(i + 1) % c.length][1] - p[1] * c[(i + 1) % c.length][0], 0) / 2;

/** Dreht um Y wie bei Entities (positiv: +z nach +x). */
function rotate(p: Vec2, deg: number): Vec2 {
  if (!deg) return p;
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return [p[0] * c + p[1] * s, -p[0] * s + p[1] * c];
}

/* ---------------------------------------------------------------- Prüfung */

function segmentsTouch(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  const s1 = cross2(a, b, c);
  const s2 = cross2(a, b, d);
  const s3 = cross2(c, d, a);
  const s4 = cross2(c, d, b);
  if (((s1 > EPS && s2 < -EPS) || (s1 < -EPS && s2 > EPS)) && ((s3 > EPS && s4 < -EPS) || (s3 < -EPS && s4 > EPS))) return true;
  const on = (p: Vec2, q: Vec2, r: Vec2, s: number): boolean =>
    Math.abs(s) <= EPS && r[0] >= Math.min(p[0], q[0]) - EPS && r[0] <= Math.max(p[0], q[0]) + EPS && r[1] >= Math.min(p[1], q[1]) - EPS && r[1] <= Math.max(p[1], q[1]) + EPS;
  return on(a, b, c, s1) || on(a, b, d, s2) || on(c, d, a, s3) || on(c, d, b, s4);
}

function sanitizeOutline(raw: unknown, name: string): Vec2[] {
  if (!Array.isArray(raw) || raw.length < 3) throw new Error(`Freiform: ${name} braucht mindestens 3 Punkte [x, z].`);
  if (raw.length > L.maxPoints + 1) throw new Error(`Freiform: ${name} hat höchstens ${L.maxPoints} Punkte.`);
  const pts: Vec2[] = [];
  raw.forEach((q, i) => {
    const p = vec2(q, `${name}[${i}]`, -L.maxSize, L.maxSize);
    if (!pts.length || dist2(pts[pts.length - 1], p) >= 1e-4) pts.push(p);
  });
  while (pts.length > 1 && dist2(pts[0], pts[pts.length - 1]) < 1e-4) pts.pop();
  if (pts.length > L.maxPoints) throw new Error(`Freiform: ${name} hat höchstens ${L.maxPoints} Punkte.`);
  const n = pts.length;
  if (n < 3 || Math.abs(area2(pts)) < 1e-6) throw new Error(`Freiform: ${name} umschließt keine Fläche.`);
  for (let i = 0; i < n; i++) {
    for (let j = i + 2; j < n; j++) {
      if (i === 0 && j === n - 1) continue;
      if (segmentsTouch(pts[i], pts[i + 1], pts[j], pts[(j + 1) % n])) throw new Error(`Freiform: ${name} überschneidet sich selbst (Kante ${i} und ${j}).`);
    }
  }
  return pts;
}

function sanitizeSection(q: unknown, i: number): LoftSection {
  const name = `sections[${i}]`;
  if (!isRec(q)) throw new Error(`Freiform: ${name} muss { at, shape, size } sein.`);
  const shape = q.shape ?? (q.points ? 'points' : 'circle');
  if (shape !== 'circle' && shape !== 'rect' && shape !== 'points') throw new Error(`Freiform: ${name}.shape muss circle, rect oder points sein.`);
  const out: LoftSection = { at: vec3(q.at, `${name}.at`, -L.maxSize, L.maxSize), shape };
  if (shape === 'points') out.points = sanitizeOutline(q.points, `${name}.points`);
  else {
    if (q.size === undefined || q.size === null) throw new Error(`Freiform: ${name}.size fehlt ([Breite x, Tiefe z]).`);
    out.size = vec2(q.size, `${name}.size`, 0, L.maxSize);
  }
  if (shape === 'rect') {
    const corner = num(q.corner, `${name}.corner`, 0, 0, L.maxSize);
    if (corner > 0) out.corner = corner;
  }
  const rotY = num(q.rotY, `${name}.rotY`, 0, -360, 360);
  if (rotY) out.rotY = rotY;
  return out;
}

export function sanitizeLoft(r: Rec): LoftParams {
  if (!Array.isArray(r.sections) || r.sections.length < 2) throw new Error('Freiform: sections braucht mindestens 2 Querschnitte.');
  if (r.sections.length > L.maxSections) throw new Error(`Freiform: sections hat höchstens ${L.maxSections} Querschnitte.`);
  const sections = r.sections.map(sanitizeSection);
  const ys = sections.map((s) => s.at[1]);
  if (Math.max(...ys) - Math.min(...ys) < 1e-3) throw new Error('Freiform: Die Querschnitte liegen alle auf gleicher Höhe; at[1] (y) muss sich unterscheiden.');
  if (!sections.some((s) => s.points || (s.size && s.size[0] * s.size[1] > 1e-6))) throw new Error('Freiform: Mindestens ein Querschnitt braucht eine Fläche (size größer als 0).');
  return {
    kind: 'loft',
    sections,
    smooth: bool(r.smooth) ?? false,
    caps: bool(r.caps) ?? true,
    sides: Math.round(num(r.sides, 'sides', 32, 3, L.maxSides)),
  };
}

/* ------------------------------------------------------------- Umrisse */

/** Eckradien [x, z] eines runden oder rechteckigen Querschnitts (Kreis/Oval = halbe Größe). */
function cornerRadii(s: LoftSection): Vec2 {
  const [w, d] = s.size ?? [1, 1];
  if (s.shape === 'circle') return [w / 2, d / 2];
  const r = Math.min(s.corner ?? 0, w / 2, d / 2);
  return [r, r];
}

const isSharp = (s: LoftSection): boolean => s.shape === 'points' || (s.shape === 'rect' && cornerRadii(s)[0] === 0);

/** Vier Eckbögen zu je `m` Stücken, gegen den Uhrzeigersinn (x → z) ab +x; 4·(m + 1) Punkte. */
function quadRing(size: Vec2, radii: Vec2, m: number): Vec2[] {
  const out: Vec2[] = [];
  for (let q = 0; q < 4; q++) {
    const sx = q === 0 || q === 3 ? 1 : -1;
    const sz = q < 2 ? 1 : -1;
    for (let i = 0; i <= m; i++) {
      // Viertel spiegeln statt weiterdrehen: Bogenenden treffen exakt aufeinander.
      const t = q % 2 === 0 ? i : m - i;
      const c = t === m ? 0 : Math.cos((t / m) * (Math.PI / 2));
      const s = t === 0 ? 0 : Math.sin((t / m) * (Math.PI / 2));
      out.push([sx * (size[0] / 2 - radii[0] + radii[0] * c), sz * (size[1] / 2 - radii[1] + radii[1] * s)]);
    }
  }
  return out;
}

/** Umriss gegen den Uhrzeigersinn, ohne doppelte Punkte, Drehung eingerechnet (relativ zu `at`). */
function contour(s: LoftSection, sides: number): Vec2[] {
  let pts: Vec2[];
  if (s.shape === 'points') pts = area2(s.points ?? []) < 0 ? [...(s.points ?? [])].reverse() : [...(s.points ?? [])];
  else pts = quadRing(s.size ?? [1, 1], cornerRadii(s), isSharp(s) ? 1 : Math.max(1, Math.ceil(sides / 4)));
  if (s.shape === 'rect' && isSharp(s)) pts = pts.filter((_, i) => i % 2 === 0);
  else pts = pts.filter((p, i) => dist2(p, pts[(i + pts.length - 1) % pts.length]) > EPS);
  if (!pts.length) pts = [[0, 0]];
  return pts.map((p) => rotate(p, s.rotY ?? 0));
}

/** Ecke auf Ecke: jeder Umriss wird so weitergezählt, dass er dem vorigen am nächsten liegt. */
function cornerRings(contours: Vec2[][]): Vec2[][] {
  let ref: Vec2[] | null = null;
  return contours.map((c) => {
    const n = c.length;
    const mid: Vec2 = [c.reduce((s, p) => s + p[0], 0) / n, c.reduce((s, p) => s + p[1], 0) / n];
    const size = Math.sqrt(c.reduce((s, p) => s + dist2(p, mid) ** 2, 0) / n);
    if (size < EPS) return c;
    const rel = c.map((p): Vec2 => [(p[0] - mid[0]) / size, (p[1] - mid[1]) / size]);
    let best = 0;
    if (ref) {
      let bestSum = Infinity;
      for (let s = 0; s < n; s++) {
        const sum = ref.reduce((acc, q, i) => acc + dist2(q, rel[(i + s) % n]) ** 2, 0);
        if (sum < bestSum - EPS) [bestSum, best] = [sum, s];
      }
    }
    const turn = (v: Vec2[]): Vec2[] => v.map((_, i) => v[(i + best) % n]);
    ref = turn(rel);
    return turn(c);
  });
}

/** Kreise und Rechtecke: Drehungen auf das nächste Vielfache von 90° zum Vorgänger bringen (Breite/Tiefe tauschen mit). */
function quadRings(sections: LoftSection[], sides: number): Vec2[][] {
  const m = Math.max(1, Math.ceil(sides / 4));
  const isRound = (s: LoftSection): boolean => s.shape === 'circle' && s.size?.[0] === s.size?.[1];
  const quarter = (diff: number): number => Math.sign(diff) * Math.ceil(Math.abs(diff) / 90 - 0.5 - EPS);
  const lead = sections.find((s) => !isRound(s))?.rotY ?? 0;
  let ref = lead - 90 * quarter(lead);
  return sections.map((s) => {
    let k = 0;
    if (!isRound(s)) {
      k = quarter((s.rotY ?? 0) - ref);
      ref = (s.rotY ?? 0) - 90 * k;
    }
    const [w, d] = s.size ?? [1, 1];
    const [rx, rz] = cornerRadii(s);
    const swap = k % 2 !== 0;
    const ring = quadRing(swap ? [d, w] : [w, d], swap ? [rz, rx] : [rx, rz], m);
    return ring.map((p) => rotate(p, ref));
  });
}

/** Lauflängen des geschlossenen Umrisses (letzter Eintrag = Umfang). */
function lengths(c: Vec2[]): number[] {
  const out = [0];
  c.forEach((p, i) => out.push(out[i] + dist2(p, c[(i + 1) % c.length])));
  return out;
}

/** Lauflänge der Stelle, an der der Strahl vom Schwerpunkt nach +x den Umriss (außen) verlässt. */
function startLength(c: Vec2[], len: number[]): number {
  const a = area2(c);
  let mid: Vec2 = [0, 0];
  c.forEach((p, i) => {
    const q = c[(i + 1) % c.length];
    const w = Math.abs(a) > EPS ? (p[0] * q[1] - p[1] * q[0]) / (6 * a) : 0.5 / c.length;
    mid = [mid[0] + (p[0] + q[0]) * w, mid[1] + (p[1] + q[1]) * w];
  });
  let best = -Infinity;
  let at = 0;
  c.forEach((p, i) => {
    const q = c[(i + 1) % c.length];
    if (!(p[1] <= mid[1] && q[1] > mid[1])) return;
    const t = (mid[1] - p[1]) / (q[1] - p[1]);
    const x = p[0] + (q[0] - p[0]) * t;
    if (x > best) [best, at] = [x, len[i] + t * (len[i + 1] - len[i])];
  });
  return at;
}

/** Gemischte Umrisse: gemeinsame Umfangsanteile aus den Ecken aller Querschnitte. */
function sharedRings(sections: LoftSection[], contours: Vec2[][], sides: number): Vec2[][] {
  const lens = contours.map(lengths);
  const starts = contours.map((c, i) => startLength(c, lens[i]));
  const mod1 = (v: number): number => ((v % 1) + 1) % 1;
  const fractions = (i: number): number[] => {
    const per = lens[i][contours[i].length];
    return per < EPS ? [] : contours[i].map((_, k) => mod1((lens[i][k] - starts[i]) / per));
  };
  // Echte Ecken zuerst, Punkte von Rundungen nur mit Abstand dazu.
  const groups = [
    { list: sections.flatMap((s, i) => (isSharp(s) ? fractions(i) : [])), gap: 1e-6 },
    { list: sections.flatMap((s, i) => (isSharp(s) ? [] : fractions(i))), gap: 0.4 / Math.max(3, sides) },
  ];
  let keys: number[] = [];
  const near = (a: number, b: number): number => Math.min(Math.abs(a - b), 1 - Math.abs(a - b));
  for (let min = 0; ; min = Math.max(1e-4, min * 2)) {
    keys = [];
    for (const g of groups) for (const f of g.list) if (keys.every((k) => near(k, f) > Math.max(min, g.gap))) keys.push(f);
    if (keys.length <= MAX_RING) break;
  }
  keys.sort((a, b) => a - b);
  return contours.map((c, i) => {
    const len = lens[i];
    const per = len[c.length];
    if (per < EPS) return keys.map((): Vec2 => [c[0][0], c[0][1]]);
    return keys.map((f): Vec2 => {
      const s = mod1(f + starts[i] / per) * per;
      let k = 0;
      while (k < c.length - 1 && len[k + 1] <= s) k++;
      const a = c[k];
      const b = c[(k + 1) % c.length];
      const t = (s - len[k]) / (len[k + 1] - len[k] || 1);
      if (t < 1e-7) return [a[0], a[1]];
      if (t > 1 - 1e-7) return [b[0], b[1]];
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    });
  });
}

function buildRings(sections: LoftSection[], sides: number): Vec2[][] {
  const contours = sections.map((s) => contour(s, sides));
  if (sections.every(isSharp) && contours.every((c) => c.length === contours[0].length)) return cornerRings(contours);
  if (sections.every((s) => s.shape !== 'points')) return quadRings(sections, sides);
  return sharedRings(sections, contours, sides);
}

/* -------------------------------------------------------------- Verlauf */

/** Zeile = [y, Mitte x, Mitte z, Versatz x0, z0, x1, z1, …]; so bleibt jede Zeile waagerecht. */
type Row = number[];

const rowPoint = (r: Row, k: number): Vec3 => [r[1] + r[3 + 2 * k], r[0], r[2] + r[4 + 2 * k]];

/** Weicher Verlauf: Catmull-Rom über Lage und Größe, ohne Überschwingen in der Höhe und ohne Umstülpen. */
function smoothRows(rows: Row[], steps: number): Row[] {
  const n = rows.length;
  const h = rows.slice(1).map((b, i) => {
    const a = rows[i];
    let sum = 0;
    for (let k = 3; k < a.length; k++) sum += (b[k] - a[k]) ** 2;
    return Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) + Math.sqrt((2 * sum) / (a.length - 3)));
  });
  const m = catmullTangents(rows, h);
  for (let i = 0; i < n; i++) {
    let scale = 1;
    for (const s of [-1, 1]) {
      const o = i + s;
      if (o < 0 || o >= n) continue;
      const step = s > 0 ? h[i] : h[i - 1];
      const dy = s * (rows[o][0] - rows[i][0]);
      m[i][0] = m[i][0] * dy <= 0 ? 0 : Math.sign(dy) * Math.min(Math.abs(m[i][0]), (3 * Math.abs(dy)) / step);
      // Der Steuerpunkt des Querschnitts darf nicht über die Mitte hinaus auf die andere Seite geraten.
      let own = 0;
      let move = 0;
      for (let k = 3; k < rows[i].length; k++) {
        const ref = rows[i][k] + rows[o][k];
        own += rows[i][k] * ref;
        move += (s * step * m[i][k] * ref) / 3;
      }
      if (own + move < 0.05 * own) scale = Math.min(scale, Math.max(0, (0.95 * own) / -move));
    }
    for (let k = 3; k < m[i].length; k++) m[i][k] *= scale;
  }
  const out: Row[] = [rows[0]];
  for (let i = 0; i < n - 1; i++) {
    for (let s = 1; s < steps; s++) out.push(hermite(rows[i], m[i], rows[i + 1], m[i + 1], h[i], s / steps));
    out.push(rows[i + 1]);
  }
  return out;
}

/* ----------------------------------------------------------------- Netz */

/** Ohrenmethode für einen einfachen Umriss gegen den Uhrzeigersinn; Punkte auf geraden Kanten bleiben Ecken des Netzes. */
function earClip(poly: Vec2[]): Array<[number, number, number]> {
  const idx = poly.map((_, i) => i);
  const out: Array<[number, number, number]> = [];
  const tol = 1e-10 * Math.max(EPS, Math.abs(area2(poly)));
  const isEar = (i: number, strict: boolean): boolean => {
    const n = idx.length;
    const [a, b, c] = [poly[idx[(i + n - 1) % n]], poly[idx[i]], poly[idx[(i + 1) % n]]];
    if (cross2(a, b, c) <= tol) return false;
    if (!strict) return true;
    return !idx.some((v) => {
      const p = poly[v];
      if (p === a || p === b || p === c) return false;
      return cross2(a, b, p) >= -tol && cross2(b, c, p) >= -tol && cross2(c, a, p) >= -tol;
    });
  };
  let i = 0;
  while (idx.length > 2) {
    const n = idx.length;
    let found = -1;
    for (const strict of [true, false]) {
      for (let t = 0; t < n && found < 0; t++) if (isEar((i + t) % n, strict)) found = (i + t) % n;
      if (found >= 0) break;
    }
    if (found < 0) break;
    out.push([idx[(found + n - 1) % n], idx[found], idx[(found + 1) % n]]);
    idx.splice(found, 1);
    i = found; // reihum weiter, damit nicht alle Dreiecke an einer Ecke hängen
  }
  return out;
}

const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);

interface Face {
  /** Zeile und Spalte je Ecke. */
  v: Array<[number, number]>;
  n: Vec3;
}

export function buildLoft(p: LoftParams): MeshData {
  const out = new MeshBuilder();
  const sides = Math.max(3, Math.min(L.maxSides, Math.round(p.sides ?? 32)));
  const rings = buildRings(p.sections, sides);
  const N = rings[0].length;
  const all: Row[] = p.sections.map((s, i) => [s.at[1], s.at[0], s.at[2], ...rings[i].flat()]);
  // Gleiche Nachbarn ergeben keine Fläche.
  const kept = all.map((r, i) => i === 0 || r.some((v, k) => Math.abs(v - all[i - 1][k]) > 1e-6));
  let rows = all.filter((_, i) => kept[i]);
  if (rows.length < 2) return out.toMeshData();
  if (p.smooth) {
    // Höchstens 4 Vertices je Gitterpunkt (harte Kanten längs und quer).
    const maxRows = Math.floor((L.maxVertices - 4 * N) / (4 * (N + 1)));
    const steps = Math.max(1, Math.min(SMOOTH_STEPS, Math.floor((maxRows - 1) / (rows.length - 1))));
    if (steps > 1) rows = smoothRows(rows, steps);
  }
  const R = rows.length;
  const P: Vec3[][] = rows.map((r) => Array.from({ length: N + 1 }, (_, k) => rowPoint(r, k % N)));

  // Vorzeichen des Volumens bestimmt, welche Seite außen liegt (Reihenfolge der Querschnitte beliebig).
  let volume = 0;
  const addVolume = (a: Vec3, b: Vec3, c: Vec3): void => {
    volume += dot(a, cross(b, c));
  };
  for (let j = 0; j < R - 1; j++) {
    for (let k = 0; k < N; k++) {
      addVolume(P[j][k], P[j][k + 1], P[j + 1][k + 1]);
      addVolume(P[j][k], P[j + 1][k + 1], P[j + 1][k]);
    }
  }
  for (let k = 0; k < N; k++) {
    addVolume(P[0][0], P[0][k + 1], P[0][k]);
    addVolume(P[R - 1][0], P[R - 1][k], P[R - 1][k + 1]);
  }
  const side = volume < 0 ? -1 : 1;

  // Mantelflächen mit Außennormale, je Ort gesammelt für die weiche Schattierung.
  const faces: Face[] = [];
  const around = new Map<string, Array<{ n: Vec3; w: number }>>();
  const keyOf = (q: Vec3): string => `${Math.round(q[0] * 1e6)},${Math.round(q[1] * 1e6)},${Math.round(q[2] * 1e6)}`;
  const addFace = (v: Array<[number, number]>): void => {
    const q = v.map(([j, k]) => P[j][k]);
    const c = cross(sub(q[1], q[0]), sub(q[2], q[0]));
    const l = len(c);
    if (l < 1e-12) return;
    const n: Vec3 = [(c[0] / l) * side, (c[1] / l) * side, (c[2] / l) * side];
    faces.push({ v, n });
    q.forEach((a, i) => {
      const e1 = sub(q[(i + 1) % 3], a);
      const e2 = sub(q[(i + 2) % 3], a);
      const w = Math.acos(Math.max(-1, Math.min(1, dot(e1, e2) / (len(e1) * len(e2)))));
      const key = keyOf(a);
      const list = around.get(key);
      if (list) list.push({ n, w });
      else around.set(key, [{ n, w }]);
    });
  };
  for (let j = 0; j < R - 1; j++) {
    for (let k = 0; k < N; k++) {
      addFace([[j, k], [j, k + 1], [j + 1, k + 1]]);
      addFace([[j, k], [j + 1, k + 1], [j + 1, k]]);
    }
  }

  // UV: Umfangsanteil je Zeile mal größter Umfang; Verlauf = mittlerer Abstand der Zeilen.
  const cum = P.map((row) => {
    const acc = [0];
    for (let k = 0; k < N; k++) acc.push(acc[k] + len(sub(row[k + 1], row[k])));
    return acc;
  });
  const widest = cum.reduce((a, b) => (b[N] > a[N] ? b : a));
  const V = [0];
  for (let j = 1; j < R; j++) V.push(V[j - 1] + P[j].slice(0, N).reduce((s, q, k) => s + len(sub(q, P[j - 1][k])), 0) / N);
  const uv = (j: number, k: number): Vec2 => [cum[j][N] > 1e-6 ? (cum[j][k] / cum[j][N]) * widest[N] : widest[k], V[j]];

  const emitted = new Map<number, Array<{ n: Vec3; id: number }>>();
  const vertex = (j: number, k: number, face: Vec3): number => {
    const sum: Vec3 = [0, 0, 0];
    for (const { n, w } of around.get(keyOf(P[j][k])) ?? []) {
      if (dot(n, face) < HARD_COS) continue;
      for (let i = 0; i < 3; i++) sum[i] += n[i] * w;
    }
    const l = len(sum) || 1;
    const n: Vec3 = [sum[0] / l, sum[1] / l, sum[2] / l];
    const slot = j * (N + 1) + k;
    const list = emitted.get(slot) ?? [];
    const hit = list.find((e) => dot(e.n, n) > 1 - 1e-6);
    if (hit) return hit.id;
    const id = out.vertex(P[j][k], n, uv(j, k));
    list.push({ n, id });
    emitted.set(slot, list);
    return id;
  };
  for (const f of faces) {
    const [a, b, c] = f.v.map(([j, k]) => vertex(j, k, f.n));
    out.tri(a, b, c);
  }

  if (p.caps !== false) {
    const cap = (j: number, section: LoftSection, ny: number): void => {
      const n: Vec3 = [0, ny * side, 0];
      const ids = P[j].slice(0, N).map((q) => out.vertex(q, n, [q[0], q[2]]));
      if (section.shape === 'points') {
        for (const [a, b, c] of earClip(P[j].slice(0, N).map((q): Vec2 => [q[0], q[2]]))) out.tri(ids[a], ids[b], ids[c]);
        return;
      }
      const mid = out.vertex(section.at, n, [section.at[0], section.at[2]]);
      for (let k = 0; k < N; k++) out.tri(mid, ids[k], ids[(k + 1) % N]);
    };
    cap(0, p.sections[0], 1);
    cap(R - 1, p.sections[p.sections.length - 1], -1);
  }
  return out.toMeshData();
}
