/**
 * Reine Rechnung der Generator-Werkzeuge (add_stair, add_railing, add_colonnade): Stufen, Podeste, Handläufe,
 * Treppen-Öffnungen und Punkte entlang eines Pfades. Ohne Szene und Store, gut testbar.
 * Winkel wie in buildGeometry: Drehung ψ um Y bildet +Z auf (sin ψ, cos ψ) und +X auf (cos ψ, −sin ψ) ab (Grundriss [x, z]).
 */
import { buildPolyline, type PathPolyline } from '../../../shared/freeform/path';
import type { PathPoint, Vec2 } from '../../../shared/freeform';
import type { Vec3 } from '../../../shared/types';

const DEG = Math.PI / 180;

/** Ziel-Stufenhöhe (m), Ziel-Auftritt (m) und Kopffreiheit über Stufen (m). */
export const STAIR_RISE_TARGET = 0.17;
export const STAIR_TREAD_TARGET = 0.28;
export const STAIR_HEADROOM = 2.1;
/** Höhe des Handlaufs über der Stufenvorderkante. */
export const STAIR_RAIL_HEIGHT = 0.9;

export type StairType = 'straight' | 'l' | 'spiral';

/** Ein Quader- oder Zylinder-Bauteil: Mitte, Größe [x, y, z] (lokal), Drehung um Y in Grad. */
export interface Piece {
  center: Vec3;
  size: Vec3;
  yaw: number;
  shape: 'box' | 'cylinder';
  role: 'stufe' | 'podest' | 'spindel';
}

/** Ein gerader Lauf (für Öffnungen): Startkante (Mitte), Richtung, Breite und die Stufen entlang des Laufs. */
export interface Flight {
  start: Vec2;
  yaw: number;
  width: number;
  /** Abschnitte entlang des Laufs [von, bis] (m) mit der Oberkante der Stufe. */
  steps: Array<{ s0: number; s1: number; top: number }>;
}

export interface StairInput {
  type: StairType;
  /** Fußpunkt: bei straight/l Mitte der Vorderkante der ersten Stufe, bei spiral die Achse. */
  position: Vec2;
  fromY: number;
  toY: number;
  width: number;
  directionDeg: number;
  /** Nur spiral: Außenradius. */
  radius: number;
  /** spiral: Drehwinkel insgesamt; l: Vorzeichen = Drehrichtung des zweiten Laufs. */
  turnDeg: number;
  /** Optional: gewünschte Stufenhöhe und Auftritt. */
  riseTarget?: number;
  tread?: number;
}

export interface StairPlan {
  pieces: Piece[];
  count: number;
  rise: number;
  tread: number;
  flights: Flight[];
  /** spiral: Achse und Radius (Öffnung = Zylinder). */
  spiral?: { center: Vec2; radius: number };
  /** Handläufe als Strecken (je Seite), Pfosten als Fußpunkte mit Höhe. */
  rails: Array<[Vec3, Vec3]>;
  posts: Array<{ base: Vec3; height: number }>;
  /** Grundriss-Rahmen der Treppe (Welt). */
  min: Vec2;
  max: Vec2;
}

export function stairStepCount(height: number, riseTarget = STAIR_RISE_TARGET): number {
  return Math.max(1, Math.round(height / riseTarget));
}

const fwdOf = (yaw: number): Vec2 => [Math.sin(yaw * DEG), Math.cos(yaw * DEG)];
const rightOf = (yaw: number): Vec2 => [Math.cos(yaw * DEG), -Math.sin(yaw * DEG)];
const add = (a: Vec2, b: Vec2, k = 1): Vec2 => [a[0] + b[0] * k, a[1] + b[1] * k];

/** Stufen eines geraden Laufs als massive Blöcke vom Boden (fromY) bis zur jeweiligen Oberkante. */
function flightPieces(f: Flight, fromY: number): Piece[] {
  const fwd = fwdOf(f.yaw);
  return f.steps.map((s) => {
    const c = add(f.start, fwd, (s.s0 + s.s1) / 2);
    return { center: [c[0], (fromY + s.top) / 2, c[1]], size: [f.width, s.top - fromY, s.s1 - s.s0], yaw: f.yaw, shape: 'box', role: 'stufe' };
  });
}

