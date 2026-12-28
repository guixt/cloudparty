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

export const MOTION_LIMITS = { active: 64, hits: 600, slide: 50 } as const;

const vec = (v: unknown, max: number): Vec3 | undefined => (Array.isArray(v) && v.length === 3 && v.every((n) => typeof n === 'number' && Number.isFinite(n)) ? (v.map((n) => Math.min(max, Math.max(-max, n as number))) as Vec3) : undefined);

export function normalizeMotion(raw: unknown): MotionSpec | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  const axis = vec(m.axis, 1e6);
  const angle = num(m.angle, 0, -360, 360);
  const slide = vec(m.slide, MOTION_LIMITS.slide);
  const turns = !!axis && Math.hypot(...axis) > 1e-6 && angle !== 0;
  const slides = !!slide && Math.hypot(...slide) > 0;
  if (!turns && !slides) return null;
  const active = Array.isArray(m.active)
    ? (m.active.filter((p) => Array.isArray(p) && p.length === 2 && p.every((n) => typeof n === 'number' && Number.isFinite(n)) && p[1] > p[0]).slice(0, MOTION_LIMITS.active) as [number, number][])
    : undefined;
  const hits = Array.isArray(m.hits) ? (m.hits.filter((n) => typeof n === 'number' && Number.isFinite(n)) as number[]).slice(0, MOTION_LIMITS.hits).sort((a, b) => a - b) : undefined;
  const pivot = vec(m.pivot, 1000);
  return {
    ...(turns ? { axis, angle, ...(pivot ? { pivot } : {}) } : {}),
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
