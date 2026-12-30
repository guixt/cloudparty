/**
 * Kamerafahrten: Datenmodell und Berechnung der Bahn (ohne Babylon, für App, KI-Werkzeuge und Tests).
 * Gespeichert als Extension `cloudparty.tours` in der Welt. Längen in Metern, Winkel in Grad, Zeiten in Sekunden.
 *
 * Eine Fahrt besteht aus Stationen. Zu jeder gehört die Fahrzeit von der vorigen Station (`seconds`) und eine Haltezeit
 * (`hold`). `cut` beginnt eine neue Einstellung: Die Kamera springt dorthin, statt zu fahren. Zwischen zwei Schnitten
 * verläuft die Bahn weich; an Haltepunkten, am Anfang und am Ende bremst die Kamera ab.
 */
import type { Vec3 } from './types';

export const TOUR_EXTENSION_KEY = 'cloudparty.tours';
export const TOUR_LIMITS = {
  tours: 20,
  stops: 80,
  name: 60,
  maxCoordinate: 1000,
  seconds: { min: 0.1, max: 60 },
  hold: { min: 0, max: 30 },
  fov: { min: 15, max: 110, default: 60 },
  /** Längste Fahrt (s); mehr passt als Video nicht zuverlässig in den Speicher. */
  duration: 300,
} as const;
/** soft = runder Bogen durch die Stationen; tight = verlässt den Kasten zwischen zwei Stationen nie (Innenräume). */
export const TOUR_CURVES = ['soft', 'tight'] as const;
export type TourCurve = (typeof TOUR_CURVES)[number];

