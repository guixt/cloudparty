/**
 * Klang und Bewegung im Takt (Doku: docs/klang.md).
 * - Ein Klang ist eine Entity `EntitySpec.sound`; Datei, Lautstärke, Reichweite usw. stehen in `state`.
 * - Jede Entity kann mit `state.motion` um ihre Lage schwingen, auf Wunsch nach der Abspielzeit eines Klangs.
 *   Der Store behält die Ruhelage; bewegt wird nur die Darstellung.
 * Reine Funktionen ohne Babylon und Browser.
 */
import type { Vec3 } from './types';

export const SOUND_REF = 'EntitySpec.sound';

export interface SoundState {
  /** Tondatei: data:-URL (hochgeladen) oder https-Adresse. */
  url: string;
  /** 0..1 */
  volume: number;
  /** Bis zu dieser Entfernung (m) ist der Klang zu hören; bis zu einem Viertel davon in voller Lautstärke. */
  range: number;
  loop: boolean;
  playing: boolean;
  /** Länge einer Runde in Sekunden (beim Hochladen ermittelt), 0 = noch unbekannt. */
  duration: number;
}

const num = (v: unknown, fallback: number, min: number, max: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : fallback);

export function normalizeSound(state: Record<string, unknown> | undefined): SoundState {
  const s = state ?? {};
  const url = typeof s.url === 'string' && /^(data:audio\/|https?:\/\/)/i.test(s.url.trim()) ? s.url.trim() : '';
  return { url, volume: num(s.volume, 0.8, 0, 1), range: num(s.range, 60, 1, 2000), loop: s.loop !== false, playing: s.playing !== false, duration: num(s.duration, 0, 0, 36_000) };
}

/** Lautstärke-Faktor 0..1 nach Abstand: bis zu einem Viertel der Reichweite voll, dann weich bis 0. */
export function soundGain(distance: number, range: number): number {
  const near = range / 4;
  if (distance <= near) return 1;
  if (distance >= range) return 0;
  const f = 1 - (distance - near) / (range - near);
  return f * f;
}

/** Stelle im Klang nach `elapsed` Sekunden; null, wenn er zu Ende ist. */
export function soundPosition(elapsed: number, duration: number, loop: boolean): number | null {
  if (elapsed < 0) return null;
  if (duration <= 0) return elapsed;
  if (elapsed < duration) return elapsed;
  return loop ? elapsed % duration : null;
}

export interface MotionSpec {
  /** Drehung: Achse (Länge egal) und größter Winkel in Grad, im eigenen Bezugssystem des Objekts. */
  axis?: Vec3;
  angle?: number;
  /** Drehpunkt relativ zum Objekt in Metern (ohne Skalierung), Standard Mitte. */
  pivot?: Vec3;
  /** Größter Weg hin und zurück in Metern. */
  slide?: Vec3;
  /** Dauernd um `axis` und `pivot` drehen (Grad je Sekunde) statt zu schwingen. */
  spin?: number;
  /** Rundweg in Weltkoordinaten (weiche geschlossene Kurve). Das Objekt steht in Ruhe an seinem Anfang und dreht sich mit dem Weg. */
  path?: Vec3[];
  /** Tempo auf dem Rundweg in m/s. */
  speed?: number;
  /** Dauer einer vollen Schwingung in Sekunden. */
  period: number;
  /** Versatz 0..1 einer Schwingung. */
  phase: number;
  /** id oder Name des Klangs, nach dessen Abspielzeit sich die Bewegung richtet. */
  sound?: string;
  /** Nur in diesen Abschnitten [von, bis] in Sekunden bewegen. */
  active?: [number, number][];
  /** Statt zu schwingen: zu diesen Zeitpunkten (s) einmal ausschlagen (Pauke, Gong, Harfe). */
  hits?: number[];
}

export const MOTION_LIMITS = { active: 64, hits: 600, slide: 50, path: 64 } as const;

const vec = (v: unknown, max: number): Vec3 | undefined => (Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n)) ? (v.map((n) => Math.min(max, Math.max(-max, n as number))) as Vec3) : undefined);

