/** Alles, was ein Bauprogramm aufrufen kann: Grundfunktionen, Bauteile, Möbel, Haus, Umgebung, Kamerafahrt. */
import { PROGRAM_LIMITS } from '../../../shared/program';
import { normalizeTours, TOUR_LIMITS } from '../../../shared/tour';
import { LOOK_IDS, WEATHER_KINDS, type Vec3 } from '../../../shared/types';
import { createBasics } from './basics';
import { Builder, fail, place } from './builder';
import { createHouse } from './house';
import { createParts } from './parts';
import { createPieces } from './pieces';

const SKY = ['clear', 'dusk', 'night', 'custom'];
interface EnvInput { sky?: string; skyColor?: string; sun?: [number, number]; light?: number; warmth?: number; sea?: 'clouds' | 'water'; seaColor?: string; waves?: number; look?: string; weather?: string; grass?: boolean }

function show(v: unknown): string {
  if (typeof v === 'string') return v;
  try {
    return JSON.stringify(v, (_k, x) => (typeof x === 'number' ? Math.round(x * 1000) / 1000 : typeof x === 'function' ? '[Funktion]' : x)) ?? String(v);
  } catch {
    return String(v);
  }
}

export function createApi(b: Builder): Record<string, unknown> {
  const g = createBasics(b);
  const pieces = createPieces(b);
  const parts = createParts(b, g, pieces);
  const house = createHouse(b, g, pieces);
  const log = (...args: unknown[]): void => { if (b.log.length < PROGRAM_LIMITS.log) b.log.push(args.map(show).join(' ').slice(0, 400)); };
  const environment = (e: EnvInput): void => {
    const known = ['sky', 'skyColor', 'sun', 'light', 'warmth', 'sea', 'seaColor', 'waves', 'look', 'weather', 'grass'];
    for (const k of Object.keys(e ?? {})) if (!known.includes(k)) fail(`environment: „${k}“ gibt es nicht. Möglich: ${known.join(', ')}.`);
    if (e.sky !== undefined && !SKY.includes(e.sky)) fail(`environment: sky „${e.sky}“ gibt es nicht (${SKY.join(', ')}).`);
    if (e.weather !== undefined && !WEATHER_KINDS.includes(e.weather as never)) fail(`environment: weather „${e.weather}“ gibt es nicht (${WEATHER_KINDS.join(', ')}).`);
    if (e.look !== undefined && !LOOK_IDS.includes(e.look as never)) fail(`environment: look „${e.look}“ gibt es nicht (${LOOK_IDS.join(', ')}).`);
    if (e.sun !== undefined && !(Array.isArray(e.sun) && e.sun.length === 2)) fail('environment: sun als [Himmelsrichtung, Höhe] in Grad angeben.');
    b.environment = {
      ...b.environment,
      ...(e.sky ? { sky_preset: e.sky } : {}), ...(e.skyColor ? { sky_color: e.skyColor } : {}), ...(e.sun ? { sun_azimuth_degrees: e.sun[0], sun_elevation_degrees: e.sun[1] } : {}), ...(e.light !== undefined ? { light_intensity: e.light } : {}), ...(e.warmth !== undefined ? { light_temperature_k: e.warmth } : {}),
      ...(e.sea ? { sea_mode: e.sea } : {}), ...(e.seaColor ? { sea_color: e.seaColor } : {}), ...(e.waves !== undefined ? { sea_waves: e.waves } : {}), ...(e.look ? { look: e.look } : {}), ...(e.weather ? { weather: e.weather } : {}), ...(e.grass !== undefined ? { grass: e.grass } : {}),
    };
  };
  const island = (o: { radius?: number; depth?: number; seed?: number }): void => {
    const n = (v: unknown, lo: number, hi: number, what: string) => (typeof v === 'number' && v >= lo && v <= hi ? v : fail(`island: ${what} zwischen ${lo} und ${hi} angeben.`));
    b.island = { ...b.island, ...(o.radius !== undefined ? { radius: n(o.radius, 10, 150, 'radius') } : {}), ...(o.depth !== undefined ? { depth: n(o.depth, 4, 80, 'depth') } : {}), ...(o.seed !== undefined ? { seed: Math.trunc(n(o.seed, 0, 1e9, 'seed')) } : {}) };
  };
  /** Kamerafahrt: Stationen {pos, target, seconds?, hold?, cut?, fov?, name?} im aktuellen Bezugssystem. */
  const tour = (name: string, stops: { pos: number[]; target: number[] }[], o: { curve?: 'soft' | 'tight' } = {}): void => {
    if (!Array.isArray(stops) || stops.length < 2) fail('tour: mindestens 2 Stationen {pos: [x, y, z], target: [x, y, z], seconds}.');
    if (stops.length > TOUR_LIMITS.stops) fail(`tour: höchstens ${TOUR_LIMITS.stops} Stationen.`);
    const w = (p: unknown, i: number, k: string): Vec3 => b.world(place(p, `tour „${name}“, Station ${i + 1}: ${k}`));
    const id = `${b.input.program}_t${b.tours.length + 1}`;
    const [clean] = normalizeTours({ tours: [{ id, name, curve: o.curve, stops: stops.map((s, i) => ({ ...s, pos: w(s?.pos, i, 'pos'), target: w(s?.target, i, 'target') })) }] });
    if (!clean || clean.stops.length !== stops.length) return fail(`tour „${name}“: Eine Station ist ungültig (pos und target müssen verschieden sein).`);
    b.tours.push(clean);
  };
  return {
    ...g, ...parts, furniture: pieces.furniture, house, log, environment, island, tour,
    param: (name: string, fallback: unknown, o?: Record<string, unknown>) => b.param(name, fallback, o),
    warn: (text: string) => b.warn(String(text).slice(0, 300)),
    seed: b.input.seed,
    console: { log, info: log, warn: log, error: log },
  };
}
/** Namen aller Funktionen (für Prüfung, Hilfe und Editor-Vorschläge). */
export const API_NAMES: readonly string[] = Object.keys(createApi(new Builder({ program: 'x', values: {}, seed: 1, pos: [0, 0, 0], rotY: 0 })));
