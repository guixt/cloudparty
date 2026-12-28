/**
 * Rohr mit rundem Querschnitt entlang einer 3D-Kurve. Der Querschnittsrahmen wird paralleltransportiert (kein Verdrehen);
 * bei geschlossenen Kurven verteilt sich der Restwinkel gleichmäßig über die Länge. Ecken haben eine Gehrung, der
 * Rohrradius bleibt dabei erhalten. UVs in Metern: u = um den Umfang, v = entlang des Rohres.
 * Ist der Radius größer als der Krümmungsradius, überlappt sich das Rohr an der Innenseite der Biegung.
 */
import { bool, num, req, vec3, type Rec } from './check';
import { MeshBuilder } from './meshBuilder';
import { catmullTangents, hermite } from './spline';
import { FREEFORM_LIMITS as L, type MeshData, type TubeParams, type Vec3 } from './types';

const MIN_RADIUS = 0.002;
/** Größte Streckung der Gehrung (darüber wird die Spitze gestutzt). */
const MAX_MITER = 3;
/** Ab diesem Knick (40°) ist die Ecke hart schattiert. */
const HARD_COS = Math.cos((40 * Math.PI) / 180);
/** Ab diesem Knick (175°) gilt der Pfad als umkehrend. */
const REVERSE_COS = Math.cos((175 * Math.PI) / 180);
const MIN_STEP = 1e-4;

const add = (a: Vec3, b: Vec3, s = 1): Vec3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const mul = (a: Vec3, s: number): Vec3 => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dist = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const unit = (a: Vec3): Vec3 => mul(a, 1 / (Math.hypot(...a) || 1));

/** Entfernt aufeinanderfolgende doppelte Punkte (geschlossen: auch den wiederholten Anfangspunkt am Ende). */
function distinct(path: readonly Vec3[], closed: boolean): Vec3[] {
  const out: Vec3[] = [];
  for (const q of path) if (!out.length || dist(out[out.length - 1], q) >= MIN_STEP) out.push(q);
  while (closed && out.length > 1 && dist(out[0], out[out.length - 1]) < MIN_STEP) out.pop();
  return out;
}

/** Richtungen der Teilstücke (geschlossen: mit Schlussstück). */
function directions(pts: Vec3[], closed: boolean): Vec3[] {
  return pts.slice(0, closed ? pts.length : -1).map((p, i) => unit(add(pts[(i + 1) % pts.length], p, -1)));
}

export function sanitizeTube(r: Rec): TubeParams {
  if (!Array.isArray(r.path) || r.path.length < 2) throw new Error('Freiform: path braucht mindestens 2 Punkte [x, y, z].');
  if (r.path.length > L.maxPoints) throw new Error(`Freiform: path hat höchstens ${L.maxPoints} Punkte.`);
  const closed = bool(r.closed) ?? false;
  const path = distinct(r.path.map((q, i) => vec3(q, `path[${i}]`, -L.maxSize, L.maxSize)), closed);
  const min = closed ? 3 : 2;
  if (path.length < min) throw new Error(`Freiform: path braucht mindestens ${min} verschiedene Punkte${closed ? ' (geschlossen)' : ''}.`);
  const dir = directions(path, closed);
  dir.forEach((d, i) => {
    if (i === 0 && !closed) return;
    if (dot(dir[(i - 1 + dir.length) % dir.length], d) < REVERSE_COS) throw new Error(`Freiform: path kehrt am Punkt [${path[i].join(', ')}] um; dort einen Zwischenpunkt mit seitlichem Abstand einfügen.`);
  });
  const radius = req(r.radius, 'radius', MIN_RADIUS, 20);
  const inner = num(r.inner, 'inner', 0, 0, 20);
  if (inner >= radius) throw new Error(`Freiform: inner (${inner}) muss kleiner als radius (${radius}) sein.`);
  const out: TubeParams = {
    kind: 'tube',
    path,
    radius,
    closed,
    smooth: bool(r.smooth) ?? false,
    sides: Math.round(num(r.sides, 'sides', 16, 3, L.maxSides)),
    segments: Math.round(num(r.segments, 'segments', 8, 1, L.maxSegments)),
  };
  // Ein Ring hat kein Ende, das sich verjüngen könnte; ein Hohlrohr braucht auch am Ende eine Öffnung.
  if (!closed && r.radiusEnd !== undefined && r.radiusEnd !== null) out.radiusEnd = num(r.radiusEnd, 'radiusEnd', radius, inner > 0 ? MIN_RADIUS : 0, 20);
  if (inner > 0) out.inner = inner;
  return out;
}

