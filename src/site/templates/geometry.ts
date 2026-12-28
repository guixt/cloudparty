/** Reine Grundriss-Geometrie für die Raumvorlagen (Weltkoordinaten x/z). */
import type { Vec2 } from '../../../shared/freeform/types';
import { pointInPolygon, polygonArea, polygonBounds, type SiteDoor, type SiteWindow } from '../../../shared/site';
import type { Anchor, LocalRect, Rect } from './types';

const DEG = Math.PI / 180;

/** Lokaler Punkt eines Ankers → Welt (gleiche Drehrichtung wie `yawQuat`). */
export function anchorToWorld(a: Anchor, x: number, z: number): Vec2 {
  const c = Math.cos(a.yaw * DEG);
  const s = Math.sin(a.yaw * DEG);
  return [a.x + x * c + z * s, a.z - x * s + z * c];
}
export function rectOf(a: Anchor, r: LocalRect): Rect {
  const [x, z] = anchorToWorld(a, r.x, r.z);
  return { x, z, hw: r.w / 2, hd: r.d / 2, yaw: a.yaw };
}
export function rectCorners(r: Rect, grow = 0): Vec2[] {
  const a = { x: r.x, z: r.z, yaw: r.yaw };
  const w = r.hw + grow;
  const d = r.hd + grow;
  return [anchorToWorld(a, -w, -d), anchorToWorld(a, w, -d), anchorToWorld(a, w, d), anchorToWorld(a, -w, d)];
}

/** Trennachsen-Test zweier konvexer Punktfolgen; `slack` = erlaubte Durchdringung. */
function convexOverlap(p: Vec2[], q: Vec2[], axes: Vec2[], slack: number): boolean {
  for (const [ax, az] of axes) {
    let p0 = Infinity, p1 = -Infinity, q0 = Infinity, q1 = -Infinity;
    for (const [x, z] of p) {
      const v = x * ax + z * az;
      p0 = Math.min(p0, v);
      p1 = Math.max(p1, v);
    }
    for (const [x, z] of q) {
      const v = x * ax + z * az;
      q0 = Math.min(q0, v);
      q1 = Math.max(q1, v);
    }
    if (p1 - q0 <= slack || q1 - p0 <= slack) return false;
  }
  return true;
}
const axesOf = (r: Rect): Vec2[] => {
  const c = Math.cos(r.yaw * DEG);
  const s = Math.sin(r.yaw * DEG);
  return [[c, -s], [s, c]];
};
export function rectsOverlap(a: Rect, b: Rect, slack = 0.005): boolean {
  const reach = Math.hypot(a.hw, a.hd) + Math.hypot(b.hw, b.hd);
  if (Math.hypot(a.x - b.x, a.z - b.z) >= reach) return false;
  return convexOverlap(rectCorners(a), rectCorners(b), [...axesOf(a), ...axesOf(b)], slack);
}

/** Liegt das Rechteck ganz im Polygon (Toleranz 1 cm)? Gilt auch für einspringende Ecken. */
export function rectInPolygon(r: Rect, poly: readonly Vec2[]): boolean {
  const c = rectCorners(r, -0.01);
  if (!c.every((p) => pointInPolygon(p, poly))) return false;
  const axes = axesOf(r);
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 1e-6) continue;
    if (convexOverlap(c, [a, b], [...axes, [-(b[1] - a[1]) / len, (b[0] - a[0]) / len]], 1e-4)) return false;
  }
  return true;
}

export interface Wall {
  a: Vec2;
  len: number;
  /** Laufrichtung und Normale in den Raum. */
  u: Vec2;
  n: Vec2;
  /** Drehung, bei der die Vorderseite (+z) in den Raum schaut; lokales +x zeigt dann entlang `u`. */
  yaw: number;
  /** Ist die Ecke am Anfang bzw. Ende nach innen gewölbt (richtige Raumecke, höchstens etwa rechtwinklig)? */
  startCorner: boolean;
  endCorner: boolean;
}
/** Wände des Raums, einheitlich umlaufend (Raum liegt links von `u`). */
export function wallsOf(polygon: readonly Vec2[]): Wall[] {
  const all = polygonArea(polygon) > 0 ? [...polygon] : [...polygon].reverse();
  const poly = all.filter((p, i) => {
    const q = all[(i + 1) % all.length];
    return Math.hypot(q[0] - p[0], q[1] - p[1]) > 1e-3;
  });
  const n = poly.length;
  const dir = poly.map((p, i): Vec2 => {
    const q = poly[(i + 1) % n];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    return [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
  });
  // Drehung um mindestens 60° nach links = Raumecke
  const corner = (i: number) => {
    const p = dir[(i + n - 1) % n];
    const q = dir[i % n];
    return p[0] * q[1] - p[1] * q[0] > 0.85;
  };
  return poly.map((a, i) => {
    const b = poly[(i + 1) % n];
    const u = dir[i];
    const nrm: Vec2 = [-u[1], u[0]];
    return { a, len: Math.hypot(b[0] - a[0], b[1] - a[1]), u, n: nrm, yaw: Math.atan2(nrm[0], nrm[1]) / DEG, startCorner: corner(i), endCorner: corner(i + 1) };
  });
}

/** Abstand eines Punktes zum nächsten Rand des Polygons. */
export function edgeDistance(p: Vec2, poly: readonly Vec2[]): number {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const l2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l2)) : 0;
    best = Math.min(best, Math.hypot(p[0] - a[0] - t * (b[0] - a[0]), p[1] - a[1] - t * (b[1] - a[1])));
  }
  return best;
}

