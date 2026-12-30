/**
 * Genaue Prüfungen für Freiformen auf Dreiecksbasis (statt der groben Hülle):
 *  - Überschneidung Freiform ↔ Quader (OBB) und Freiform ↔ Freiform per Trennachsen-Test (SAT) je Dreieck,
 *  - Spalten: Freiformen, die einem anderen Objekt sehr nahe kommen (1–15 cm), es aber nicht berühren.
 * Reine Rechnung ohne Szene; das Netz kommt aus `shared/freeform` (Schnitte werden über die Dreiecksmitten berücksichtigt).
 */
import type { EntitySpec, Quat, Vec3 } from '../../../shared/types';
import { FREEFORM_LIMITS, FREEFORM_REF, buildFreeformMesh, sanitizeFreeformState, type CutOp, type FreeformState } from '../../../shared/freeform';
import { rotateVec, yawQuat } from './buildGeometry';
import type { Obb } from './overlap';

/** Weltnetz einer Freiform (nur die Dreiecke, die nicht durch Schnitte entfernt sind). */
export interface WorldMesh {
  id: string;
  /** Verschweißte Weltpositionen (x, y, z je Punkt). */
  pos: Float64Array;
  /** Dreiecke als Indizes in `pos`. */
  tris: Uint32Array;
  min: Vec3;
  max: Vec3;
  /** Indizes der Randpunkte (Kanten, die nur zu einem Dreieck gehören). Leer bei geschlossenen Körpern. */
  boundary: Uint32Array;
  /** Dicke der Freiform (Sweep-Wand, Platte mit Dicke), 0 = einseitige Fläche. */
  thickness: number;
}

const WELD = 1e-4;

function insideCut(p: Vec3, c: CutOp): boolean {
  let d: Vec3 = [p[0] - c.pos[0], p[1] - c.pos[1], p[2] - c.pos[2]];
  if (c.rotY) d = rotateVec(yawQuat(-c.rotY), d);
  const [sx, sy, sz] = c.size;
  if (c.shape === 'box') return Math.abs(d[0]) <= sx / 2 && Math.abs(d[1]) <= sy / 2 && Math.abs(d[2]) <= sz / 2;
  if (c.shape === 'cylinder') return Math.abs(d[1]) <= sy / 2 && (d[0] / (sx / 2)) ** 2 + (d[2] / (sz / 2)) ** 2 <= 1;
  return (d[0] / (sx / 2)) ** 2 + (d[1] / (sy / 2)) ** 2 + (d[2] / (sz / 2)) ** 2 <= 1;
}

function thicknessOf(s: FreeformState): number {
  if (s.kind === 'sweep') return s.thickness;
  if (s.kind === 'patch') return s.thickness ?? 0;
  if (s.kind === 'extrude') return s.height;
  if (s.kind === 'rbox') return Math.min(...s.size);
  if (s.kind === 'tube') return 2 * Math.min(s.radius, s.radiusEnd ?? s.radius);
  return 0;
}

const cache = new Map<string, WorldMesh | null>();

/** Weltnetz einer Freiform-Entity (gecacht nach id, State und Transform); null bei unbrauchbarem State oder zu großem Netz. */
export function freeformWorldMesh(e: EntitySpec): WorldMesh | null {
  if (e.ref !== FREEFORM_REF) return null;
  const key = `${e.id}|${JSON.stringify(e.state)}|${JSON.stringify(e.transform)}`;
  if (cache.has(key)) return cache.get(key)!;
  let result: WorldMesh | null = null;
  try {
    const state = sanitizeFreeformState(e.state);
    const m = buildFreeformMesh(state);
    if (m.positions.length / 3 <= FREEFORM_LIMITS.maxVertices) result = toWorld(e, state, m.positions, m.indices);
  } catch {
    result = null;
  }
  if (cache.size > 64) cache.clear();
  cache.set(key, result);
  return result;
}

