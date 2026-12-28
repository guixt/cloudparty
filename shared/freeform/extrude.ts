/**
 * Extrusion eines Umrisses (mit Bögen und Löchern) nach oben, wahlweise mit gerundeten Ober- und Unterkanten.
 * Alle Ringe werden so gedreht, dass der Körper links der Laufrichtung liegt (Umriss gegen, Löcher im Uhrzeigersinn).
 * Die Fase versetzt jeden Punkt auf seiner Gehrung nach innen; der Radius wird vorher so begrenzt, dass dabei keine
 * Kante verschwindet und sich keine Ringe berühren. Dadurch bleibt die Punktzahl gleich und das Netz geschlossen.
 */
import { isRec, num, req, vec2, type Rec } from './check';
import { MeshBuilder } from './meshBuilder';
import { buildPolyline, segmentFrames } from './path';
import { FREEFORM_LIMITS as L, type ExtrudeParams, type MeshData, type PathPoint, type Vec2 } from './types';

/** Höchstzahl Stufen der Kantenrundung. */
const MAX_BEVEL_SEGMENTS = 16;
/** Höchstzahl Punkte aller aufgelösten Ringe; darüber werden Bögen gröber. */
const MAX_RING_POINTS = 3000;
/** Punkte mit kleinerem Abstand (m) gelten als gleich. */
const MERGE = 1e-5;
/** Kanten mit kleinerem Abstand (m) berühren sich. */
const TOUCH = 1e-6;
/** Kleinere Rundungen (m) entfallen. */
const MIN_BEVEL = 1e-4;
/** Anteil des größtmöglichen Versatzes, der höchstens genutzt wird (die Deckfläche behält so eine Fläche). */
const INSET_SHARE = 0.96;

/** Aufgelöster, geschlossener Ring; der Körper liegt links der Laufrichtung. */
interface Ring {
  pts: Vec2[];
  corner: boolean[];
}

const sub = (a: Vec2, b: Vec2): Vec2 => [a[0] - b[0], a[1] - b[1]];
const dot = (a: Vec2, b: Vec2) => a[0] * b[0] + a[1] * b[1];
const cross = (a: Vec2, b: Vec2) => a[0] * b[1] - a[1] * b[0];
/** Doppelte Fläche des Dreiecks a, b, c; positiv = gegen den Uhrzeigersinn (in x/z). */
const orient = (a: Vec2, b: Vec2, c: Vec2) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
const show = (p: Vec2) => `[${p.map((v) => Math.round(v * 100) / 100 + 0).join(', ')}]`;

function ringArea(pts: readonly Vec2[]): number {
  let s = 0;
  for (let i = 0; i < pts.length; i++) s += cross(sub(pts[i], pts[0]), sub(pts[(i + 1) % pts.length], pts[0]));
  return s / 2;
}

function pointSegment(p: Vec2, a: Vec2, b: Vec2): number {
  const d = sub(b, a);
  const w = sub(p, a);
  const t = Math.max(0, Math.min(1, dot(w, d) / (dot(d, d) || 1)));
  return Math.hypot(w[0] - d[0] * t, w[1] - d[1] * t);
}

/** Schneiden oder berühren sich die Strecken ab und cd? */
function segmentsMeet(a: Vec2, b: Vec2, c: Vec2, d: Vec2): boolean {
  if (Math.max(a[0], b[0]) < Math.min(c[0], d[0]) - TOUCH || Math.max(c[0], d[0]) < Math.min(a[0], b[0]) - TOUCH) return false;
  if (Math.max(a[1], b[1]) < Math.min(c[1], d[1]) - TOUCH || Math.max(c[1], d[1]) < Math.min(a[1], b[1]) - TOUCH) return false;
  if (orient(a, b, c) * orient(a, b, d) < 0 && orient(c, d, a) * orient(c, d, b) < 0) return true;
  return Math.min(pointSegment(a, c, d), pointSegment(b, c, d), pointSegment(c, a, b), pointSegment(d, a, b)) < TOUCH;
}

function insideRing(p: Vec2, pts: readonly Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i];
    const b = pts[j];
    if (a[1] > p[1] !== b[1] > p[1] && p[0] < a[0] + ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1])) inside = !inside;
  }
  return inside;
}

