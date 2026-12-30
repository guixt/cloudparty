/**
 * Bauprogramme: kurze JavaScript-Programme, die einen ganzen Bau (Haus, Park, Platz) auf einmal beschreiben.
 * Gespeichert in `world.extensions['cloudparty.programs']`; ausgeführt im Worker (src/program), Ergebnis sind
 * gewöhnliche Objekte. Doku: docs/bauprogramm.md. Reine Daten und Funktionen, ohne Browser.
 */
import type { Vec3 } from './types';

export const PROGRAMS_EXTENSION_KEY = 'cloudparty.programs';
export const PROGRAM_LIMITS = {
  programs: 40,
  /** Zeichen Quelltext. */
  source: 120_000,
  name: 60,
  params: 40,
  options: 24,
  /** Objekte je Programm (der Server nimmt 20.000 je Insel). */
  entities: 12_000,
  /** Rechenzeit im Worker (ms). */
  timeMs: 25_000,
  log: 100,
  text: 200,
  maxCoordinate: 1000,
} as const;

export const PARAM_TYPES = ['number', 'boolean', 'color', 'choice', 'text'] as const;
export type ParamType = (typeof PARAM_TYPES)[number];
export type ParamValue = number | boolean | string;

/** Stellschraube eines Programms; entsteht beim Lauf aus `param(name, standard, {…})`. */
export interface ProgramParam {
  name: string;
  label: string;
  type: ParamType;
  default: ParamValue;
  min?: number;
  max?: number;
  step?: number;
  options?: string[];
}

/** Was der letzte Lauf angelegt hat. */
export interface ProgramRun {
  at: number;
  /** `<Schlüssel>:<Prüfsumme>` je Objekt, durch Leerzeichen getrennt. Die id ist `p_<Programm>_<Schlüssel>`. */
  objects: string;
  /** ids der Geschosse, Zonen und Öffnungen im Bauplan. */
  site?: string[];
  /** ids der Kamerafahrten. */
  tours?: string[];
  /** Prüfsumme der gesetzten Umgebung: Ein Neulauf setzt sie nur, wenn das Programm sie geändert hat. */
  world?: string;
}

export interface ProgramSpec {
  id: string;
  name: string;
  source: string;
  params: ProgramParam[];
  /** Vom Standard abweichende Werte. */
  values: Record<string, ParamValue>;
  seed: number;
  /** Lage des Programm-Ursprungs in der Welt. */
  pos: Vec3;
  rotY: number;
  run?: ProgramRun;
}

const L = PROGRAM_LIMITS;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) : '');
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const COLOR = /^#[0-9a-fA-F]{6}$/;
export const PROGRAM_ID = /^[a-z0-9]{1,24}$/;
export const PARAM_NAME = /^[\p{L}_][\p{L}0-9_]{0,39}$/u;

/** Bringt einen Wert in die Grenzen seines Parameters; Unbrauchbares ergibt den Standard. */
export function clampParam(p: ProgramParam, value: unknown): ParamValue {
  if (p.type === 'boolean') return typeof value === 'boolean' ? value : p.default;
  if (p.type === 'number') {
    if (!fin(value)) return p.default;
    const v = Math.min(p.max ?? Infinity, Math.max(p.min ?? -Infinity, value));
    return p.step ? Math.round(Math.round((v - (p.min ?? 0)) / p.step) * p.step * 1e6 + (p.min ?? 0) * 1e6) / 1e6 : v;
  }
  if (typeof value !== 'string') return p.default;
  if (p.type === 'color') return COLOR.test(value) ? value.toLowerCase() : p.default;
  if (p.type === 'choice') return p.options?.includes(value) ? value : p.default;
  return value.slice(0, L.text);
}