/** Tür auf die nächste Wand gelegt: Punkt auf der Wandlinie, Wand und Schwenkbereich im Raum. */
export interface DoorArea {
  at: Vec2;
  n: Vec2;
  width: number;
  rect: Rect;
}
/** Nächster Punkt auf einer Wand. */
function onWall(p: Vec2, walls: Wall[]): { at: Vec2; wall: Wall } | null {
  let best: { d: number; at: Vec2; wall: Wall } | null = null;
  for (const wall of walls) {
    const t = Math.max(0, Math.min(wall.len, (p[0] - wall.a[0]) * wall.u[0] + (p[1] - wall.a[1]) * wall.u[1]));
    const at: Vec2 = [wall.a[0] + wall.u[0] * t, wall.a[1] + wall.u[1] * t];
    const d = Math.hypot(p[0] - at[0], p[1] - at[1]);
    if (!best || d < best.d - 1e-6) best = { d, at, wall };
  }
  return best;
}
export function doorArea(door: SiteDoor, walls: Wall[]): DoorArea | null {
  const best = onWall(door.at, walls);
  if (!best) return null;
  // Breite Türen sind zweiflügelig; mindestens 0,9 m Tiefe zum Eintreten.
  const depth = Math.max(0.9, door.width > 1.3 ? door.width / 2 : door.width);
  const { at, wall } = best;
  return { at, n: wall.n, width: door.width, rect: { x: at[0] + (wall.n[0] * depth) / 2, z: at[1] + (wall.n[1] * depth) / 2, hw: door.width / 2 + 0.05, hd: depth / 2, yaw: wall.yaw } };
}

/** So nah an der Wand verdeckt ein Teil das Fenster dahinter. */
export const WINDOW_DEPTH = 0.3;
export interface WindowArea {
  at: Vec2;
  n: Vec2;
  u: Vec2;
  y0: number;
  y1: number;
  /** Streifen im Raum vor dem Fenster. */
  rect: Rect;
}
export function windowArea(win: SiteWindow, walls: Wall[]): WindowArea | null {
  const best = onWall(win.at, walls);
  if (!best) return null;
  const { at, wall } = best;
  return { at, n: wall.n, u: wall.u, y0: win.sill, y1: win.sill + win.height, rect: { x: at[0] + (wall.n[0] * WINDOW_DEPTH) / 2, z: at[1] + (wall.n[1] * WINDOW_DEPTH) / 2, hw: win.width / 2, hd: WINDOW_DEPTH / 2, yaw: wall.yaw } };
}

/** Mitte des Raums: Mitte des Rahmens, bei verwinkelten Räumen der Punkt mit dem größten Wandabstand. */
export function roomCenter(polygon: readonly Vec2[]): Vec2 {
  const { min, max } = polygonBounds(polygon);
  const mid: Vec2 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2];
  const short = Math.min(max[0] - min[0], max[1] - min[1]);
  if (pointInPolygon(mid, polygon) && edgeDistance(mid, polygon) > short * 0.35) return mid;
  let best = mid;
  let bestD = -1;
  for (let i = 1; i < 30; i++)
    for (let k = 1; k < 30; k++) {
      const p: Vec2 = [min[0] + ((max[0] - min[0]) * i) / 30, min[1] + ((max[1] - min[1]) * k) / 30];
      if (!pointInPolygon(p, polygon)) continue;
      const d = edgeDistance(p, polygon);
      if (d > bestD + 1e-6) {
        bestD = d;
        best = p;
      }
    }
  return best;
}