/** Bögen auflösen, Doppelpunkte entfernen und Laufrichtung vereinheitlichen. */
function resolveRing(points: PathPoint[], segments: number, name: string, hole: boolean): Ring {
  const line = buildPolyline(points, { closed: true, segments });
  const pts: Vec2[] = [];
  const corner: boolean[] = [];
  line.pts.forEach((p, i) => {
    const last = pts[pts.length - 1];
    if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < MERGE) corner[corner.length - 1] ||= line.corner[i];
    else {
      pts.push(p);
      corner.push(line.corner[i]);
    }
  });
  while (pts.length > 1 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < MERGE) {
    pts.pop();
    corner[0] = corner.pop()! || corner[0];
  }
  if (pts.length < 3) throw new Error(`Freiform: ${name} braucht mindestens 3 verschiedene Punkte (oder 2 mit Bögen).`);
  const { dir } = segmentFrames(pts, true);
  for (let i = 0; i < pts.length; i++) {
    const back = dir[(i + pts.length - 1) % pts.length];
    if (dot(back, dir[i]) < 0 && Math.abs(cross(back, dir[i])) < 1e-6) throw new Error(`Freiform: ${name} läuft bei ${show(pts[i])} auf sich selbst zurück.`);
    for (let j = i + 2; j < pts.length; j++) {
      if ((j + 1) % pts.length === i) continue;
      if (segmentsMeet(pts[i], pts[i + 1], pts[j], pts[(j + 1) % pts.length])) throw new Error(`Freiform: ${name} überschneidet oder berührt sich selbst (bei ${show(pts[i])} und ${show(pts[j])}).`);
    }
  }
  const area = ringArea(pts);
  if (Math.abs(area) < 1e-6) throw new Error(`Freiform: ${name} umschließt keine Fläche.`);
  if (area > 0 === hole) {
    pts.reverse();
    corner.reverse();
  }
  return { pts, corner };
}

/** Löst Umriss und Löcher auf und prüft ihre Lage zueinander. */
function resolveRings(p: ExtrudeParams): Ring[] {
  const sources = [p.outline, ...(p.holes ?? [])];
  const count = sources.reduce((s, q) => s + q.length, 0);
  const arcs = sources.reduce((s, q) => s + q.filter((v) => v.bulge).length, 0);
  const segments = Math.max(3, Math.min(p.segments ?? 12, arcs ? Math.floor((MAX_RING_POINTS - count) / arcs) + 1 : L.maxSegments));
  const name = (i: number) => (i === 0 ? 'outline' : `holes[${i - 1}]`);
  const rings = sources.map((q, i) => resolveRing(q, segments, name(i), i > 0));
  for (let i = 0; i < rings.length; i++) {
    for (let j = i + 1; j < rings.length; j++) {
      const A = rings[i].pts;
      const B = rings[j].pts;
      for (let a = 0; a < A.length; a++) {
        for (let b = 0; b < B.length; b++) {
          if (segmentsMeet(A[a], A[(a + 1) % A.length], B[b], B[(b + 1) % B.length])) {
            throw new Error(`Freiform: ${name(j)} schneidet oder berührt ${name(i)} bei ${show(B[b])}; Löcher müssen ganz im Umriss liegen und Abstand zueinander haben.`);
          }
        }
      }
      if (i === 0 && !insideRing(B[0], A)) throw new Error(`Freiform: ${name(j)} liegt außerhalb des Umrisses.`);
      if (i > 0 && (insideRing(B[0], A) || insideRing(A[0], B))) throw new Error(`Freiform: ${name(i)} und ${name(j)} liegen ineinander.`);
    }
  }
  return rings;
}

export function sanitizeExtrude(r: Rec): ExtrudeParams {
  const ring = (v: unknown, name: string): PathPoint[] => {
    if (!Array.isArray(v)) throw new Error(`Freiform: ${name} muss eine Liste von Punkten { p: [x, z], bulge? } sein.`);
    if (v.length > L.maxPoints) throw new Error(`Freiform: ${name} hat höchstens ${L.maxPoints} Punkte.`);
    const pts = v.map((q, i): PathPoint => {
      if (!isRec(q)) throw new Error(`Freiform: ${name}[${i}] muss ein Objekt { p: [x, z], bulge? } sein.`);
      const bulge = num(q.bulge, `${name}[${i}].bulge`, 0, -L.maxSize, L.maxSize);
      return { p: vec2(q.p, `${name}[${i}].p`, -L.maxSize, L.maxSize), ...(bulge ? { bulge } : {}) };
    });
    if (pts.length < 2 || (pts.length < 3 && !pts.some((q) => q.bulge))) throw new Error(`Freiform: ${name} braucht mindestens 3 Punkte (oder 2 mit Bögen).`);
    return pts;
  };
  const outline = ring(r.outline, 'outline');
  let holes: PathPoint[][] = [];
  if (r.holes !== undefined && r.holes !== null) {
    if (!Array.isArray(r.holes)) throw new Error('Freiform: holes muss eine Liste von Umrissen sein.');
    if (r.holes.length > L.maxHoles) throw new Error(`Freiform: höchstens ${L.maxHoles} Löcher.`);
    holes = r.holes.map((h, i) => ring(h, `holes[${i}]`));
  }
  const height = req(r.height, 'height', -Infinity, L.maxSize);
  if (height <= 0) throw new Error('Freiform: height muss größer als 0 sein.');
  const out: ExtrudeParams = {
    kind: 'extrude',
    outline,
    ...(holes.length ? { holes } : {}),
    height: Math.max(0.01, height),
    y0: num(r.y0, 'y0', 0, -L.maxSize, L.maxSize),
    bevel: num(r.bevel, 'bevel', 0, 0, L.maxSize),
    bevelSegments: Math.round(num(r.bevelSegments, 'bevelSegments', 4, 1, MAX_BEVEL_SEGMENTS)),
    segments: Math.round(num(r.segments, 'segments', 12, 3, L.maxSegments)),
  };
  resolveRings(out);
  return out;
}