function toWorld(e: EntitySpec, state: FreeformState, positions: number[], indices: number[]): WorldMesh {
  const [sx, sy, sz] = e.transform.scale;
  const rot = e.transform.rot as Quat;
  const p0 = e.transform.pos;
  const cuts = state.cuts ?? [];
  // Punkte verschweißen (Nähte von Drehkörpern und Flächen haben doppelte Punkte), damit Ränder richtig erkannt werden.
  const weld = new Map<string, number>();
  const remap = new Int32Array(positions.length / 3);
  const local: number[] = [];
  const world: number[] = [];
  for (let i = 0; i < positions.length / 3; i++) {
    const x = positions[i * 3];
    const y = positions[i * 3 + 1];
    const z = positions[i * 3 + 2];
    const k = `${Math.round(x / WELD)},${Math.round(y / WELD)},${Math.round(z / WELD)}`;
    let idx = weld.get(k);
    if (idx === undefined) {
      idx = local.length / 3;
      weld.set(k, idx);
      local.push(x, y, z);
      const w = rotateVec(rot, [x * sx, y * sy, z * sz]);
      world.push(p0[0] + w[0], p0[1] + w[1], p0[2] + w[2]);
    }
    remap[i] = idx;
  }
  let raw: number[] = [];
  for (let t = 0; t < indices.length; t += 3) {
    const a = remap[indices[t]];
    const b = remap[indices[t + 1]];
    const c = remap[indices[t + 2]];
    if (a !== b && b !== c && a !== c) raw.push(a, b, c);
  }
  if (cuts.length > 0) raw = subdivide(raw, local, world, (x, y, z) => {
    const w = rotateVec(rot, [x * sx, y * sy, z * sz]);
    return [p0[0] + w[0], p0[1] + w[1], p0[2] + w[2]];
  }, [Math.abs(sx), Math.abs(sy), Math.abs(sz)]);
  const tris: number[] = [];
  for (let t = 0; t < raw.length; t += 3) {
    const [a, b, c] = [raw[t], raw[t + 1], raw[t + 2]];
    if (cuts.length > 0) {
      const mid: Vec3 = [0, 1, 2].map((k) => (local[a * 3 + k] + local[b * 3 + k] + local[c * 3 + k]) / 3) as Vec3;
      if (cuts.some((cut) => insideCut(mid, cut))) continue;
    }
    tris.push(a, b, c);
  }
  // Randkanten: Kanten, die genau einem Dreieck gehören
  const edgeCount = new Map<string, number>();
  const ek = (u: number, v: number) => (u < v ? `${u}_${v}` : `${v}_${u}`);
  for (let t = 0; t < tris.length; t += 3) {
    for (const [u, v] of [[tris[t], tris[t + 1]], [tris[t + 1], tris[t + 2]], [tris[t + 2], tris[t]]]) {
      const key = ek(u, v);
      edgeCount.set(key, (edgeCount.get(key) ?? 0) + 1);
    }
  }
  const boundary = new Set<number>();
  for (const [key, n] of edgeCount) {
    if (n !== 1) continue;
    const [u, v] = key.split('_').map(Number);
    boundary.add(u);
    boundary.add(v);
  }
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < world.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], world[i + k]);
      max[k] = Math.max(max[k], world[i + k]);
    }
  }
  const scaleMin = Math.min(Math.abs(sx), Math.abs(sy), Math.abs(sz));
  return { id: e.id, pos: Float64Array.from(world), tris: Uint32Array.from(tris), min, max, boundary: Uint32Array.from(boundary), thickness: thicknessOf(state) * scaleMin };
}

const MAX_EDGE = 0.2;
const MAX_SUBDIVIDED_TRIS = 60_000;

/**
 * Teilt große Dreiecke (längste Kante in Welt-Metern > MAX_EDGE) an der längsten Kante, damit Schnitte über die Dreiecksmitten
 * genau genug erkannt werden. Neue Punkte werden an `local`/`world` angehängt; gemeinsame Kantenmitten werden geteilt.
 */
function subdivide(tris: number[], local: number[], world: number[], toWorld: (x: number, y: number, z: number) => number[], scale: number[]): number[] {
  const mids = new Map<string, number>();
  const len2 = (i: number, j: number) => {
    let s = 0;
    for (let k = 0; k < 3; k++) s += ((local[i * 3 + k] - local[j * 3 + k]) * scale[k]) ** 2;
    return s;
  };
  const mid = (i: number, j: number) => {
    const key = i < j ? `${i}_${j}` : `${j}_${i}`;
    let m = mids.get(key);
    if (m === undefined) {
      m = local.length / 3;
      const x = (local[i * 3] + local[j * 3]) / 2;
      const y = (local[i * 3 + 1] + local[j * 3 + 1]) / 2;
      const z = (local[i * 3 + 2] + local[j * 3 + 2]) / 2;
      local.push(x, y, z);
      world.push(...toWorld(x, y, z));
      mids.set(key, m);
    }
    return m;
  };
  let queue = tris.slice();
  const out: number[] = [];
  const limit2 = MAX_EDGE * MAX_EDGE;
  while (queue.length > 0) {
    const next: number[] = [];
    for (let t = 0; t < queue.length; t += 3) {
      const [a, b, c] = [queue[t], queue[t + 1], queue[t + 2]];
      const e = [len2(a, b), len2(b, c), len2(c, a)];
      const k = e.indexOf(Math.max(...e));
      if (e[k] <= limit2 || out.length + next.length + queue.length - t > MAX_SUBDIVIDED_TRIS * 3) {
        out.push(a, b, c);
        continue;
      }
      if (k === 0) { const m = mid(a, b); next.push(a, m, c, m, b, c); }
      else if (k === 1) { const m = mid(b, c); next.push(a, b, m, a, m, c); }
      else { const m = mid(c, a); next.push(a, b, m, m, b, c); }
    }
    queue = next;
  }
  return out;
}