/** Handläufe und Pfosten eines Laufs auf beiden Seiten (Pfosten an Anfang und Ende). */
function flightRails(f: Flight, rise: number, plan: StairPlan): void {
  if (f.steps.length === 0) return;
  const fwd = fwdOf(f.yaw);
  const right = rightOf(f.yaw);
  const first = f.steps[0];
  const last = f.steps[f.steps.length - 1];
  for (const side of [-1, 1]) {
    const off = side * (f.width / 2 - 0.05);
    const a = add(add(f.start, fwd, first.s0 + 0.1), right, off);
    const b = add(add(f.start, fwd, last.s1 - 0.1), right, off);
    const ya = first.top + STAIR_RAIL_HEIGHT;
    const yb = last.top + STAIR_RAIL_HEIGHT;
    plan.rails.push([[a[0], ya, a[1]], [b[0], yb, b[1]]]);
    plan.posts.push({ base: [a[0], first.top, a[1]], height: STAIR_RAIL_HEIGHT });
    if (f.steps.length > 1 || rise > 0) plan.posts.push({ base: [b[0], last.top, b[1]], height: STAIR_RAIL_HEIGHT });
  }
}

function frame(plan: StairPlan): void {
  const xs: number[] = [];
  const zs: number[] = [];
  for (const p of plan.pieces) {
    const r = Math.hypot(p.size[0], p.size[2]) / 2;
    xs.push(p.center[0] - r, p.center[0] + r);
    zs.push(p.center[2] - r, p.center[2] + r);
  }
  plan.min = [Math.min(...xs), Math.min(...zs)];
  plan.max = [Math.max(...xs), Math.max(...zs)];
}

