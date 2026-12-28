/**
 * Raumprüfung für check_zone (reine Rechnung, ohne Store und Szene): Inhalt einer Zone, belegte und freie Fläche,
 * hinausragende Teile, Überschneidungen und Durchgangsbreite von den Türen in den Raum.
 *
 * Grundrisse sind konvexe Flächen je Objekt (Quader gedreht, Zylinder rund, Freiformen aus ihren Dreiecken). Hindernis ist,
 * was in der Laufhöhe steht (über 5 cm, unter 1,9 m über dem Boden): Teppiche und Deckenlampen stören nicht.
 */
import { pointInPolygon, polygonArea, polygonBounds, zoneAt, type SiteLevel, type SiteSpec, type SiteZone } from '../../../shared/site';
import type { Vec2 } from '../../../shared/freeform/types';
import type { EntitySpec, Quat, Vec3 } from '../../../shared/types';
import { FREEFORM_REF } from '../../../shared/freeform';
import { rotateVec } from './buildGeometry';
import { entityBox } from './buildTools';
import { freeformWorldMesh, meshVsObb, pointInMesh, type WorldMesh } from './meshCollide';
import { FREEFORM_MIN_DEPTH, OVERLAP_MIN_DEPTH, findOverlaps, obbOf, penetration, type Obb } from './overlap';

const STEP_HEIGHT = 0.05;
const WALK_HEIGHT = 1.9;
/** Teile dürfen so weit über den Rand der Zone reichen, ohne gemeldet zu werden. */
const EDGE_TOLERANCE = 0.05;
/** Liegt mehr als dieser Anteil des Grundrisses außerhalb, gehört das Teil zur Hülle (Wand, Fassade) statt zum Rauminhalt. */
const MAX_OUTSIDE_SHARE = 0.4;
/** Eine Tür gilt bis zu diesem Abstand als am Rand der Zone (Türmitte in der Wandachse). */
export const DOOR_EDGE_DISTANCE = 0.6;
/** Schmaler als das kommt niemand durch. */
const IMPASSABLE = 0.3;

/** Ohne feste Körper oder ohne Bedeutung für den Platz im Raum. */
const IGNORED_REFS = new Set(['EntitySpec.light', 'EntitySpec.sound', 'EntitySpec.avatar-spawn', 'EntitySpec.water', 'EntitySpec.waterfall']);

/** Maße der einfachen Möbel-Bausteine (src/world/entities/prefabs.ts); entityBox schätzt sie nur aus der Skalierung. */
function prefabSize(e: EntitySpec): Vec3 | null {
  if (e.ref === 'EntitySpec.table') return [1.6, 0.79, 0.9];
  if (e.ref === 'EntitySpec.chair') return [0.5, 1, 0.5];
  if (e.ref !== 'EntitySpec.bench') return null;
  const seats = Number(e.state?.seats ?? 3);
  return [Math.max(1, Math.round(Number.isFinite(seats) ? seats : 3)) * 0.62 + 0.3, 1, 0.53];
}

export interface Shape {
  e: EntitySpec;
  obb: Obb;
  mesh: WorldMesh | null;
  minY: number;
  maxY: number;
  /** Umriss von oben (konvex). */
  hull: Vec2[];
  /** Maße nur geschätzt (Baustein ohne feste Maße). */
  approx: boolean;
  /** true = findOverlaps kann das Teil messen. */
  measured: boolean;
}

function convexHull(points: Vec2[]): Vec2[] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: Vec2[]) => {
    const out: Vec2[] = [];
    for (const q of list) {
      while (out.length > 1 && cross(out[out.length - 2], out[out.length - 1], q) <= 1e-12) out.pop();
      out.push(q);
    }
    out.pop();
    return out;
  };
  if (p.length < 3) return p;
  const h = [...half(p), ...half([...p].reverse())];
  return h.length > 0 ? h : [p[0]];
}
const cross = (o: Vec2, a: Vec2, b: Vec2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);