// ---------------------------------------------------------------- Vektoren und SAT

type V = Vec3;
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

function pt(m: WorldMesh, i: number): V {
  return [m.pos[i * 3], m.pos[i * 3 + 1], m.pos[i * 3 + 2]];
}

function triOf(m: WorldMesh, t: number): [V, V, V] {
  return [pt(m, m.tris[t]), pt(m, m.tris[t + 1]), pt(m, m.tris[t + 2])];
}

/**
 * Kleinste Verschiebung, die zwei konvexe Punktmengen über die gegebenen Achsen trennt; null = getrennt (Berührung zählt als getrennt).
 * Gemessen wird die Schiebestrecke, nicht die Überlappungslänge: Ein flaches Dreieck, das in einen Quader ragt, hat entlang
 * seiner Normalen eine Überlappungslänge von 0, muss aber um die Eindringtiefe verschoben werden.
 */
function satDepth(a: V[], b: V[], axes: V[]): number | null {
  let best = Infinity;
  for (const axis of axes) {
    const len = Math.hypot(axis[0], axis[1], axis[2]);
    if (len < 1e-9) continue;
    const n: V = [axis[0] / len, axis[1] / len, axis[2] / len];
    let amin = Infinity;
    let amax = -Infinity;
    let bmin = Infinity;
    let bmax = -Infinity;
    for (const p of a) {
      const d = dot(p, n);
      if (d < amin) amin = d;
      if (d > amax) amax = d;
    }
    for (const p of b) {
      const d = dot(p, n);
      if (d < bmin) bmin = d;
      if (d > bmax) bmax = d;
    }
    const push = Math.min(amax - bmin, bmax - amin);
    if (push <= 1e-6) return null;
    if (push < best) best = push;
  }
  return best === Infinity ? null : best;
}

function obbCorners(o: Obb): V[] {
  const out: V[] = [];
  for (const sx of [-1, 1])
    for (const sy of [-1, 1])
      for (const sz of [-1, 1]) {
        out.push([0, 1, 2].map((k) => o.center[k] + sx * o.half[0] * o.axes[0][k] + sy * o.half[1] * o.axes[1][k] + sz * o.half[2] * o.axes[2][k]) as V);
      }
  return out;
}

function obbAabb(o: Obb): { min: V; max: V } {
  const ext = [0, 1, 2].map((k) => o.half[0] * Math.abs(o.axes[0][k]) + o.half[1] * Math.abs(o.axes[1][k]) + o.half[2] * Math.abs(o.axes[2][k]));
  return { min: [0, 1, 2].map((k) => o.center[k] - ext[k]) as V, max: [0, 1, 2].map((k) => o.center[k] + ext[k]) as V };
}

const boxesOverlap = (a: { min: V; max: V }, b: { min: V; max: V }, pad = 0) => a.min[0] <= b.max[0] + pad && a.max[0] >= b.min[0] - pad && a.min[1] <= b.max[1] + pad && a.max[1] >= b.min[1] - pad && a.min[2] <= b.max[2] + pad && a.max[2] >= b.min[2] - pad;

function triBox(t: [V, V, V]): { min: V; max: V } {
  return { min: [0, 1, 2].map((k) => Math.min(t[0][k], t[1][k], t[2][k])) as V, max: [0, 1, 2].map((k) => Math.max(t[0][k], t[1][k], t[2][k])) as V };
}

