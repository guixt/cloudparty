/** Rechenhilfen der Bauprogramme: Zufall aus einem Startwert, Drehungen, Farben, Linien. Rein, ohne Browser. */
import type { Quat, Vec3 } from '../../../shared/types';
import { quatMul, rotateVec, yawQuat } from '../../ai/core/buildGeometry';

export { quatMul, rotateVec, yawQuat };
export type V2 = [number, number];
export const DEG = Math.PI / 180;
export const IDENTITY: Quat = [0, 0, 0, 1];
export const r4 = (n: number): number => Math.round(n * 1e4) / 1e4 + 0;
export const r5 = (n: number): number => Math.round(n * 1e5) / 1e5 + 0;
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const clamp = (n: number, min: number, max: number): number => Math.min(max, Math.max(min, n));

export function rngFrom(seed: number): () => number {
  let s = (Math.floor(seed) ^ 0x9e3779b9) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
export function seedOf(text: string, seed: number): number {
  let h = (2166136261 ^ seed) >>> 0;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** Grad um X, dann Y, dann Z wie Babylon (`RotationYawPitchRoll(y, x, z)`). */
export function eulerQuat([x, y, z]: Vec3): Quat {
  const [hx, hy, hz] = [(x * DEG) / 2, (y * DEG) / 2, (z * DEG) / 2];
  const qx: Quat = [Math.sin(hx), 0, 0, Math.cos(hx)];
  const qy: Quat = [0, Math.sin(hy), 0, Math.cos(hy)];
  const qz: Quat = [0, 0, Math.sin(hz), Math.cos(hz)];
  return quatMul(quatMul(qy, qx), qz);
}
export const quatInv = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];

const parse = (hex: string): number[] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const toHex = (c: number[]): string => `#${c.map((v) => Math.round(clamp(v, 0, 255)).toString(16).padStart(2, '0')).join('')}`;
export function mixColor(a: string, b: string, t: number): string {
  const [p, q] = [parse(a), parse(b)];
  return toHex(p.map((v, i) => lerp(v, q[i], clamp(t, 0, 1))));
}
/** f > 0 heller, f < 0 dunkler (−1…1). */
export const shadeColor = (c: string, f: number): string => mixColor(c, f >= 0 ? '#ffffff' : '#000000', Math.abs(f));

/** Glatte Kurve (Catmull-Rom) durch Punkte beliebiger Dimension, `n` Stücke je Abschnitt. */
export function smoothPoints(points: number[][], closed: boolean, n: number): number[][] {
  const k = points.length;
  if (k < 3) return points.map((p) => [...p]);
  const at = (i: number) => (closed ? points[(i + k) % k] : points[clamp(i, 0, k - 1)]);
  const out: number[][] = [];
  const last = closed ? k : k - 1;
  for (let i = 0; i < last; i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let j = 0; j < n; j++) {
      const t = j / n;
      out.push(b.map((_, m) => 0.5 * (2 * b[m] + (c[m] - a[m]) * t + (2 * a[m] - 5 * b[m] + 4 * c[m] - d[m]) * t * t + (3 * b[m] - a[m] - 3 * c[m] + d[m]) * t * t * t)));
    }
  }
  if (!closed) out.push([...points[k - 1]]);
  return out;
}

export interface Along {
  p: V2;
  /** Drehung, bei der +z in Laufrichtung zeigt. */
  yaw: number;
  /** Laufrichtung und Seite nach rechts. */
  dir: V2;
  right: V2;
  s: number;
}
/** Gleichmäßig verteilte Punkte auf einem Linienzug (Abstand höchstens `step`). */
export function alongLine(points: V2[], step: number, closed = false): Along[] {
  const pts = closed ? [...points, points[0]] : points;
  const at = [0];
  for (let i = 1; i < pts.length; i++) at.push(at[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const total = at[at.length - 1];
  if (!(total > 0) || !(step > 0)) return [];
  const n = Math.max(1, Math.min(5000, Math.ceil(total / step - 1e-6)));
  const out: Along[] = [];
  let i = 0;
  for (let k = 0; k < (closed ? n : n + 1); k++) {
    const s = (total * k) / n;
    while (i < pts.length - 2 && at[i + 1] < s - 1e-9) i++;
    const len = at[i + 1] - at[i] || 1;
    const t = (s - at[i]) / len;
    const dir: V2 = [(pts[i + 1][0] - pts[i][0]) / len, (pts[i + 1][1] - pts[i][1]) / len];
    out.push({ p: [lerp(pts[i][0], pts[i + 1][0], t), lerp(pts[i][1], pts[i + 1][1], t)], yaw: Math.atan2(dir[0], dir[1]) / DEG, dir, right: [dir[1], -dir[0]], s });
  }
  return out;
}
/** Verschiebt einen Linienzug seitlich (positiv = rechts in Laufrichtung). */
export function offsetLine(points: V2[], d: number, closed = false): V2[] {
  const n = points.length;
  return points.map((p, i) => {
    const a = points[closed ? (i + n - 1) % n : Math.max(0, i - 1)];
    const b = points[closed ? (i + 1) % n : Math.min(n - 1, i + 1)];
    const u: V2 = [p[0] - a[0], p[1] - a[1]];
    const v: V2 = [b[0] - p[0], b[1] - p[1]];
    const lu = Math.hypot(...u);
    const lv = Math.hypot(...v);
    const nu: V2 = lu > 1e-9 ? [u[1] / lu, -u[0] / lu] : [v[1] / (lv || 1), -v[0] / (lv || 1)];
    const nv: V2 = lv > 1e-9 ? [v[1] / lv, -v[0] / lv] : nu;
    const m: V2 = [nu[0] + nv[0], nu[1] + nv[1]];
    const l2 = m[0] * m[0] + m[1] * m[1];
    // Gehrung; sehr spitze Ecken werden gekappt
    const k = l2 < 0.3 ? 1 : 2 / l2;
    return [p[0] + m[0] * k * d, p[1] + m[1] * k * d];
  });
}
export function segmentDistance(p: V2, a: V2, b: V2): number {
  const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
  const l2 = dx * dx + dz * dz;
  const t = l2 > 0 ? clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / l2, 0, 1) : 0;
  return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dz * t);
}
export const lineDistance = (p: V2, line: V2[], closed = false): number => {
  let best = Infinity;
  for (let i = 0; i < line.length - (closed ? 0 : 1); i++) best = Math.min(best, segmentDistance(p, line[i], line[(i + 1) % line.length]));
  return line.length === 1 ? Math.hypot(p[0] - line[0][0], p[1] - line[0][1]) : best;
};