/** Versatzrichtung je Punkt (Gehrung): Punkt + s · Richtung liegt auf beiden um s nach innen verschobenen Kanten. */
function miters(pts: Vec2[]): Vec2[] {
  const { nrm } = segmentFrames(pts, true);
  return pts.map((_, i): Vec2 => {
    const a = nrm[(i + pts.length - 1) % pts.length];
    const b = nrm[i];
    const k = Math.max(1e-9, 1 + dot(a, b));
    return [(a[0] + b[0]) / k, (a[1] + b[1]) / k];
  });
}

/** Größter Versatz nach innen, bevor eine Kante verschwindet oder ein Punkt auf eine fremde Kante trifft. */
function maxInset(rings: Ring[], dirs: Vec2[][]): number {
  let best = Infinity;
  const frames = rings.map((r) => segmentFrames(r.pts, true));
  rings.forEach(({ pts }, e) => {
    const m = dirs[e];
    for (let j = 0; j < pts.length; j++) {
      const j1 = (j + 1) % pts.length;
      const a = pts[j];
      const d = frames[e].dir[j];
      const n = frames[e].nrm[j];
      const len = dot(sub(pts[j1], a), d);
      const grow = dot(sub(m[j1], m[j]), d);
      if (grow < 0) best = Math.min(best, len / -grow);
      const shift = dot(m[j], d);
      for (let v = 0; v < rings.length; v++) {
        for (let i = 0; i < rings[v].pts.length; i++) {
          if (v === e && (i === j || i === j1)) continue;
          const w = sub(rings[v].pts[i], a);
          const gap = dot(w, n);
          const rate = 1 - dot(dirs[v][i], n);
          if (gap < -1e-9 || rate < 1e-12 || gap >= best * rate) continue;
          const s = Math.max(0, gap / rate);
          const t = dot(w, d) + s * (dot(dirs[v][i], d) - shift);
          if (t >= -1e-9 && t <= len + s * grow + 1e-9) best = s;
        }
      }
    }
  });
  return best;
}

/** Verbindet die Löcher über Brücken mit dem Umriss zu einem Ring (Liste von Indizes in `pts`). */
function bridgeHoles(pts: Vec2[], rings: number[][]): number[] {
  let poly = rings[0];
  const maxX = (ring: number[]) => Math.max(...ring.map((i) => pts[i][0]));
  const open = rings.slice(1).sort((a, b) => maxX(b) - maxX(a));
  while (open.length) {
    const hole = open.shift()!;
    const start = hole.reduce((b, _, i) => (pts[hole[i]][0] > pts[hole[b]][0] ? i : b), 0);
    const M = pts[hole[start]];
    const dist = (k: number) => Math.hypot(pts[poly[k]][0] - M[0], pts[poly[k]][1] - M[1]);
    const order = poly.map((_, k) => k).sort((a, b) => dist(a) - dist(b));
    const visible = (k: number): boolean => {
      const V = pts[poly[k]];
      const prev = pts[poly[(k + poly.length - 1) % poly.length]];
      const next = pts[poly[(k + 1) % poly.length]];
      // M muss im Innenwinkel der Ecke liegen (wählt bei Brückenpunkten die richtige Kopie).
      const left = orient(V, next, M) > 0;
      const right = orient(prev, V, M) > 0;
      if (orient(prev, V, next) > 0 ? !(left && right) : !(left || right)) return false;
      for (const ring of [poly, hole, ...open]) {
        for (let i = 0; i < ring.length; i++) {
          const a = pts[ring[i]];
          const b = pts[ring[(i + 1) % ring.length]];
          const aEnd = a === V || a === M;
          const bEnd = b === V || b === M;
          if (aEnd && bEnd) continue;
          if (aEnd || bEnd ? pointSegment(aEnd ? b : a, V, M) < 1e-9 : segmentsMeet(V, M, a, b)) return false;
        }
      }
      return true;
    };
    const k = order.find(visible) ?? order[0];
    poly = [...poly.slice(0, k + 1), ...hole.slice(start), ...hole.slice(0, start + 1), ...poly.slice(k)];
  }
  return poly;
}