export interface TourStop {
  name?: string;
  pos: Vec3;
  target: Vec3;
  fov: number;
  /** Fahrzeit von der vorigen Station; bei der ersten Station und nach einem Schnitt ohne Wirkung. */
  seconds: number;
  hold: number;
  cut?: boolean;
}
export interface Tour {
  id: string;
  name: string;
  curve: TourCurve;
  stops: TourStop[];
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const vec3 = (v: unknown): Vec3 | null => {
  if (!Array.isArray(v) || v.length !== 3 || !v.every(fin)) return null;
  const m = TOUR_LIMITS.maxCoordinate;
  return v.map((n) => r3(clamp(n as number, -m, m))) as Vec3;
};
export const distance = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

export function normalizeStop(raw: unknown): TourStop | null {
  if (!isObj(raw)) return null;
  const pos = vec3(raw.pos);
  const target = vec3(raw.target);
  if (!pos || !target || distance(pos, target) < 0.05) return null;
  const L = TOUR_LIMITS;
  const name = typeof raw.name === 'string' ? raw.name.trim().slice(0, L.name) : '';
  return {
    ...(name ? { name } : {}),
    pos,
    target,
    fov: fin(raw.fov) ? clamp(r3(raw.fov), L.fov.min, L.fov.max) : L.fov.default,
    seconds: fin(raw.seconds) ? clamp(r3(raw.seconds), L.seconds.min, L.seconds.max) : 3,
    hold: fin(raw.hold) ? clamp(r3(raw.hold), L.hold.min, L.hold.max) : 0,
    ...(raw.cut === true ? { cut: true } : {}),
  };
}

export function normalizeTours(raw: unknown): Tour[] {
  const list = isObj(raw) && Array.isArray(raw.tours) ? raw.tours : [];
  const seen = new Set<string>();
  return list.slice(0, TOUR_LIMITS.tours).flatMap((t): Tour[] => {
    if (!isObj(t) || typeof t.id !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(t.id) || seen.has(t.id)) return [];
    seen.add(t.id);
    const name = typeof t.name === 'string' ? t.name.trim().slice(0, TOUR_LIMITS.name) : '';
    const stops = (Array.isArray(t.stops) ? t.stops : []).slice(0, TOUR_LIMITS.stops).flatMap((s) => normalizeStop(s) ?? []);
    return [{ id: t.id, name: name || t.id, curve: t.curve === 'tight' ? 'tight' : 'soft', stops }];
  });
}

// ---------------------------------------------------------------- Bahn

interface Knot {
  t: number;
  /** x, y, z, Ziel x, y, z, Bildwinkel, Blick als Drehung und Neigung (Bogenmaß, ohne Sprung bei 360°) und Zielabstand */
  v: number[];
  m: number[];
  stop: number;
}
export interface TourTrack {
  duration: number;
  /** Einstellungen (zwischen Schnitten) mit ihren Stützpunkten. */
  shots: Knot[][];
  /** Ankunftszeit je Station. */
  arrivals: number[];
}
export interface TourPose {
  pos: Vec3;
  target: Vec3;
  fov: number;
  /** Nummer der Einstellung und der zuletzt erreichten Station (ab 0). */
  shot: number;
  stop: number;
}

export function buildTrack(tour: Pick<Tour, 'stops' | 'curve'>): TourTrack {
  const shots: Knot[][] = [];
  const arrivals: number[] = [];
  let t = 0;
  tour.stops.forEach((s, i) => {
    if (i === 0 || s.cut) shots.push([]);
    else t += s.seconds;
    arrivals.push(t);
    const shot = shots[shots.length - 1];
    const [dx, dy, dz] = direction(s);
    let yaw = Math.atan2(dx, dz);
    const before = shot[shot.length - 1]?.v[7];
    if (before !== undefined) yaw += 2 * Math.PI * Math.round((before - yaw) / (2 * Math.PI));
    const v = [...s.pos, ...s.target, s.fov, yaw, Math.asin(clamp(dy, -1, 1)), distance(s.pos, s.target)];
    shot.push({ t, v, m: v.map(() => 0), stop: i });
    if (s.hold > 0) {
      t += s.hold;
      shot.push({ t, v, m: v.map(() => 0), stop: i });
    }
  });
  for (const shot of shots) {
    for (let k = 1; k < shot.length - 1; k++) {
      const [a, b, c] = [shot[k - 1], shot[k], shot[k + 1]];
      if (a.stop === b.stop || b.stop === c.stop) continue; // Haltepunkt: Geschwindigkeit 0
      const [d0, d1] = [b.t - a.t, c.t - b.t];
      b.m = b.v.map((x, n) => {
        const [s0, s1] = [(x - a.v[n]) / d0, (c.v[n] - x) / d1];
        const m = (d1 * s0 + d0 * s1) / (d0 + d1);
        if (tour.curve === 'soft' && n < 6) return m;
        // Fritsch-Carlson: kein Überschwingen über die Stationen hinaus.
        if (s0 * s1 <= 0) return 0;
        return Math.sign(m) * Math.min(Math.abs(m), 3 * Math.abs(s0), 3 * Math.abs(s1));
      });
    }
  }
  return { duration: t, shots, arrivals };
}

/**
 * Wandert das Blickziel auf dem Weg dicht an der Kamera vorbei (z. B. beim Umdrehen)? Dann würde der Blick herumreißen;
 * auf solchen Teilstücken wird statt des Ziels die Blickrichtung gleichmäßig gedreht.
 */
function targetPasses(a: number[], b: number[]): boolean {
  const near = 0.6 * Math.min(a[9], b[9]);
  for (let i = 1; i < 10; i++) {
    const u = i / 10;
    if (Math.hypot(...[0, 1, 2].map((n) => a[n + 3] - a[n] + (b[n + 3] - b[n] - a[n + 3] + a[n]) * u)) < near) return true;
  }
  return false;
}

export function sampleTrack(track: TourTrack, time: number): TourPose | null {
  if (track.shots.length === 0) return null;
  const t = clamp(time, 0, track.duration);
  let shot = track.shots.length - 1;
  while (shot > 0 && track.shots[shot][0].t > t + 1e-9) shot--;
  const knots = track.shots[shot];
  let k = knots.length - 1;
  while (k > 0 && knots[k].t > t + 1e-9) k--;
  const a = knots[k];
  const b = knots[k + 1];
  let v = a.v;
  let turning = false;
  if (b && b.stop !== a.stop) {
    const h = b.t - a.t;
    const u = clamp((t - a.t) / h, 0, 1);
    const u2 = u * u;
    const u3 = u2 * u;
    v = a.v.map((x, n) => (2 * u3 - 3 * u2 + 1) * x + (u3 - 2 * u2 + u) * h * a.m[n] + (3 * u2 - 2 * u3) * b.v[n] + (u3 - u2) * h * b.m[n]);
    turning = targetPasses(a.v, b.v);
  }
  const pos: Vec3 = [v[0], v[1], v[2]];
  const [yaw, pitch, far] = [v[7], v[8], v[9]];
  const target: Vec3 = turning ? [pos[0] + Math.sin(yaw) * Math.cos(pitch) * far, pos[1] + Math.sin(pitch) * far, pos[2] + Math.cos(yaw) * Math.cos(pitch) * far] : [v[3], v[4], v[5]];
  return { pos, target, fov: clamp(v[6], TOUR_LIMITS.fov.min, TOUR_LIMITS.fov.max), shot, stop: a.stop };
}

// ---------------------------------------------------------------- Tempo

export function direction(p: Pick<TourPose, 'pos' | 'target'>): Vec3 {
  const d = distance(p.pos, p.target) || 1;
  return [(p.target[0] - p.pos[0]) / d, (p.target[1] - p.pos[1]) / d, (p.target[2] - p.pos[2]) / d];
}
export function angleBetween(a: Vec3, b: Vec3): number {
  return (Math.acos(clamp(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], -1, 1)) * 180) / Math.PI;
}
/** Angenehme Fahrzeit zwischen zwei Stationen: nach Weg (m/s) und Schwenk (höchstens 35° je Sekunde). */
export function comfortableSeconds(a: Pick<TourStop, 'pos' | 'target'>, b: Pick<TourStop, 'pos' | 'target'>, speed = 1.5): number {
  return clamp(Math.ceil(Math.max(distance(a.pos, b.pos) / speed, angleBetween(direction(a), direction(b)) / 35, 1) * 10) / 10, TOUR_LIMITS.seconds.min, TOUR_LIMITS.seconds.max);
}