/** Quader des Objekts; Bausteine ohne feste Maße über entityBox (obbOf überspringt sie), damit auch Möbel zählen. */
function obbFor(e: EntitySpec): { obb: Obb; approx: boolean; measured: boolean } {
  const own = obbOf(e);
  if (own) return { obb: own, approx: false, measured: true };
  const rot = e.transform.rot as Quat;
  const known = prefabSize(e);
  const { box, approx } = entityBox({ ...e, transform: { ...e.transform, rot: [0, 0, 0, 1] } });
  const size = [0, 1, 2].map((i) => (known ? known[i] * Math.abs(e.transform.scale[i]) : box.max[i] - box.min[i])) as Vec3;
  const p = e.transform.pos;
  const local: Vec3 = known ? [0, size[1] / 2, 0] : ([0, 1, 2].map((i) => (box.min[i] + box.max[i]) / 2 - p[i]) as Vec3);
  const off = rotateVec(rot, local);
  return {
    obb: { id: e.id, center: [p[0] + off[0], p[1] + off[1], p[2] + off[2]], half: [size[0] / 2, size[1] / 2, size[2] / 2], axes: [rotateVec(rot, [1, 0, 0]), rotateVec(rot, [0, 1, 0]), rotateVec(rot, [0, 0, 1])] },
    approx: approx && !known,
    measured: false,
  };
}

const ROUND_REFS = new Set(['EntitySpec.cylinder', 'EntitySpec.cone', 'EntitySpec.sphere']);

/** Umriss und Höhenlage eines Objekts, null bei Dingen ohne festen Körper (Licht, Wasser, Auslöser). */
export function makeShape(e: EntitySpec): Shape | null {
  if (IGNORED_REFS.has(e.ref) || e.physics?.mode === 'trigger') return null;
  const { obb, approx, measured } = obbFor(e);
  const { center: c, half: h, axes: a } = obb;
  const mesh = e.ref === FREEFORM_REF ? freeformWorldMesh(e) : null;
  if (mesh) {
    const pts: Vec2[] = [];
    for (let i = 0; i < mesh.pos.length; i += 3) pts.push([mesh.pos[i], mesh.pos[i + 2]]);
    return { e, obb, mesh, minY: mesh.min[1], maxY: mesh.max[1], hull: convexHull(pts), approx, measured };
  }
  const ey = Math.abs(a[0][1]) * h[0] + Math.abs(a[1][1]) * h[1] + Math.abs(a[2][1]) * h[2];
  const pts: Vec2[] = [];
  if (ROUND_REFS.has(e.ref) && Math.abs(a[1][1]) > 0.999) {
    for (let i = 0; i < 24; i++) {
      const u = Math.cos((i * Math.PI) / 12) * h[0];
      const w = Math.sin((i * Math.PI) / 12) * h[2];
      pts.push([c[0] + a[0][0] * u + a[2][0] * w, c[2] + a[0][2] * u + a[2][2] * w]);
    }
  } else {
    for (const i of [-1, 1]) for (const j of [-1, 1]) for (const k of [-1, 1]) pts.push([c[0] + a[0][0] * h[0] * i + a[1][0] * h[1] * j + a[2][0] * h[2] * k, c[2] + a[0][2] * h[0] * i + a[1][2] * h[1] * j + a[2][2] * h[2] * k]);
  }
  return { e, obb, mesh: null, minY: c[1] - ey, maxY: c[1] + ey, hull: convexHull(pts), approx, measured };
}

// ---------------------------------------------------------------- Ebene Geometrie

function closestOnSegment(p: Vec2, a: Vec2, b: Vec2): { q: Vec2; t: number; d: number } {
  const len2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / len2)) : 0;
  const q: Vec2 = [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])];
  return { q, t, d: Math.hypot(p[0] - q[0], p[1] - q[1]) };
}
/** Nächster Punkt auf dem Rand eines Polygons. */
export function nearestEdge(p: Vec2, poly: readonly Vec2[]): { edge: number; q: Vec2; d: number } {
  let best = { edge: 0, q: poly[0], d: Infinity };
  poly.forEach((a, i) => {
    const c = closestOnSegment(p, a, poly[(i + 1) % poly.length]);
    if (c.d < best.d) best = { edge: i, q: c.q, d: c.d };
  });
  return best;
}