/**
 * Ohrenmethode: zerlegt einen Umriss mit Löchern in Dreiecke (Indizes in `pts`). `rings[0]` läuft gegen, Löcher laufen
 * im Uhrzeigersinn (x/z). Punkte auf geraden Kanten bleiben Ecken der Zerlegung (keine Risse zu den Seitenflächen).
 */
export function triangulateRings(pts: Vec2[], rings: number[][]): number[] {
  const poly = bridgeHoles(pts, rings);
  const n = poly.length;
  let size = 0;
  for (const i of rings[0]) size = Math.max(size, Math.abs(pts[i][0] - pts[poly[0]][0]), Math.abs(pts[i][1] - pts[poly[0]][1]));
  const eps = Math.max(2e-12, 1e-13 * size);
  const next = poly.map((_, i) => (i + 1) % n);
  const prev = poly.map((_, i) => (i + n - 1) % n);
  const area = (i: number) => orient(pts[poly[prev[i]]], pts[poly[i]], pts[poly[next[i]]]);
  // Nur gestreckte und einspringende Ecken können ein Ohr blockieren; konvexe bleiben beim Abschneiden konvex.
  let blockers = poly.map((_, i) => i).filter((i) => area(i) <= eps);
  const isEar = (i: number, tol: number): boolean => {
    if (area(i) <= eps) return false;
    const [ia, ib, ic] = [poly[prev[i]], poly[i], poly[next[i]]];
    const [a, b, c] = [pts[ia], pts[ib], pts[ic]];
    for (const k of blockers) {
      const q = poly[k];
      if (q === ia || q === ib || q === ic) continue;
      const p = pts[q];
      if (orient(a, b, p) >= -tol && orient(b, c, p) >= -tol && orient(c, a, p) >= -tol) return false;
    }
    return true;
  };
  const out: number[] = [];
  let left = n;
  let at = 0;
  const scan = (tol: number): number => {
    for (let k = 0, i = at; k < left; k++, i = next[i]) if (isEar(i, tol)) return i;
    return -1;
  };
  while (left > 2) {
    let ear = scan(eps);
    if (ear < 0) ear = scan(-eps);
    if (ear < 0) {
      // Nur bei Rundungsfehlern: größte Ecke abschneiden, damit das Netz geschlossen bleibt.
      ear = at;
      for (let k = 0, i = at; k < left; k++, i = next[i]) if (area(i) > area(ear)) ear = i;
    }
    const a = prev[ear];
    const c = next[ear];
    out.push(poly[a], poly[ear], poly[c]);
    next[a] = c;
    prev[c] = a;
    left--;
    blockers = blockers.filter((k) => k !== ear && ((k !== a && k !== c) || area(k) <= eps));
    at = next[c]; // eine Ecke überspringen: gleichmäßigere Dreiecke
  }
  return out;
}

/** Stelle im senkrechten Profil: Versatz nach innen, Höhe, Anteil der Normalen nach außen und nach oben. */
interface ProfileStep {
  inset: number;
  y: number;
  out: number;
  up: number;
}

/** Profil von unten nach oben; zwischen den Bändern liegen harte Kanten. */
function profileBands(y0: number, y1: number, bevel: number, steps: number): ProfileStep[][] {
  if (bevel <= 0) return [[{ inset: 0, y: y0, out: 1, up: 0 }, { inset: 0, y: y1, out: 1, up: 0 }]];
  const straight = y1 - y0 - 2 * bevel > 1e-6;
  if (steps === 1) {
    const lower = [{ inset: bevel, y: y0, out: 1, up: -1 }, { inset: 0, y: y0 + bevel, out: 1, up: -1 }];
    const upper = [{ inset: 0, y: y1 - bevel, out: 1, up: 1 }, { inset: bevel, y: y1, out: 1, up: 1 }];
    const side = [{ inset: 0, y: y0 + bevel, out: 1, up: 0 }, { inset: 0, y: y1 - bevel, out: 1, up: 0 }];
    return straight ? [lower, side, upper] : [lower, upper];
  }
  const band: ProfileStep[] = [];
  const arc = (from: number, yc: number, first: number) => {
    for (let i = first; i <= steps; i++) {
      const th = from + ((Math.PI / 2) * i) / steps;
      band.push({ inset: bevel * (1 - Math.cos(th)), y: yc + bevel * Math.sin(th), out: Math.cos(th), up: Math.sin(th) });
    }
  };
  arc(-Math.PI / 2, y0 + bevel, 0);
  arc(0, y1 - bevel, straight ? 0 : 1);
  return [band];
}