/** Glatte Kurve durch die Punkte (zentripetale Catmull-Rom, ohne Schlaufen). */
function smoothPath(pts: Vec3[], closed: boolean, segments: number): Vec3[] {
  const n = pts.length;
  const spans = closed ? n : n - 1;
  const h = Array.from({ length: spans }, (_, i) => Math.sqrt(dist(pts[i], pts[(i + 1) % n])));
  const m = catmullTangents(pts, h, closed);
  const out: Vec3[] = [];
  for (let i = 0; i < spans; i++) {
    const k = (i + 1) % n;
    out.push(pts[i]);
    for (let s = 1; s < segments; s++) out.push(hermite(pts[i], m[i], pts[k], m[k], h[i], s / segments) as Vec3);
  }
  if (!closed) out.push(pts[n - 1]);
  return distinct(out, closed);
}

/** Dreht v (senkrecht zu a) mit der kleinsten Drehung, die a auf b abbildet. */
function transport(v: Vec3, a: Vec3, b: Vec3): Vec3 {
  const c = 1 + dot(a, b);
  const w = c > 1e-9 ? add(v, add(a, b), -dot(v, b) / c) : v;
  return unit(add(w, b, -dot(w, b))); // Rundungsfehler nicht aufsummieren
}

export function buildTube(p: TubeParams): MeshData {
  const out = new MeshBuilder();
  const closed = !!p.closed;
  const base = distinct(p.path, closed);
  if (base.length < (closed ? 3 : 2)) return out.toMeshData();
  const sides = Math.max(3, Math.min(L.maxSides, Math.round(p.sides ?? 16)));
  const ratio = p.inner && p.inner > 0 ? Math.min(0.999, p.inner / p.radius) : 0;

  let pts = base;
  if (p.smooth) {
    // Unterteilung so begrenzen, dass maxVertices nicht überschritten wird (innen + außen, Deckel).
    const perRing = (sides + 1) * (ratio ? 2 : 1);
    const maxRings = Math.floor(L.maxVertices / perRing) - 5;
    const segments = Math.max(1, Math.min(Math.round(p.segments ?? 8), Math.floor(maxRings / base.length)));
    pts = smoothPath(base, closed, segments);
  }

  const n = pts.length;
  const dir = directions(pts, closed);
  const nSeg = dir.length;
  const cum = [0];
  for (let i = 0; i < nSeg; i++) cum.push(cum[i] + dist(pts[i], pts[(i + 1) % n]));
  const total = cum[nSeg];
  const r0 = p.radius;
  const r1 = closed ? r0 : (p.radiusEnd ?? r0);
  const slope = (r1 - r0) / total;

  // Rahmen je Teilstück: U startet möglichst nach oben, V = Richtung × U.
  const up: Vec3 = Math.abs(dir[0][1]) > 0.99 ? [1, 0, 0] : [0, 1, 0];
  const U: Vec3[] = [unit(add(up, dir[0], -dot(up, dir[0])))];
  for (let i = 1; i < nSeg; i++) U.push(transport(U[i - 1], dir[i - 1], dir[i]));
  const V = U.map((u, i) => cross(dir[i], u));
  let rest = 0;
  if (closed) {
    const back = transport(U[nSeg - 1], dir[nSeg - 1], dir[0]);
    rest = Math.atan2(dot(back, V[0]), dot(back, U[0]));
  }

  /** Radialvektoren (Länge 1) des Rings am Punkt i, gesehen im Teilstück s. */
  const radial = (i: number, s: number): Vec3[] => {
    // Geschlossener Ring: Punkt 0 und Punkt nSeg sind derselbe; der Restwinkel zählt nur im letzten Teilstück.
    const at = !closed ? 0 : i === 0 && s === nSeg - 1 ? total : i === nSeg && s === 0 ? 0 : cum[i];
    return Array.from({ length: sides + 1 }, (_, k) => {
      const a = (2 * Math.PI * (k % sides)) / sides - (rest * at) / total;
      return add(mul(U[s], Math.cos(a)), V[s], Math.sin(a));
    });
  };

  // Ringe: Versatz zur Mitte je Meter Radius (Gehrung eingerechnet) und dessen Anteil entlang des folgenden Teilstücks.
  const offs: Vec3[][] = [];
  const along: number[][] = [];
  for (let i = 0; i <= nSeg; i++) {
    if (i === nSeg) {
      offs.push(closed ? offs[0] : radial(i, nSeg - 1));
      along.push(closed ? along[0] : offs[i].map(() => 0));
      continue;
    }
    const o = radial(i, i);
    if (i === 0 && !closed) {
      offs.push(o);
      along.push(o.map(() => 0));
      continue;
    }
    const a = dir[(i - 1 + nSeg) % nSeg];
    const b = dir[i];
    const c = Math.max(1e-9, 1 + dot(a, b));
    const stretch = Math.sqrt(2 / c); // = 1 / cos(halber Knickwinkel)
    const t = o.map((q) => -dot(q, a) / c);
    const axis = unit(cross(a, b));
    offs.push(
      o.map((q, k) => {
        const m = add(q, b, t[k]);
        if (stretch <= MAX_MITER) return m;
        const side = mul(axis, dot(m, axis));
        return add(side, add(m, side, -1), MAX_MITER / stretch);
      }),
    );
    along.push(t.map((v) => v * Math.min(1, MAX_MITER / stretch)));
  }

  const radiusAt = (i: number): number => (i === nSeg ? r1 : r0 + slope * cum[i]);
  const center = (i: number): Vec3 => pts[i % n];
  const pos = (i: number, k: number, f: number): Vec3 => add(center(i), offs[i][k], radiusAt(i) * f);

  /** Mantel: f = Anteil des Radius (1 außen, ratio innen), sign = Richtung der Normalen. */
  const wall = (f: number, sign: 1 | -1): void => {
    const tilt = slope * f;
    const circ = 2 * Math.PI * r0 * f;
    const row = (i: number, segs: number[], vSign: number): number[] => {
      const frames = segs.map((s) => ({ d: dir[s], o: radial(i, s) }));
      return offs[i].map((_, k) => {
        let nrm: Vec3 = [0, 0, 0];
        for (const { d, o } of frames) nrm = add(nrm, add(o[k], d, -tilt), sign);
        return out.vertex(pos(i, k, f), nrm, [(circ * k) / sides, cum[i] + vSign * along[i][k] * radiusAt(i) * f]);
      });
    };
    const start: number[][] = [];
    const end: number[][] = [];
    for (let i = 0; i <= nSeg; i++) {
      const prev = i > 0 ? i - 1 : closed ? nSeg - 1 : -1;
      const next = i < nSeg ? i : closed ? 0 : -1;
      const hard = prev >= 0 && next >= 0 && !p.smooth && dot(dir[prev], dir[next]) < HARD_COS;
      if (hard) {
        if (i > 0) end[i] = row(i, [prev], -1);
        if (i < nSeg) start[i] = row(i, [next], 1);
      } else start[i] = end[i] = row(i, [prev, next].filter((s) => s >= 0), 0);
    }
    for (let i = 0; i < nSeg; i++) for (let k = 0; k < sides; k++) out.quad(start[i][k], start[i][k + 1], end[i + 1][k + 1], end[i + 1][k]);
  };

  wall(1, 1);
  if (ratio) wall(ratio, -1);

  if (!closed) {
    for (const i of [0, nSeg]) {
      const R = radiusAt(i);
      if (R <= 0) continue;
      const s = i === 0 ? 0 : nSeg - 1;
      const nrm = mul(dir[s], i === 0 ? -1 : 1);
      const ring = (f: number): number[] => radial(i, s).map((o, k) => out.vertex(pos(i, k, f), nrm, [dot(o, U[s]) * R * f, dot(o, V[s]) * R * f]));
      const outer = ring(1);
      if (ratio) {
        const innerIds = ring(ratio);
        for (let k = 0; k < sides; k++) out.quad(outer[k], outer[k + 1], innerIds[k + 1], innerIds[k]);
      } else {
        const mid = out.vertex(center(i), nrm, [0, 0]);
        for (let k = 0; k < sides; k++) out.tri(mid, outer[k], outer[k + 1]);
      }
    }
  }
  return out.toMeshData();
}