export interface MeshHit {
  depth: number;
  /** Ungefährer Ort der tiefsten Stelle (Mitte des betroffenen Dreiecks). */
  at: Vec3;
  /** Achse der kleinsten Trennung (Normale der getroffenen Fläche bzw. Quader-Achse). */
  axis: Vec3;
  /**
   * Gesetzt, wenn statt eines Flächenschnitts innenliegende Punkte gefunden wurden: true = das Teil steckt vollständig im
   * geschlossenen Körper (gilt nie als normale Verbindung), false = teilweise (z. B. deckungsgleiche Wände).
   */
  contained?: boolean;
}

/** Liegt der Punkt im geschlossenen Netz? Strahl in leicht schräger Richtung, Schnitte zählen (gerade = außen). */
export function pointInMesh(p: V, m: WorldMesh): boolean {
  if (m.boundary.length > 0) return false;
  if (p[0] < m.min[0] || p[0] > m.max[0] || p[1] < m.min[1] || p[1] > m.max[1] || p[2] < m.min[2] || p[2] > m.max[2]) return false;
  const dir: V = [1, 0.000731, 0.000917];
  // Der Strahl driftet über die Netzbreite minimal in y und z; die Vorauswahl lässt dafür Spielraum.
  const slack = (m.max[0] - p[0]) * 0.001 + 0.01;
  let hits = 0;
  for (let t = 0; t < m.tris.length; t += 3) {
    const [a, b, c] = triOf(m, t);
    if (Math.max(a[0], b[0], c[0]) < p[0]) continue;
    if (Math.min(a[1], b[1], c[1]) > p[1] + slack || Math.max(a[1], b[1], c[1]) < p[1] - slack) continue;
    if (Math.min(a[2], b[2], c[2]) > p[2] + slack || Math.max(a[2], b[2], c[2]) < p[2] - slack) continue;
    // Möller–Trumbore
    const e1 = sub(b, a);
    const e2 = sub(c, a);
    const h = cross(dir, e2);
    const det = dot(e1, h);
    if (Math.abs(det) < 1e-12) continue;
    const f = 1 / det;
    const s = sub(p, a);
    const u = f * dot(s, h);
    if (u < 0 || u > 1) continue;
    const q = cross(s, e1);
    const v = f * dot(dir, q);
    if (v < 0 || u + v > 1) continue;
    if (f * dot(e2, q) > 1e-9) hits++;
  }
  return hits % 2 === 1;
}

/** Wie tief stecken die Punkte im geschlossenen Netz (größter Abstand eines innenliegenden Punkts zur Oberfläche)? */
function containedDepth(points: V[], m: WorldMesh): { depth: number; at: V; all: boolean } | null {
  let best: { depth: number; at: V } | null = null;
  let inside = 0;
  for (const p of points) {
    if (!pointInMesh(p, m)) continue;
    inside++;
    const d = distPointMesh(p, m, Math.max(m.max[0] - m.min[0], m.max[1] - m.min[1], m.max[2] - m.min[2]));
    if (!best || d > best.depth) best = { depth: d, at: p };
  }
  return best ? { ...best, all: inside === points.length } : null;
}

/** Tiefste Durchdringung zwischen Freiform-Netz und Quader. */
export function meshVsObb(m: WorldMesh, o: Obb): MeshHit | null {
  const box = obbAabb(o);
  if (!boxesOverlap(m, box)) return null;
  const corners = obbCorners(o);
  let best: MeshHit | null = null;
  for (let t = 0; t < m.tris.length; t += 3) {
    const tri = triOf(m, t);
    if (!boxesOverlap(triBox(tri), box)) continue;
    const e = [sub(tri[1], tri[0]), sub(tri[2], tri[1]), sub(tri[0], tri[2])];
    const n = cross(e[0], e[1]);
    const axes: V[] = [o.axes[0], o.axes[1], o.axes[2], n];
    for (const edge of e) for (const ax of o.axes) axes.push(cross(edge, ax));
    const d = satDepth(tri, corners, axes);
    if (d !== null && (!best || d > best.depth)) {
      const at = [0, 1, 2].map((k) => (tri[0][k] + tri[1][k] + tri[2][k]) / 3) as V;
      best = { depth: d, at, axis: dominantAxis(o, at) };
    }
  }
  if (best) return best;
  // Kein Flächenschnitt: steckt der Quader ganz im geschlossenen Körper?
  const inside = containedDepth([o.center, ...corners], m);
  return inside ? { depth: inside.depth, at: inside.at, axis: o.axes[0], contained: inside.all } : null;
}