export function normalizeParam(raw: unknown): ProgramParam | null {
  if (!isObj(raw) || typeof raw.name !== 'string' || !PARAM_NAME.test(raw.name)) return null;
  const type = PARAM_TYPES.find((t) => t === raw.type);
  const d = raw.default;
  if (!type || !(typeof d === 'number' ? fin(d) : typeof d === 'boolean' || typeof d === 'string')) return null;
  const options = Array.isArray(raw.options) ? raw.options.filter((o): o is string => typeof o === 'string').map((o) => o.slice(0, 60)).slice(0, L.options) : undefined;
  if (type === 'choice' && !options?.length) return null;
  return { name: raw.name, label: text(raw.label, 60) || raw.name, type, default: d as ParamValue, ...(fin(raw.min) ? { min: raw.min } : {}), ...(fin(raw.max) ? { max: raw.max } : {}), ...(fin(raw.step) && raw.step > 0 ? { step: raw.step } : {}), ...(type === 'choice' ? { options } : {}) };
}

const ids = (v: unknown): string[] | undefined => {
  const list = Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.length <= 80).slice(0, 400) : [];
  return list.length > 0 ? list : undefined;
};

/** Liest beliebige Daten (Weltdatei) als gültige Programmliste; Unbrauchbares fällt still weg. */
export function normalizePrograms(raw: unknown): ProgramSpec[] {
  const list = isObj(raw) && Array.isArray(raw.programs) ? raw.programs : [];
  const seen = new Set<string>();
  return list.slice(0, L.programs).flatMap((p): ProgramSpec[] => {
    if (!isObj(p) || typeof p.id !== 'string' || !PROGRAM_ID.test(p.id) || seen.has(p.id) || typeof p.source !== 'string' || p.source.length > L.source) return [];
    seen.add(p.id);
    const params = (Array.isArray(p.params) ? p.params : []).slice(0, L.params).flatMap((q) => normalizeParam(q) ?? []);
    const values: Record<string, ParamValue> = {};
    if (isObj(p.values)) for (const [k, v] of Object.entries(p.values).slice(0, L.params)) if (PARAM_NAME.test(k) && (typeof v === 'boolean' || typeof v === 'string' || fin(v))) values[k] = typeof v === 'string' ? v.slice(0, L.text) : v;
    const at = Array.isArray(p.pos) && p.pos.length === 3 && p.pos.every(fin) ? (p.pos.map((n: number) => Math.max(-L.maxCoordinate, Math.min(L.maxCoordinate, n))) as Vec3) : ([0, 0, 0] as Vec3);
    const r = p.run;
    const site = isObj(r) ? ids(r.site) : undefined;
    const tours = isObj(r) ? ids(r.tours) : undefined;
    const run: ProgramRun | undefined = isObj(r) && typeof r.objects === 'string' && r.objects.length < L.entities * 24 ? { at: fin(r.at) ? r.at : 0, objects: r.objects, ...(site ? { site } : {}), ...(tours ? { tours } : {}), ...(typeof r.world === 'string' ? { world: r.world.slice(0, 40) } : {}) } : undefined;
    return [{ id: p.id, name: text(p.name, L.name) || p.id, source: p.source, params, values, seed: fin(p.seed) ? Math.trunc(p.seed) : 1, pos: at, rotY: fin(p.rotY) ? p.rotY % 360 : 0, ...(run ? { run } : {}) }];
  });
}

/** 64-Bit-Prüfsumme als kurzer Text (zwei FNV-Läufe). */
export function hashText(s: string): string {
  let a = 2166136261;
  let b = 3141592653;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    a = Math.imul(a ^ c, 16777619);
    b = Math.imul(b ^ (c + i), 16777619) + 0x9e37;
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}
/** Urheber (`meta.by`) der Objekte eines Programms. */
export const programAuthor = (id: string): string => `programm:${id}`;
export const objectId = (program: string, key: string): string => `p_${program}_${key}`;
/** Schlüssel → Prüfsumme der Objekte des letzten Laufs. */
export function parseObjects(run: ProgramRun | undefined): Map<string, string> {
  return new Map((run?.objects ?? '').split(' ').flatMap((s) => { const i = s.indexOf(':'); return i > 0 ? [[s.slice(0, i), s.slice(i + 1)] as const] : []; }));
}