interface Piece {
  shape: Shape | null;
  poly: Vec2[];
  solid: boolean;
  min: Vec2;
  max: Vec2;
}
function piece(shape: Shape | null, poly: Vec2[]): Piece {
  const b = polygonBounds(poly);
  return { shape, poly, solid: poly.length > 2 && Math.abs(polygonArea(poly)) > 1e-6, min: b.min, max: b.max };
}
/** Konvex, gegen den Uhrzeigersinn (convexHull). */
const inPiece = (p: Vec2, q: Piece) => q.solid && q.poly.every((a, i) => cross(a, q.poly[(i + 1) % q.poly.length], p) >= -1e-9);
function distPiece(p: Vec2, q: Piece): { d: number; q: Vec2 } {
  if (inPiece(p, q)) return { d: 0, q: p };
  let best = { d: Infinity, q: p };
  const n = q.poly.length;
  for (let i = 0; i < Math.max(1, n > 2 ? n : n - 1); i++) {
    const c = closestOnSegment(p, q.poly[i], q.poly[(i + 1) % n]);
    if (c.d < best.d) best = c;
  }
  return best;
}

/** Flächenstücke eines Objekts innerhalb des Höhenbands. */
function piecesInBand(s: Shape, y0: number, y1: number): Piece[] {
  if (s.maxY <= y0 || s.minY >= y1) return [];
  if (!s.mesh) return [piece(s, s.hull)];
  const { pos, tris } = s.mesh;
  const out = new Map<string, Piece>();
  for (let t = 0; t < tris.length; t += 3) {
    let poly: Vec3[] = [0, 1, 2].map((k) => [pos[tris[t + k] * 3], pos[tris[t + k] * 3 + 1], pos[tris[t + k] * 3 + 2]] as Vec3);
    poly = clipY(clipY(poly, y0, 1), y1, -1);
    if (poly.length < 2) continue;
    const flat = convexHull(poly.map((p): Vec2 => [p[0], p[2]]));
    // Übereinander liegende Dreiecke (Wandflächen, Ober- und Unterseite) ergeben denselben Umriss.
    const key = [...new Set(flat.map((p) => `${Math.round(p[0] * 100)},${Math.round(p[1] * 100)}`))].sort().join(' ');
    if (!out.has(key)) out.set(key, piece(s, flat));
  }
  return [...out.values()];
}
function clipY(poly: Vec3[], y: number, sign: 1 | -1): Vec3[] {
  const out: Vec3[] = [];
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length];
    const da = (a[1] - y) * sign;
    const db = (b[1] - y) * sign;
    if (da >= 0) out.push(a);
    if (da >= 0 !== db >= 0) {
      const t = da / (da - db);
      out.push([a[0] + t * (b[0] - a[0]), y, a[2] + t * (b[2] - a[2])]);
    }
  });
  return out;
}

// ---------------------------------------------------------------- Zone

export interface DoorPassage {
  at: Vec2;
  doorWidth: number;
  /** frei = breit genug, eng = schmaler als verlangt, blockiert = kein Durchkommen, abseits = Tür liegt nicht am Rand der Zone. */
  status: 'frei' | 'eng' | 'blockiert' | 'abseits';
  /** Schmalste Stelle auf dem breitesten Weg von der Tür in die Raummitte (m). */
  width: number;
  /** Ort der schmalsten Stelle. */
  where: Vec2;
  /** Objekte an der schmalsten Stelle. */
  by: string[];
}
export interface ZoneReport {
  zone: SiteZone;
  /** Objekte im Raum (ohne Boden, Decke und Raumhülle). */
  contents: Shape[];
  area: number;
  occupied: number;
  cell: number;
  /** Teile im Raum, die über den Rand reichen. */
  protruding: { id: string; by: number }[];
  /** Teile von außen (z. B. Wände), die in die Zone reichen. */
  intruding: { id: string; area: number }[];
  overlaps: { a: string; b: string; depth: number }[];
  doors: DoorPassage[];
}