export function buildExtrude(p: ExtrudeParams): MeshData {
  const rings = resolveRings(p);
  const y0 = p.y0 ?? 0;
  const y1 = y0 + p.height;
  const dirs = rings.map((r) => miters(r.pts));
  const wanted = Math.min(p.bevel ?? 0, p.height / 2);
  let bevel = wanted > MIN_BEVEL ? Math.min(wanted, INSET_SHARE * maxInset(rings, dirs)) : 0;
  if (bevel < MIN_BEVEL) bevel = 0;
  // Stufen verringern, bis das Netz sicher unter der Grenze bleibt (je Punkt höchstens zwei Spalten und zwei Deckelpunkte).
  const total = rings.reduce((s, r) => s + r.pts.length, 0);
  const maxRows = Math.floor((L.maxVertices - 2 * total) / (2 * total + rings.length));
  const wantedSteps = Math.max(1, Math.round(p.bevelSegments ?? 4));
  const steps = Math.min(wantedSteps, MAX_BEVEL_SEGMENTS, Math.max(1, Math.floor(maxRows / 2) - 1));
  const bands = profileBands(y0, y1, bevel, steps);

  const mb = new MeshBuilder();
  rings.forEach(({ pts, corner }, r) => {
    const n = pts.length;
    const { nrm } = segmentFrames(pts, true);
    // Spalten entlang des Rings; an harten Ecken doppelt, am Ende wiederholt sich der erste Punkt (Texturnaht).
    const cols: Array<{ i: number; n: Vec2; u: number; joined: boolean }> = [];
    let u = 0;
    for (let k = 0; k <= n; k++) {
      const i = k % n;
      const before = nrm[(i + n - 1) % n];
      const after = nrm[i];
      if (k > 0) u += Math.hypot(pts[i][0] - pts[k - 1][0], pts[i][1] - pts[k - 1][1]);
      if (corner[i]) {
        if (k > 0) cols.push({ i, n: before, u, joined: true });
        if (k < n) cols.push({ i, n: after, u, joined: false });
      } else cols.push({ i, n: [before[0] + after[0], before[1] + after[1]], u, joined: k > 0 });
    }
    let v = 0;
    for (const band of bands) {
      let below: number[] = [];
      band.forEach((step, s) => {
        if (s > 0) v += Math.hypot(step.inset - band[s - 1].inset, step.y - band[s - 1].y);
        const row = cols.map((c) => {
          const m = dirs[r][c.i];
          const len = Math.hypot(c.n[0], c.n[1]) || 1;
          return mb.vertex(
            [pts[c.i][0] + m[0] * step.inset, step.y, pts[c.i][1] + m[1] * step.inset],
            [(-c.n[0] / len) * step.out, step.up, (-c.n[1] / len) * step.out],
            [c.u, v],
          );
        });
        if (s > 0) for (let k = 1; k < cols.length; k++) if (cols[k].joined) mb.quad(below[k - 1], below[k], row[k], row[k - 1]);
        below = row;
      });
    }
  });

  // Deckel und Boden: gleiche Zerlegung des nach innen versetzten Umrisses.
  const flat: Vec2[] = [];
  const index = rings.map(({ pts }, r) => pts.map((q, i) => flat.push([q[0] + dirs[r][i][0] * bevel, q[1] + dirs[r][i][1] * bevel]) - 1));
  const tris = triangulateRings(flat, index);
  for (const up of [1, -1]) {
    // Unten gespiegeltes u, damit Texturen von außen gesehen nicht spiegelverkehrt sind.
    const ids = flat.map((q) => mb.vertex([q[0], up > 0 ? y1 : y0, q[1]], [0, up, 0], [q[0] * up, q[1]]));
    for (let t = 0; t < tris.length; t += 3) mb.tri(ids[tris[t]], ids[tris[t + 1]], ids[tris[t + 2]]);
  }
  return mb.toMeshData();
}