export const TOUR_COMFORT = { turn: 70, speed: 9 } as const;
export interface PaceIssue {
  time: number;
  stop: number;
  kind: 'turn' | 'speed';
  value: number;
}
/** Zu schnelle Schwenks und Fahrten, je Teilstück höchstens eine Meldung mit dem größten Wert. */
export function paceIssues(track: TourTrack): PaceIssue[] {
  const dt = 0.1;
  const worst = new Map<string, PaceIssue>();
  let prev = sampleTrack(track, 0);
  for (let t = dt; prev && t <= track.duration + 1e-6; t += dt) {
    const p = sampleTrack(track, t) as TourPose;
    if (p.shot === prev.shot) {
      const values = { turn: angleBetween(direction(prev), direction(p)) / dt, speed: distance(prev.pos, p.pos) / dt };
      for (const kind of ['turn', 'speed'] as const) {
        const key = `${kind}${prev.stop}`;
        if (values[kind] > TOUR_COMFORT[kind] && values[kind] > (worst.get(key)?.value ?? 0)) worst.set(key, { time: t - dt, stop: prev.stop, kind, value: values[kind] });
      }
    }
    prev = p;
  }
  return [...worst.values()].sort((a, b) => a.time - b.time);
}

// ---------------------------------------------------------------- Vorlage

export interface OrbitOptions {
  center: Vec3;
  /** Halbe Größe des Motivs (m); daraus folgt der Abstand, wenn `radius` fehlt. */
  size: number;
  radius?: number;
  /** Höhe der Kamera über `center`. */
  height?: number;
  startDeg?: number;
  sweepDeg?: number;
  seconds?: number;
  fov?: number;
}
/** Bogen um ein Motiv. startDeg: Standort der Kamera, 0 = +Z, 90 = +X. */
export function orbitStops(o: OrbitOptions): TourStop[] {
  const fov = o.fov ?? 50;
  const radius = o.radius ?? Math.max(3, (o.size / Math.sin((fov * Math.PI) / 360)) * 1.05);
  const height = o.height ?? radius * 0.35;
  const sweep = o.sweepDeg ?? 360;
  const start = o.startDeg ?? 180;
  const n = Math.max(2, Math.ceil(Math.abs(sweep) / 30));
  const total = o.seconds ?? clamp((Math.abs(sweep) / 360) * 24, 4, 60);
  return Array.from({ length: n + 1 }, (_, i) => {
    const a = ((start + (sweep * i) / n) * Math.PI) / 180;
    // Erstes und letztes Teilstück länger: Dort fährt die Kamera an bzw. bremst.
    const share = i === 1 || i === n ? 1.5 : 1;
    return normalizeStop({ pos: [o.center[0] + Math.sin(a) * radius, o.center[1] + height, o.center[2] + Math.cos(a) * radius], target: o.center, fov, seconds: (total * share) / (n + (n > 1 ? 1 : 0.5)), hold: 0 }) as TourStop;
  });
}