/** Lage im Raum: Boden/Decke scheiden aus, sonst zählt die Mitte (zoneAt). */
function isInside(site: SiteSpec, zone: SiteZone, level: SiteLevel, s: Shape): boolean {
  const top = level.floorY + level.height;
  if (s.maxY <= level.floorY + STEP_HEIGHT || s.minY >= top - STEP_HEIGHT) return false;
  const y = Math.min(Math.max((s.minY + s.maxY) / 2, level.floorY), top - 0.01);
  const x = (Math.min(...s.hull.map((p) => p[0])) + Math.max(...s.hull.map((p) => p[0]))) / 2;
  const z = (Math.min(...s.hull.map((p) => p[1])) + Math.max(...s.hull.map((p) => p[1]))) / 2;
  return !!zoneAt({ ...site, zones: [zone] }, [x, y, z]);
}

/** Punkte des Grundrisses in der Raumhöhe (für „ragt hinaus“). */
function footprintSamples(s: Shape): Vec2[] {
  if (s.mesh) {
    const out: Vec2[] = [];
    for (let i = 0; i < s.mesh.pos.length; i += 3) out.push([s.mesh.pos[i], s.mesh.pos[i + 2]]);
    return out;
  }
  const out: Vec2[] = [];
  const { min, max } = polygonBounds(s.hull);
  const p = piece(null, s.hull);
  for (let i = 0; i <= 10; i++) for (let j = 0; j <= 10; j++) {
    const q: Vec2 = [min[0] + ((max[0] - min[0]) * i) / 10, min[1] + ((max[1] - min[1]) * j) / 10];
    if (inPiece(q, p)) out.push(q);
  }
  return [...out, ...s.hull];
}

/** Lage der Zählpunkte im Feld (gedrehtes Raster, damit weder gerade noch schräge Kanten auf einer Punktreihe liegen). */
const SAMPLES: readonly Vec2[] = [[0.125, 0.375], [0.375, -0.125], [-0.125, -0.375], [-0.375, 0.125]];
const bitCount = (m: number) => (m & 1) + ((m >> 1) & 1) + ((m >> 2) & 1) + ((m >> 3) & 1);

/**
 * Türöffnung als Abschnitte des Rands: halbe Breite nach beiden Seiten entlang des Umrisses. Über einen Eckpunkt geht es nur
 * bei flachem Knick weiter (runde Räume), nicht um eine Zimmerecke.
 */
function doorCuts(poly: readonly Vec2[], edge: number, q: Vec2, width: number): { edge: number; lo: number; hi: number }[] {
  const n = poly.length;
  const vecOf = (i: number): Vec2 => [poly[(i + 1) % n][0] - poly[i][0], poly[(i + 1) % n][1] - poly[i][1]];
  const base = vecOf(edge);
  const baseLen = Math.hypot(base[0], base[1]);
  const flat = (i: number) => {
    const v = vecOf(i);
    return (v[0] * base[0] + v[1] * base[1]) / ((Math.hypot(v[0], v[1]) || 1) * baseLen) > 0.7;
  };
  const t = Math.hypot(q[0] - poly[edge][0], q[1] - poly[edge][1]);
  const out = [{ edge, lo: Math.max(0, t - width / 2), hi: Math.min(baseLen, t + width / 2) }];
  let rest = width / 2 - (baseLen - t);
  for (let k = 1; k < n && rest > 1e-6 && flat((edge + k) % n); k++) {
    const i = (edge + k) % n;
    const len = Math.hypot(...vecOf(i));
    out.push({ edge: i, lo: 0, hi: Math.min(len, rest) });
    rest -= len;
  }
  rest = width / 2 - t;
  for (let k = 1; k < n && rest > 1e-6 && flat((edge - k + n) % n); k++) {
    const i = (edge - k + n) % n;
    const len = Math.hypot(...vecOf(i));
    out.push({ edge: i, lo: Math.max(0, len - rest), hi: len });
    rest -= len;
  }
  return out;
}