/** Quader-Achse, entlang der der Punkt am wenigsten tief steckt (sinnvollste Verschiebungsrichtung). */
function dominantAxis(o: Obb, p: V): V {
  const d = sub(p, o.center);
  let best = 0;
  let bestRoom = Infinity;
  for (let k = 0; k < 3; k++) {
    const room = o.half[k] - Math.abs(dot(d, o.axes[k]));
    if (room < bestRoom) {
      bestRoom = room;
      best = k;
    }
  }
  return o.axes[best];
}

/** Gleichmäßiges Gitter über die Dreiecke eines Netzes für schnelle Nachbarschaftssuche. */
class TriGrid {
  private cells = new Map<string, number[]>();
  readonly cell: number;
  constructor(readonly m: WorldMesh) {
    const size = Math.max(m.max[0] - m.min[0], m.max[1] - m.min[1], m.max[2] - m.min[2], 0.01);
    const n = Math.max(1, m.tris.length / 3);
    this.cell = Math.max(size / Math.max(4, Math.cbrt(n) * 2), 0.05);
    for (let t = 0; t < m.tris.length; t += 3) {
      const b = triBox(triOf(m, t));
      this.forCells(b, (key) => {
        const list = this.cells.get(key);
        if (list) list.push(t);
        else this.cells.set(key, [t]);
      });
    }
  }
  private forCells(b: { min: V; max: V }, fn: (key: string) => void): void {
    const c = this.cell;
    const lo = b.min.map((v) => Math.floor(v / c));
    const hi = b.max.map((v) => Math.floor(v / c));
    for (let x = lo[0]; x <= hi[0]; x++) for (let y = lo[1]; y <= hi[1]; y++) for (let z = lo[2]; z <= hi[2]; z++) fn(`${x},${y},${z}`);
  }
  query(b: { min: V; max: V }): number[] {
    const out = new Set<number>();
    this.forCells(b, (key) => {
      for (const t of this.cells.get(key) ?? []) out.add(t);
    });
    return [...out];
  }
}

const gridCache = new WeakMap<WorldMesh, TriGrid>();
function gridOf(m: WorldMesh): TriGrid {
  let g = gridCache.get(m);
  if (!g) {
    g = new TriGrid(m);
    gridCache.set(m, g);
  }
  return g;
}

const MAX_PAIR_TESTS = 400_000;

/** Tiefste Durchdringung zweier Freiform-Netze (Dreieck gegen Dreieck). */
export function meshVsMesh(a: WorldMesh, b: WorldMesh): MeshHit | null {
  if (!boxesOverlap(a, b)) return null;
  const grid = gridOf(b);
  let best: MeshHit | null = null;
  let tests = 0;
  for (let t = 0; t < a.tris.length; t += 3) {
    const ta = triOf(a, t);
    const boxA = triBox(ta);
    if (!boxesOverlap(boxA, b)) continue;
    const ea = [sub(ta[1], ta[0]), sub(ta[2], ta[1]), sub(ta[0], ta[2])];
    const na = cross(ea[0], ea[1]);
    for (const u of grid.query(boxA)) {
      if (++tests > MAX_PAIR_TESTS) return best;
      const tb = triOf(b, u);
      if (!boxesOverlap(boxA, triBox(tb))) continue;
      const eb = [sub(tb[1], tb[0]), sub(tb[2], tb[1]), sub(tb[0], tb[2])];
      const nb = cross(eb[0], eb[1]);
      const axes: V[] = [na, nb];
      for (const x of ea) for (const y of eb) axes.push(cross(x, y));
      const d = satDepth(ta, tb, axes);
      if (d !== null && (!best || d > best.depth)) {
        const len = Math.hypot(nb[0], nb[1], nb[2]) || 1;
        best = { depth: d, at: [0, 1, 2].map((k) => (ta[0][k] + ta[1][k] + ta[2][k]) / 3) as V, axis: [nb[0] / len, nb[1] / len, nb[2] / len] };
      }
    }
  }
  if (best) return best;
  // Kein Flächenschnitt: liegt ein Netz ganz im anderen?
  for (const [inner, outer] of [[a, b], [b, a]] as const) {
    // Punkte und Dreiecksmitten: Bei deckungsgleichen Flächen (zwei Wände in einer Linie) liegen die Ecken auf der Oberfläche,
    // die Mitten der Endflächen aber eindeutig innen.
    const sample: V[] = [];
    const step = Math.max(1, Math.floor(inner.pos.length / 3 / 32));
    for (let i = 0; i < inner.pos.length / 3; i += step) sample.push(pt(inner, i));
    const tstep = Math.max(1, Math.floor(inner.tris.length / 3 / 64)) * 3;
    for (let t = 0; t < inner.tris.length; t += tstep) {
      const tri = triOf(inner, t);
      sample.push([0, 1, 2].map((k) => (tri[0][k] + tri[1][k] + tri[2][k]) / 3) as V);
    }
    const inside = containedDepth(sample, outer);
    if (inside) return { depth: inside.depth, at: inside.at, axis: [0, 1, 0], contained: inside.all };
  }
  return null;
}