/** Plant eine Treppe: Stufenzahl aus der Höhe (Ziel ≈ 0,17 m), die oberste Stufe endet genau auf toY. */
export function planStair(input: StairInput): StairPlan {
  const height = input.toY - input.fromY;
  const count = stairStepCount(height, input.riseTarget);
  const rise = height / count;
  const tread = input.tread ?? STAIR_TREAD_TARGET;
  const plan: StairPlan = { pieces: [], count, rise, tread, flights: [], rails: [], posts: [], min: [0, 0], max: [0, 0] };
  const topOf = (i: number) => input.fromY + (i + 1) * rise;

  if (input.type === 'straight') {
    const f: Flight = { start: input.position, yaw: input.directionDeg, width: input.width, steps: [] };
    for (let i = 0; i < count; i++) f.steps.push({ s0: i * tread, s1: (i + 1) * tread, top: topOf(i) });
    plan.flights.push(f);
    plan.pieces.push(...flightPieces(f, input.fromY));
    flightRails(f, rise, plan);
  } else if (input.type === 'l') {
    // Lauf 1, Podest (zählt als eine Stufe), Lauf 2 um ±90° gedreht.
    const k1 = Math.max(0, Math.floor((count - 1) / 2));
    const yaw1 = input.directionDeg;
    const yaw2 = input.directionDeg + (input.turnDeg < 0 ? -90 : 90);
    const f1: Flight = { start: input.position, yaw: yaw1, width: input.width, steps: [] };
    for (let i = 0; i < k1; i++) f1.steps.push({ s0: i * tread, s1: (i + 1) * tread, top: topOf(i) });
    const landingCenter = add(input.position, fwdOf(yaw1), k1 * tread + input.width / 2);
    const landingTop = topOf(k1);
    const f2: Flight = { start: add(landingCenter, fwdOf(yaw2), input.width / 2), yaw: yaw2, width: input.width, steps: [] };
    for (let i = k1 + 1; i < count; i++) {
      const j = i - k1 - 1;
      f2.steps.push({ s0: j * tread, s1: (j + 1) * tread, top: topOf(i) });
    }
    // Das Podest als eigener „Lauf“ der Breite × Breite (für Öffnungen).
    const fl: Flight = { start: add(input.position, fwdOf(yaw1), k1 * tread), yaw: yaw1, width: input.width, steps: [{ s0: 0, s1: input.width, top: landingTop }] };
    plan.flights.push(f1, fl, f2);
    plan.pieces.push(...flightPieces(f1, input.fromY));
    plan.pieces.push({ center: [landingCenter[0], (input.fromY + landingTop) / 2, landingCenter[1]], size: [input.width, landingTop - input.fromY, input.width], yaw: yaw1, shape: 'box', role: 'podest' });
    plan.pieces.push(...flightPieces(f2, input.fromY));
    flightRails(f1, rise, plan);
    flightRails(f2, rise, plan);
  } else {
    // Wendeltreppe: keilförmige Stufen (als Quader angenähert) um eine Spindel, jede Stufe so hoch wie die Steigung.
    const R = input.radius;
    const step = input.turnDeg / count;
    const c = input.position;
    const inner = 0.12;
    const walk = (2 / 3) * R;
    plan.tread = Math.abs(step * DEG) * walk;
    for (let i = 0; i < count; i++) {
      const a = input.directionDeg + (i + 0.5) * step;
      const mid = add(c, fwdOf(a), (R + inner) / 2);
      const tangential = Math.max(0.15, Math.abs(step * DEG) * R * 1.05);
      plan.pieces.push({ center: [mid[0], input.fromY + i * rise + rise / 2, mid[1]], size: [tangential, rise, R - inner], yaw: a, shape: 'box', role: 'stufe' });
    }
    plan.pieces.push({ center: [c[0], (input.fromY + input.toY + STAIR_RAIL_HEIGHT) / 2, c[1]], size: [inner * 2, height + STAIR_RAIL_HEIGHT, inner * 2], yaw: 0, shape: 'cylinder', role: 'spindel' });
    plan.spiral = { center: c, radius: R };
    // Handlauf außen: Pfosten etwa alle zwei Stufen, dazwischen gerade Stücke.
    const every = Math.max(1, Math.round(0.6 / Math.max(0.05, Math.abs(step * DEG) * R)));
    const idx: number[] = [];
    for (let i = 0; i < count; i += every) idx.push(i);
    if (idx[idx.length - 1] !== count - 1) idx.push(count - 1);
    const railR = R - 0.05;
    const pts = idx.map((i) => {
      const a = input.directionDeg + (i + 0.5) * step;
      const p = add(c, fwdOf(a), railR);
      return { base: [p[0], topOf(i), p[1]] as Vec3 };
    });
    for (const p of pts) plan.posts.push({ base: p.base, height: STAIR_RAIL_HEIGHT });
    for (let k = 1; k < pts.length; k++) {
      const a = pts[k - 1].base;
      const b = pts[k].base;
      plan.rails.push([[a[0], a[1] + STAIR_RAIL_HEIGHT, a[2]], [b[0], b[1] + STAIR_RAIL_HEIGHT, b[2]]]);
    }
  }
  frame(plan);
  if (input.type === 'spiral') {
    plan.min = [input.position[0] - input.radius, input.position[1] - input.radius];
    plan.max = [input.position[0] + input.radius, input.position[1] + input.radius];
  }
  return plan;
}

/** Öffnung in Weltkoordinaten (Box mit Drehung um Y oder Zylinder). */
export interface WorldCut {
  shape: 'box' | 'cylinder';
  pos: Vec3;
  size: Vec3;
  rotY: number;
  /** Grundriss-Rahmen der Öffnung (für die Überdeckungsprüfung). */
  min: Vec2;
  max: Vec2;
}

/**
 * Öffnungen, die eine Platte mit Unterkante `slabBottom` und Oberkante `slabTop` braucht, damit über den Stufen
 * `headroom` Meter frei bleiben. Leere Liste = die Platte liegt nirgends zu tief über der Treppe.
 */