export function normalizeMotion(raw: unknown): MotionSpec | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  const axis = vec(m.axis, 1e6);
  const angle = num(m.angle, 0, -360, 360);
  const slide = vec(m.slide, MOTION_LIMITS.slide);
  const turns = !!axis && Math.hypot(...axis) > 1e-6 && angle !== 0;
  const slides = !!slide && Math.hypot(...slide) > 0;
  const spin = num(m.spin, 0, -3600, 3600);
  const spins = !!axis && Math.hypot(...axis) > 1e-6 && spin !== 0;
  const points = Array.isArray(m.path) ? m.path.slice(0, MOTION_LIMITS.path).map((p) => vec(p, 1e5)) : [];
  const path = points.filter((p): p is Vec3 => !!p);
  const speed = num(m.speed, 1.2, 0, 100);
  const walks = path.length >= 3 && speed > 0;
  if (!turns && !slides && !spins && !walks) return null;
  const active = Array.isArray(m.active)
    ? (m.active.filter((p) => Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === 'number' && Number.isFinite(n)) && p[1] > p[0]).slice(0, MOTION_LIMITS.active) as [number, number][])
    : undefined;
  const hits = Array.isArray(m.hits) ? (m.hits.filter((n) => typeof n === 'number' && Number.isFinite(n)) as number[]).slice(0, MOTION_LIMITS.hits).sort((a, b) => a - b) : undefined;
  const pivot = vec(m.pivot, 1000);
  return {
    ...(turns || spins ? { axis, ...(turns ? { angle } : {}), ...(spins ? { spin } : {}), ...(pivot ? { pivot } : {}) } : {}),
    ...(walks ? { path, speed } : {}),
    ...(slides ? { slide } : {}),
    period: num(m.period, 2, 0.05, 3600),
    phase: num(m.phase, 0, -1000, 1000),
    ...(typeof m.sound === 'string' && m.sound ? { sound: m.sound } : {}),
    ...(active ? { active } : {}),
    ...(hits ? { hits } : {}),
  };
}

/** Weiches Ein- und Ausblenden an den Rändern eines Abschnitts (s). */
const EASE = 0.3;
/** Ausholen vor und Nachschwingen nach einem Schlag (s). */
const WINDUP = 0.16;
const RELEASE = 0.4;

const smooth = (t: number): number => t * t * (3 - 2 * t);

/** Ausschlag −1..1 zur Zeit `time` in Sekunden; `null` (Klang aus) ergibt die Ruhelage. */
export function motionValue(m: MotionSpec, time: number | null): number {
  if (time === null) return 0;
  if (m.hits) {
    let lo = 0;
    let hi = m.hits.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (m.hits[mid] <= time) lo = mid + 1;
      else hi = mid;
    }
    const since = lo > 0 ? time - m.hits[lo - 1] : Infinity;
    const until = lo < m.hits.length ? m.hits[lo] - time : Infinity;
    return Math.max(since < RELEASE ? smooth(1 - since / RELEASE) : 0, until < WINDUP ? smooth(1 - until / WINDUP) : 0);
  }
  let strength = 1;
  if (m.active) {
    strength = 0;
    for (const [from, to] of m.active) if (time >= from && time <= to) strength = Math.max(strength, smooth(Math.min(1, (time - from) / EASE, (to - time) / EASE)));
    if (strength === 0) return 0;
  }
  return strength * Math.sin(2 * Math.PI * (time / m.period + m.phase));
}

/** Rundweg: gleichmäßig nach Weglänge abtastbar. */
export interface Walk {
  length: number;
  /** Ort und Richtung (Winkel um y in Grad, 0 = +z) nach `distance` Metern. */
  at(distance: number): { pos: Vec3; yaw: number };
}
const WALK_STEPS = 10;
const yawOf = (a: Vec3, b: Vec3): number => Math.atan2(b[0] - a[0], b[2] - a[2]);

/** Weiche geschlossene Kurve (Catmull-Rom) durch die Punkte; am Punkt 0 zeigt sie vom letzten zum zweiten Punkt. */
export function buildWalk(path: Vec3[]): Walk {
  const n = path.length;
  const points: Vec3[] = [];
  const yaws: number[] = [];
  for (let i = 0; i < n; i++) {
    const [a, b, c, d] = [path[(i + n - 1) % n], path[i], path[(i + 1) % n], path[(i + 2) % n]];
    for (let k = 0; k < WALK_STEPS; k++) {
      const t = k / WALK_STEPS;
      points.push([0, 1, 2].map((j) => 0.5 * (2 * b[j] + (c[j] - a[j]) * t + (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t * t + (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t * t)) as Vec3);
      yaws.push(yawOf([0, 0, 0], [0, 1, 2].map((j) => c[j] - a[j] + 2 * (2 * a[j] - 5 * b[j] + 4 * c[j] - d[j]) * t + 3 * (3 * b[j] - a[j] - 3 * c[j] + d[j]) * t * t) as Vec3));
    }
  }
  const at: number[] = [0];
  for (let i = 0; i < points.length; i++) {
    const [p, q] = [points[i], points[(i + 1) % points.length]];
    at.push(at[i] + Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]));
  }
  const length = at[points.length];
  return {
    length,
    at(distance) {
      const s = length > 0 ? ((distance % length) + length) % length : 0;
      let lo = 0;
      let hi = points.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (at[mid] <= s) lo = mid;
        else hi = mid - 1;
      }
      const next = (lo + 1) % points.length;
      const f = at[lo + 1] > at[lo] ? (s - at[lo]) / (at[lo + 1] - at[lo]) : 0;
      let turn = yaws[next] - yaws[lo];
      turn -= 2 * Math.PI * Math.round(turn / (2 * Math.PI));
      const [p, q] = [points[lo], points[next]];
      return { pos: [0, 1, 2].map((j) => p[j] + (q[j] - p[j]) * f) as Vec3, yaw: ((yaws[lo] + turn * f) * 180) / Math.PI };
    },
  };
}