// ---------------------------------------------------------------- Abstände (Spalten)

/** Abstand Punkt–Quader (0 innen). */
export function distPointObb(p: V, o: Obb): number {
  const d = sub(p, o.center);
  let s = 0;
  for (let k = 0; k < 3; k++) {
    const out = Math.abs(dot(d, o.axes[k])) - o.half[k];
    if (out > 0) s += out * out;
  }
  return Math.sqrt(s);
}

/** Abstand Punkt–Dreieck (Ericson, Real-Time Collision Detection 5.1.5). */
function distPointTri(p: V, a: V, b: V, c: V): number {
  const ab = sub(b, a);
  const ac = sub(c, a);
  const ap = sub(p, a);
  const d1 = dot(ab, ap);
  const d2 = dot(ac, ap);
  const len = (v: V) => Math.hypot(v[0], v[1], v[2]);
  if (d1 <= 0 && d2 <= 0) return len(ap);
  const bp = sub(p, b);
  const d3 = dot(ab, bp);
  const d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return len(bp);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) {
    const v = d1 / (d1 - d3);
    return len(sub(p, [a[0] + v * ab[0], a[1] + v * ab[1], a[2] + v * ab[2]]));
  }
  const cp = sub(p, c);
  const d5 = dot(ab, cp);
  const d6 = dot(ac, cp);
  if (d6 >= 0 && d5 <= d6) return len(cp);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) {
    const w = d2 / (d2 - d6);
    return len(sub(p, [a[0] + w * ac[0], a[1] + w * ac[1], a[2] + w * ac[2]]));
  }
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) {
    const w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    return len(sub(p, [b[0] + w * (c[0] - b[0]), b[1] + w * (c[1] - b[1]), b[2] + w * (c[2] - b[2])]));
  }
  const denom = 1 / (va + vb + vc);
  const v = vb * denom;
  const w = vc * denom;
  return len(sub(p, [a[0] + ab[0] * v + ac[0] * w, a[1] + ab[1] * v + ac[1] * w, a[2] + ab[2] * v + ac[2] * w]));
}

/** Abstand Punkt–Netz innerhalb des Suchradius; Infinity, wenn nichts näher liegt. */
export function distPointMesh(p: V, m: WorldMesh, radius: number): number {
  const q = { min: [p[0] - radius, p[1] - radius, p[2] - radius] as V, max: [p[0] + radius, p[1] + radius, p[2] + radius] as V };
  if (!boxesOverlap(q, m)) return Infinity;
  let best = Infinity;
  for (const t of gridOf(m).query(q)) {
    const [a, b, c] = triOf(m, t);
    const d = distPointTri(p, a, b, c);
    if (d < best) best = d;
  }
  return best;
}

/** Punkte, die für die Spaltenprüfung abgetastet werden: Randpunkte offener Flächen, sonst (bei geschlossenen Körpern) alle Punkte; höchstens `limit`. */
export function probePoints(m: WorldMesh, limit = 1500): { points: V[]; boundary: boolean } {
  const boundary = m.boundary.length > 0;
  const src = boundary ? Array.from(m.boundary) : Array.from({ length: m.pos.length / 3 }, (_, i) => i);
  const step = Math.max(1, Math.ceil(src.length / limit));
  const points: V[] = [];
  for (let i = 0; i < src.length; i += step) points.push(pt(m, src[i]));
  return { points, boundary };
}

/** Abtastpunkte auf den 12 Kanten eines Quaders (für Spaltenprüfungen mit Grundformen als prüfendem Teil). */
export function obbEdgePoints(o: Obb, perEdge = 8): V[] {
  const c = obbCorners(o);
  const edges: [number, number][] = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const out: V[] = [];
  for (const [i, j] of edges)
    for (let s = 0; s <= perEdge; s++) {
      const t = s / perEdge;
      out.push([0, 1, 2].map((k) => c[i][k] + (c[j][k] - c[i][k]) * t) as V);
    }
  return out;
}
