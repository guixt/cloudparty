/** Prüfhelfer für Freiform-States (von allen sanitize-Funktionen genutzt). Fehlermeldungen beginnen mit „Freiform:“. */
import type { Vec2, Vec3 } from './types';

export type Rec = Record<string, unknown>;


export const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Optionale Zahl: undefined/null → Standard; sonst endlich und geklemmt. */
export function num(v: unknown, name: string, def: number, min: number, max: number): number {
  if (v === undefined || v === null) return def;
  if (typeof v !== 'number' || !Number.isFinite(v)) throw new Error(`Freiform: ${name} muss eine endliche Zahl sein.`);
  return Math.min(max, Math.max(min, v));
}

/** Pflichtzahl. */
export function req(v: unknown, name: string, min: number, max: number): number {
  if (v === undefined || v === null) throw new Error(`Freiform: ${name} fehlt.`);
  return num(v, name, 0, min, max);
}

export function vec2(v: unknown, name: string, min: number, max: number): Vec2 {
  if (!Array.isArray(v) || v.length < 2) throw new Error(`Freiform: ${name} muss [a, b] sein.`);
  return [num(v[0], name, 0, min, max), num(v[1], name, 0, min, max)];
}

export function vec3(v: unknown, name: string, min: number, max: number): Vec3 {
  if (!Array.isArray(v) || v.length < 3) throw new Error(`Freiform: ${name} muss [x, y, z] sein.`);
  return [num(v[0], name, 0, min, max), num(v[1], name, 0, min, max), num(v[2], name, 0, min, max)];
}

export function bool(v: unknown): boolean | undefined {
  return v === undefined || v === null ? undefined : !!v;
}