export function analyzeZone(site: SiteSpec, zone: SiteZone, level: SiteLevel, shapes: readonly Shape[], options: { minPassage: number; entities: Record<string, EntitySpec> }): ZoneReport {
  const poly = zone.polygon;
  const bounds = polygonBounds(poly);
  const near = shapes.filter((s) => {
    const b = polygonBounds(s.hull);
    return b.min[0] < bounds.max[0] + 0.1 && b.max[0] > bounds.min[0] - 0.1 && b.min[1] < bounds.max[1] + 0.1 && b.max[1] > bounds.min[1] - 0.1 && s.maxY > level.floorY - 0.3 && s.minY < level.floorY + level.height;
  });

  const contents: Shape[] = [];
  const protruding: ZoneReport['protruding'] = [];
  for (const s of near) {
    if (!isInside(site, zone, level, s)) continue;
    const samples = footprintSamples(s);
    const outside = samples.filter((p) => !pointInPolygon(p, poly));
    if (outside.length > samples.length * MAX_OUTSIDE_SHARE) continue;
    contents.push(s);
    const by = outside.reduce((m, p) => Math.max(m, nearestEdge(p, poly).d), 0);
    if (by > EDGE_TOLERANCE) protruding.push({ id: s.e.id, by });
  }
  protruding.sort((a, b) => b.by - a.by);

  // Raster: 0,1 m, bei großen Zonen 0,2 m, danach gröber (höchstens etwa 60 000 Felder).
  const w = bounds.max[0] - bounds.min[0];
  const d = bounds.max[1] - bounds.min[1];
  const cell = w * d <= 400 ? 0.1 : Math.max(0.2, Math.sqrt((w * d) / 60_000));
  const nx = Math.max(1, Math.ceil(w / cell - 1e-6));
  const nz = Math.max(1, Math.ceil(d / cell - 1e-6));
  const mid = (i: number): Vec2 => [bounds.min[0] + ((i % nx) + 0.5) * cell, bounds.min[1] + (Math.floor(i / nx) + 0.5) * cell];
  const cells = nx * nz;
  /** 0 = außerhalb, 1 = frei, 2 = belegt */
  const state = new Uint8Array(cells);
  // Flächen zählen über vier versetzte Punkte je Feld (schräge Kanten), Wege nur über die Feldmitte.
  const inZone = new Uint8Array(cells);
  const taken = new Uint8Array(cells);
  let total = 0;
  for (let i = 0; i < cells; i++) {
    const c = mid(i);
    if (pointInPolygon(c, poly)) state[i] = 1;
    SAMPLES.forEach(([u, v], bit) => {
      if (pointInPolygon([c[0] + u * cell, c[1] + v * cell], poly)) inZone[i] |= 1 << bit;
    });
    total += bitCount(inZone[i]);
  }

  const y0 = level.floorY + STEP_HEIGHT;
  const y1 = level.floorY + Math.min(WALK_HEIGHT, level.height - STEP_HEIGHT);
  const inside = new Set(contents);
  const pieces: Piece[] = [];
  const intruding: ZoneReport['intruding'] = [];
  const range = (min: Vec2, max: Vec2, fn: (i: number) => void) => {
    const x0 = Math.max(0, Math.floor((min[0] - bounds.min[0]) / cell));
    const x1 = Math.min(nx - 1, Math.floor((max[0] - bounds.min[0]) / cell));
    const z0 = Math.max(0, Math.floor((min[1] - bounds.min[1]) / cell));
    const z1 = Math.min(nz - 1, Math.floor((max[1] - bounds.min[1]) / cell));
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) fn(z * nx + x);
  };
  let occupiedSamples = 0;
  for (const s of near) {
    const own = piecesInBand(s, y0, y1);
    if (own.length === 0) continue;
    /** Getroffene Punkte je Feld */
    const hit = new Map<number, number>();
    for (const p of own) {
      if (p.max[0] < bounds.min[0] - 0.1 || p.min[0] > bounds.max[0] + 0.1 || p.max[1] < bounds.min[1] - 0.1 || p.min[1] > bounds.max[1] + 0.1) continue;
      pieces.push(p);
      range(p.min, p.max, (i) => {
        const c = mid(i);
        if (state[i] === 1 && inPiece(c, p)) state[i] = 2;
        let mask = hit.get(i) ?? 0;
        if (mask === inZone[i]) return;
        SAMPLES.forEach(([u, v], bit) => {
          if (inZone[i] & (1 << bit) && !(mask & (1 << bit)) && inPiece([c[0] + u * cell, c[1] + v * cell], p)) mask |= 1 << bit;
        });
        if (mask !== 0) hit.set(i, mask);
      });
    }
    if (s.mesh && s.mesh.boundary.length === 0 && inside.has(s)) {
      // Inneres hoher Körper (Säule): Deck- und Bodenfläche liegen außerhalb des Bands.
      const y = (Math.max(y0, s.minY) + Math.min(y1, s.maxY)) / 2;
      const m = s.mesh;
      range([m.min[0], m.min[2]], [m.max[0], m.max[2]], (i) => {
        if (inZone[i] === 0 || hit.get(i) === inZone[i] || !pointInMesh([mid(i)[0], y, mid(i)[1]], m)) return;
        if (state[i] === 1) state[i] = 2;
        hit.set(i, inZone[i]);
      });
    }
    let samples = 0;
    for (const [i, mask] of hit) {
      samples += bitCount(mask);
      occupiedSamples += bitCount(mask & ~taken[i]);
      taken[i] |= mask;
    }
    if (!inside.has(s) && total > 0) {
      const a = (samples / total) * Math.abs(polygonArea(poly));
      if (a >= 0.1) intruding.push({ id: s.e.id, area: a });
    }
  }
  intruding.sort((a, b) => b.area - a.area);
  const area = Math.abs(polygonArea(poly));
  return {
    zone,
    contents,
    area,
    occupied: total > 0 ? (area * occupiedSamples) / total : 0,
    cell,
    protruding,
    intruding,
    overlaps: zoneOverlaps(contents, near, options.entities),
    doors: passages(zone, pieces, { state, nx, nz, cell, mid }, options.minPassage),
  };
}