export function stairOpenings(plan: StairPlan, slabBottom: number, slabTop: number, headroom = STAIR_HEADROOM, margin = 0.05): WorldCut[] {
  const cy = (slabBottom + slabTop) / 2;
  const hy = slabTop - slabBottom + 1;
  if (plan.spiral) {
    const d = plan.spiral.radius * 2 + margin * 4;
    const [x, z] = plan.spiral.center;
    return [{ shape: 'cylinder', pos: [x, cy, z], size: [d, hy, d], rotY: 0, min: [x - d / 2, z - d / 2], max: [x + d / 2, z + d / 2] }];
  }
  const out: WorldCut[] = [];
  for (const f of plan.flights) {
    const hit = f.steps.filter((s) => s.top > slabBottom - headroom);
    if (hit.length === 0) continue;
    const s0 = Math.min(...hit.map((s) => s.s0)) - margin;
    const s1 = Math.max(...hit.map((s) => s.s1)) + margin;
    const c = add(f.start, fwdOf(f.yaw), (s0 + s1) / 2);
    const w = f.width + margin * 2;
    const len = s1 - s0;
    const r = Math.hypot(w, len) / 2;
    out.push({ shape: 'box', pos: [c[0], cy, c[1]], size: [w, hy, len], rotY: f.yaw, min: [c[0] - r, c[1] - r], max: [c[0] + r, c[1] + r] });
  }
  return out;
}

// ---------------------------------------------------------------- Pfade

export interface PathSample {
  p: Vec2;
  /** Einheits-Tangente in Laufrichtung. */
  t: Vec2;
  /** Pfadmeter. */
  s: number;
}

export function pathPolyline(path: PathPoint[], closed: boolean): PathPolyline {
  return buildPolyline(path, { closed, segments: 24 });
}

/** Punkt und Tangente bei Bogenlänge s entlang der Polylinie. */
export function sampleAt(poly: PathPolyline, s: number): PathSample {
  const n = poly.pts.length;
  const segCount = poly.closed ? n : n - 1;
  const total = poly.total;
  const t = poly.closed ? ((s % total) + total) % total : Math.min(total, Math.max(0, s));
  for (let i = 0; i < segCount; i++) {
    const a = poly.pts[i];
    const b = poly.pts[(i + 1) % n];
    const c0 = poly.cum[i];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (t <= c0 + len + 1e-9 || i === segCount - 1) {
      const f = len > 0 ? Math.min(1, Math.max(0, (t - c0) / len)) : 0;
      const dir: Vec2 = len > 0 ? [(b[0] - a[0]) / len, (b[1] - a[1]) / len] : [1, 0];
      return { p: [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f], t: dir, s: t };
    }
  }
  return { p: poly.pts[0], t: [1, 0], s: 0 };
}

/**
 * Gleichmäßig verteilte Punkte entlang des Pfades, Abstand höchstens `spacing` (Pfosten) bzw. möglichst nahe an
 * `spacing` (mode 'nearest', Säulen). Offene Pfade: Anfang und Ende inklusive; geschlossene ohne doppelten Endpunkt.
 */
export function pointsAlong(poly: PathPolyline, spacing: number, mode: 'max' | 'nearest' = 'max'): PathSample[] {
  const total = poly.total;
  const raw = total / spacing;
  let gaps = mode === 'max' ? Math.ceil(raw - 1e-9) : Math.round(raw);
  gaps = Math.max(poly.closed ? 3 : 1, gaps);
  const count = poly.closed ? gaps : gaps + 1;
  const step = total / gaps;
  const out: PathSample[] = [];
  for (let i = 0; i < count; i++) out.push(sampleAt(poly, i * step));
  return out;
}

/** Drehung um Y (Grad), mit der die lokale X-Achse eines Bauteils entlang der Tangente t liegt. */
export function yawAlong(t: Vec2): number {
  return Math.atan2(-t[1], t[0]) / DEG;
}

/** Profil eines Säulen-Drehkörpers (Radius, y) mit Basis, leicht verjüngtem Schaft und Kapitell. */
export function columnProfile(radius: number, height: number): Vec2[] {
  const r = radius;
  const h = height;
  const base = Math.min(0.25, h * 0.06);
  const cap = Math.min(0.3, h * 0.08);
  const pts: Vec2[] = [
    [0, 0],
    [r * 1.35, 0],
    [r * 1.35, base * 0.6],
    [r * 1.15, base * 0.8],
    [r, base],
    [r * 0.88, h - cap],
    [r * 1.05, h - cap * 0.8],
    [r * 1.35, h - cap * 0.4],
    [r * 1.35, h],
    [0, h],
  ];
  return pts.map(([x, y]) => [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000]);
}