/** Überschneidungen des Inhalts untereinander und mit der Umgebung; Möbel-Bausteine über ihren Quader (findOverlaps kennt sie nicht). */
function zoneOverlaps(contents: Shape[], near: Shape[], entities: Record<string, EntitySpec>): ZoneReport['overlaps'] {
  const found = findOverlaps(entities, near.map((s) => s.e.id), contents.filter((s) => s.measured).map((s) => s.e.id));
  const out = (found.all ?? found.overlaps).map((o) => ({ a: o.a, b: o.b, depth: o.depth }));
  const seen = new Set<string>();
  for (const a of contents) for (const b of near) {
    if (a === b || (a.measured && b.measured) || (a.e.group && a.e.group === b.e.group)) continue;
    const key = a.e.id < b.e.id ? `${a.e.id}|${b.e.id}` : `${b.e.id}|${a.e.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (a.maxY <= b.minY || b.maxY <= a.minY) continue;
    const p = penetration(a.obb, b.obb);
    if (!p) continue;
    const mesh = a.mesh ?? b.mesh;
    const depth = mesh ? (meshVsObb(mesh, a.mesh ? b.obb : a.obb)?.depth ?? 0) : p.depth;
    const joint = Math.min(0.5 * Math.min(...a.obb.half, ...b.obb.half) * 2, 0.2);
    const freeformHullOnly = !mesh && (a.e.ref === FREEFORM_REF || b.e.ref === FREEFORM_REF);
    if (depth >= OVERLAP_MIN_DEPTH && depth > joint + 1e-6 && (!freeformHullOnly || depth > FREEFORM_MIN_DEPTH)) out.push({ a: a.e.id, b: b.e.id, depth });
  }
  return out.sort((x, y) => y.depth - x.depth);
}

/** Heißt das Teil (oder seine Gruppe) Tür? Nur dann gilt es in der Öffnung als Türblatt. */
const isDoor = (e: EntitySpec) => /tür|tuer|door/i.test(`${e.name ?? ''} ${e.groupName ?? ''}`) && !/wand|mauer|wall/i.test(e.name ?? '');

interface Raster {
  state: Uint8Array;
  nx: number;
  nz: number;
  cell: number;
  mid(i: number): Vec2;
}

/**
 * Breitester Weg von jeder Tür zur größten freien Stelle des Raums. Jedes freie Feld kennt seinen genauen Abstand zum nächsten Hindernis
 * (Objekt oder Wand; die Türöffnungen sind aus dem Rand ausgeschnitten); Felder werden nach fallendem Abstand verbunden, bis Tür und Ziel zusammenhängen.
 */
function passages(zone: SiteZone, obstacles: Piece[], g: Raster, minPassage: number): DoorPassage[] {
  const doors = zone.doors ?? [];
  if (doors.length === 0) return [];
  const poly = zone.polygon;
  const spots = doors.map((door) => ({ door, ...nearestEdge(door.at, poly) }));

  // Rand ohne Türöffnungen
  const walls: Piece[] = [];
  const cuts = spots.map((s) => (s.d > DOOR_EDGE_DISTANCE ? [] : doorCuts(poly, s.edge, s.q, s.door.width)));
  const openings = spots.map((): [Vec2, Vec2][] => []);
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-6) return;
    const at = (t: number): Vec2 => [a[0] + ((b[0] - a[0]) * t) / len, a[1] + ((b[1] - a[1]) * t) / len];
    const gaps: [number, number][] = [];
    cuts.forEach((list, k) => list.forEach((c) => {
      if (c.edge !== i) return;
      gaps.push([c.lo, c.hi]);
      openings[k].push([at(c.lo), at(c.hi)]);
    }));
    let from = 0;
    for (const [lo, hi] of gaps.sort((x, y) => x[0] - y[0])) {
      if (lo > from) walls.push(piece(null, [at(from), at(lo)]));
      from = Math.max(from, hi);
    }
    if (from < len) walls.push(piece(null, [at(from), b]));
  });

  const toOpening = (p: Vec2, k: number) => openings[k].reduce((m, [u, v]) => Math.min(m, closestOnSegment(p, u, v).d), Infinity);

  // Türblätter in der Öffnung (flach in der Wand, höchstens 25 cm vor oder hinter dem Rand) versperren nichts.
  const isLeaf = (s: Shape) => openings.some((_, k) => s.hull.every((p) => toOpening(p, k) <= 0.25));
  const leafs = new Map<Shape, boolean>();
  const blocking = obstacles.filter((p) => {
    const s = p.shape as Shape;
    if (!leafs.has(s)) leafs.set(s, isDoor(s.e) && isLeaf(s));
    return !leafs.get(s) && touchesZone(p, poly);
  });

  // Hindernisse je 1-m-Feld (um den größten wichtigen Abstand erweitert)
  const reach = Math.max(1.5, minPassage / 2 + 0.25);
  const buckets = new Map<string, Piece[]>();
  for (const p of [...walls, ...blocking]) {
    for (let x = Math.floor(p.min[0] - reach); x <= Math.floor(p.max[0] + reach); x++) for (let z = Math.floor(p.min[1] - reach); z <= Math.floor(p.max[1] + reach); z++) {
      const key = `${x},${z}`;
      const list = buckets.get(key);
      if (list) list.push(p);
      else buckets.set(key, [p]);
    }
  }
  const clearance = (p: Vec2): { d: number; q: Vec2 } => {
    let best = { d: reach, q: p };
    for (const o of buckets.get(`${Math.floor(p[0])},${Math.floor(p[1])}`) ?? []) {
      // Vorprüfung am Rahmen
      if (Math.max(o.min[0] - p[0], p[0] - o.max[0], o.min[1] - p[1], p[1] - o.max[1]) >= best.d) continue;
      const c = distPiece(p, o);
      if (c.d < best.d) best = c;
    }
    return best;
  };

  const count = g.nx * g.nz;
  const raw = new Float64Array(count);
  const wide = new Float64Array(count);
  const where = new Map<number, Vec2>();
  let sx = 0;
  let sz = 0;
  const free: number[] = [];
  for (let i = 0; i < count; i++) {
    if (g.state[i] !== 1) continue;
    const p = g.mid(i);
    const c = clearance(p);
    if (c.d <= 1e-6) continue;
    raw[i] = c.d;
    wide[i] = c.d;
    // Feldmitten liegen selten genau in der Mitte einer Lücke: vom Hindernis weg nachmessen.
    if (c.d < reach) for (const f of [0.25, 0.5]) {
      const t = Math.min(f * g.cell, c.d);
      const q: Vec2 = [p[0] + ((p[0] - c.q[0]) / c.d) * t, p[1] + ((p[1] - c.q[1]) / c.d) * t];
      const e = clearance(q).d;
      if (e > wide[i]) {
        wide[i] = e;
        where.set(i, q);
      }
    }
    free.push(i);
    sx += p[0];
    sz += p[1];
  }
  const centre: Vec2 = [sx / Math.max(1, free.length), sz / Math.max(1, free.length)];
  const off = (i: number) => Math.hypot(g.mid(i)[0] - centre[0], g.mid(i)[1] - centre[1]);
  let target = -1;
  for (const i of free) if (target < 0 || raw[i] > raw[target] + 1e-6 || (Math.abs(raw[i] - raw[target]) <= 1e-6 && off(i) < off(target))) target = i;

  // Verbinden (Union-Find); die Türen sind eigene Knoten hinter den Rasterfeldern.
  const parent = Int32Array.from({ length: count + spots.length }, (_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  const starts = new Map<number, number[]>();
  const reachDoor = g.cell * 1.2;
  for (const i of free) openings.forEach((_, k) => {
    if (toOpening(g.mid(i), k) <= reachDoor) starts.set(i, [...(starts.get(i) ?? []), k]);
  });
  const active = new Uint8Array(count);
  const result = new Map<number, number>();
  for (const i of [...free].sort((a, b) => wide[b] - wide[a])) {
    active[i] = 1;
    const x = i % g.nx;
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      const j = i + dz * g.nx + dx;
      if ((dx === 0 && dz === 0) || x + dx < 0 || x + dx >= g.nx || j < 0 || j >= count || !active[j]) continue;
      // Nur verbinden, wenn die Strecke zwischen beiden Feldern sicher frei ist (keine dünne Wand dazwischen).
      if (raw[i] + raw[j] >= Math.hypot(dx, dz) * g.cell - 1e-6) parent[find(i)] = find(j);
    }
    for (const k of starts.get(i) ?? []) parent[find(i)] = find(count + k);
    if (!active[target]) continue;
    const goal = find(target);
    spots.forEach((_, k) => {
      if (!result.has(k) && find(count + k) === goal) result.set(k, i);
    });
    if (result.size === spots.length) break;
  }

  const impassable = Math.max(IMPASSABLE, 2 * g.cell);
  return spots.map((s, k): DoorPassage => {
    const doorWidth = s.door.width;
    if (s.d > DOOR_EDGE_DISTANCE) return { at: s.door.at, doorWidth, status: 'abseits', width: 0, where: s.door.at, by: [] };
    const i = result.get(k);
    const spot = i === undefined ? s.q : (where.get(i) ?? g.mid(i));
    const width = i === undefined ? 0 : Math.min(doorWidth, 2 * wide[i]);
    const status = width < impassable && width < doorWidth - 0.03 ? 'blockiert' : width < Math.min(minPassage, doorWidth) - 0.03 ? 'eng' : 'frei';
    const radius = Math.max(width / 2, i === undefined ? doorWidth / 2 : 0) + 0.1;
    const by = status === 'frei' ? [] : [...new Set(blocking.filter((p) => distPiece(spot, p).d <= radius).map((p) => (p.shape as Shape).e.id))];
    return { at: s.door.at, doorWidth, status, width: status === 'blockiert' && i === undefined ? 0 : width, where: spot, by };
  });
}

/** Berührt das Stück die Zone (bis 2 cm Abstand)? Was weiter draußen steht, stört auch in der Türöffnung nicht. */
function touchesZone(p: Piece, poly: readonly Vec2[]): boolean {
  const close = (q: Vec2) => pointInPolygon(q, poly) || nearestEdge(q, poly).d <= 0.02;
  if (p.poly.some(close) || poly.some((q) => distPiece(q, p).d <= 0.02)) return true;
  return p.poly.some((a, i) => {
    const b = p.poly[(i + 1) % p.poly.length];
    return poly.some((c, j) => {
      const e = poly[(j + 1) % poly.length];
      return cross(a, b, c) * cross(a, b, e) < 0 && cross(c, e, a) * cross(c, e, b) < 0;
    });
  });
}
