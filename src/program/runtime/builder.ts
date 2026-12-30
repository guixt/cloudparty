/**
 * Bauherr eines Programmlaufs: verschachtelte Bezugssysteme, Grundformen, Freiformen, Gruppen, Bewegung, Zufall und
 * belegte Flächen. Sammelt Objekte mit festen Schlüsseln (Gruppenpfad, Name, Nummer), damit ein neuer Lauf dieselben
 * Objekte wiederfindet. Rein: kein Store, keine Szene, keine Uhr.
 */
import { FREEFORM_REF, sanitizeFreeformState, type FreeformShape } from '../../../shared/freeform';
import { PARAM_NAME, PROGRAM_LIMITS, clampParam, hashText, normalizeParam, objectId, type ParamValue, type ProgramParam } from '../../../shared/program';
import { pointInPolygon, type SiteLevel, type SiteOpening, type SiteZone } from '../../../shared/site';
import { MOTION_LIMITS, normalizeMotion } from '../../../shared/sound';
import type { Tour } from '../../../shared/tour';
import { MATERIAL_PATTERNS, MATERIAL_PRESETS, PREFAB_REFS, type EntitySpec, type MaterialSpec, type PhysicsMode, type Quat, type Vec3 } from '../../../shared/types';
import { beamTransform } from '../../ai/core/buildGeometry';
import { DEG, IDENTITY, eulerQuat, lineDistance, quatInv, quatMul, r4, r5, rngFrom, rotateVec, seedOf, yawQuat, type V2 } from './math';

/** Fehler im Programm des Nutzers (deutscher Text). */
export class ProgramError extends Error {
  override name = 'Fehler';
}
export const fail = (text: string): never => {
  throw new ProgramError(text);
};
export type Mat = string | MaterialSpec;
export interface Opts {
  /** Drehung um die Senkrechte in Grad. */
  rotY?: number;
  /** Drehung in Grad um [x, y, z]. */
  rot?: Vec3;
  /** false = kein Hindernis. */
  solid?: boolean;
  physics?: PhysicsMode;
  mass?: number;
  state?: Record<string, unknown>;
  script?: string;
  particles?: 'fire' | 'sparks' | 'smoke' | 'confetti';
}
export interface GroupOpts {
  at?: number[];
  rotY?: number;
  scale?: number;
  /** Innere Gruppen gehen in dieser auf. */
  single?: boolean;
}
export interface MoveOpts {
  axis?: Vec3;
  angle?: number;
  spin?: number;
  pivot?: Vec3;
  slide?: Vec3;
  period?: number;
  phase?: number;
  path?: number[][];
  speed?: number;
  sound?: string;
  /** Nur Teile, deren Name damit beginnt. */
  only?: string;
}
interface Frame {
  p: Vec3;
  q: Quat;
  s: number;
}
interface GroupState {
  /** Schlüsselpfad für stabile ids. */
  key: string;
  id: string;
  name: string;
  single: boolean;
  counts: Map<string, number>;
  rng: () => number;
}
export interface ProgramResult {
  entities: EntitySpec[];
  /** Kurzschlüssel je Objekt, gleiche Reihenfolge. */
  keys: string[];
  params: ProgramParam[];
  log: string[];
  warnings: string[];
  site: { levels: SiteLevel[]; zones: SiteZone[]; openings: SiteOpening[] };
  tours: Tour[];
  environment: Record<string, unknown> | null;
  island: { radius?: number; depth?: number; seed?: number } | null;
}
export interface RunInput {
  program: string;
  source: string;
  values: Record<string, ParamValue>;
  seed: number;
  pos: Vec3;
  rotY: number;
}

const HEX = /^#[0-9a-fA-F]{6}$/;
const MAT_KEYS = ['color', 'emissive', 'metallic', 'roughness', 'alpha', 'textureUrl', 'preset', 'reflect', 'clearcoat', 'glass', 'ior', 'mirror', 'emissiveIntensity', 'pattern', 'patternColor', 'uvScale'];
const RANGES: Record<string, [number, number]> = { metallic: [0, 1], roughness: [0, 1], alpha: [0, 1], reflect: [0, 1], clearcoat: [0, 1], glass: [0, 1], ior: [1, 2.5], emissiveIntensity: [0, 5], uvScale: [0.1, 50] };

export function material(raw: unknown): MaterialSpec {
  if (typeof raw === 'string') {
    if (HEX.test(raw)) return { color: raw.toLowerCase(), roughness: 0.7 };
    const preset = MATERIAL_PRESETS.find((p) => p === raw.toLowerCase());
    if (preset) return { preset };
    return fail(`Material „${raw.slice(0, 40)}“ gibt es nicht. Farbe als '#rrggbb', Voreinstellung (${MATERIAL_PRESETS.join(', ')}) oder Objekt {color, roughness, …}.`);
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return fail("Material fehlt: Farbe '#rrggbb' oder Objekt {color, roughness, …} angeben.");
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (v === undefined) continue;
    if (!MAT_KEYS.includes(k)) fail(`Material: „${k}“ gibt es nicht. Möglich: ${MAT_KEYS.join(', ')}.`);
    if (RANGES[k]) {
      if (typeof v !== 'number' || !Number.isFinite(v)) fail(`Material: ${k} braucht eine Zahl.`);
      out[k] = Math.min(RANGES[k][1], Math.max(RANGES[k][0], v as number));
    } else if (k === 'color' || k === 'emissive' || k === 'patternColor') {
      if (typeof v !== 'string' || !HEX.test(v)) fail(`Material: ${k} braucht eine Farbe '#rrggbb'.`);
      out[k] = (v as string).toLowerCase();
    } else if (k === 'preset' && !MATERIAL_PRESETS.includes(v as never)) fail(`Material: preset „${String(v)}“ gibt es nicht (${MATERIAL_PRESETS.join(', ')}).`);
    else if (k === 'pattern' && !MATERIAL_PATTERNS.includes(v as never)) fail(`Material: pattern „${String(v)}“ gibt es nicht (${MATERIAL_PATTERNS.join(', ')}).`);
    else if (k === 'textureUrl' && !(typeof v === 'string' && /^(https:\/\/|data:image\/)/.test(v))) fail('Material: textureUrl muss mit https:// oder data:image/ beginnen.');
    else out[k] = v;
  }
  return out as MaterialSpec;
}

const finite = (v: unknown, what: string): number => (typeof v === 'number' && Number.isFinite(v) ? v : fail(`${what}: Zahl erwartet, bekommen: ${typeof v === 'number' ? 'keine gültige Zahl (NaN)' : v === undefined ? 'nichts' : typeof v}.`));
/** [x, z] oder [x, y, z] → [x, y, z]. */
export function place(v: unknown, what: string): Vec3 {
  if (!Array.isArray(v) || (v.length !== 2 && v.length !== 3)) return fail(`${what}: Ort als [x, z] oder [x, y, z] erwartet.`);
  const n = v.map((c) => finite(c, what));
  return n.length === 2 ? [n[0], 0, n[1]] : [n[0], n[1], n[2]];
}
export function size3(v: unknown, what: string): Vec3 {
  if (!Array.isArray(v) || v.length !== 3) return fail(`${what}: Größe als [Breite x, Höhe y, Tiefe z] erwartet.`);
  return v.map((c) => {
    const n = Math.abs(finite(c, what));
    return n < 0.001 ? 0.001 : n;
  }) as Vec3;
}
const label = (v: unknown): string => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 80) : fail('Jedes Teil braucht zuerst einen Namen, z. B. box("Sockel", [0, 0], [2, 1, 2], "#cccccc").'));

export class Builder {
  readonly entities: EntitySpec[] = [];
  readonly keys: string[] = [];
  readonly log: string[] = [];
  readonly warnings: string[] = [];
  readonly params: ProgramParam[] = [];
  readonly site: ProgramResult['site'] = { levels: [], zones: [], openings: [] };
  readonly tours: Tour[] = [];
  environment: Record<string, unknown> | null = null;
  island: ProgramResult['island'] = null;
  private readonly used = new Set<string>();
  private frame: Frame;
  private group: GroupState;
  private readonly taken: { test(p: V2, r: number): boolean }[] = [];

  constructor(readonly input: Omit<RunInput, 'source'>) {
    this.frame = { p: [...input.pos], q: yawQuat(input.rotY), s: 1 };
    this.group = { key: '', id: '', name: '', single: false, counts: new Map(), rng: rngFrom(seedOf('', input.seed)) };
  }

  // ---------------------------------------------------------------- Zufall und Stellschrauben

  random = (): number => this.group.rng();
  param(name: unknown, fallback: unknown, o: Record<string, unknown> = {}): ParamValue {
    if (typeof name !== 'string' || !PARAM_NAME.test(name)) return fail('param: Der Name besteht aus Buchstaben, Ziffern und _ (z. B. param("stockwerke", 2, {min: 1, max: 5})).');
    if (this.params.some((p) => p.name === name)) return fail(`param: „${name}“ ist doppelt.`);
    if (this.params.length >= PROGRAM_LIMITS.params) return fail(`param: höchstens ${PROGRAM_LIMITS.params} Stellschrauben.`);
    const type = Array.isArray(o.options) ? 'choice' : typeof fallback === 'number' ? 'number' : typeof fallback === 'boolean' ? 'boolean' : typeof fallback === 'string' && HEX.test(fallback) ? 'color' : 'text';
    const p = normalizeParam({ ...o, name, type, default: fallback });
    if (!p) return fail(`param „${name}“: Standardwert als Zahl, true/false, '#rrggbb' oder Text angeben.`);
    this.params.push(p);
    return name in this.input.values ? clampParam(p, this.input.values[name]) : p.default;
  }

  // ---------------------------------------------------------------- Bezugssysteme und Gruppen

  /** Punkt im aktuellen Bezugssystem → Welt. */
  world(p: Vec3): Vec3 {
    const d = rotateVec(this.frame.q, [p[0] * this.frame.s, p[1] * this.frame.s, p[2] * this.frame.s]);
    return [this.frame.p[0] + d[0], this.frame.p[1] + d[1], this.frame.p[2] + d[2]];
  }
  get yaw(): number {
    const d = rotateVec(this.frame.q, [0, 0, 1]);
    return Math.atan2(d[0], d[2]) / DEG;
  }
  get scale(): number {
    return this.frame.s;
  }
  at<T>(where: unknown, rotY: unknown, fn: () => T): T {
    const p = place(where, 'at');
    return this.within({ p: this.world(p), q: quatMul(this.frame.q, yawQuat(finite(rotY ?? 0, 'at: rotY'))), s: this.frame.s }, fn);
  }
  private within<T>(frame: Frame, fn: () => T): T {
    if (typeof fn !== 'function') return fail('Hier fehlt die Funktion, die die Teile baut: () => { … }.');
    const before = this.frame;
    this.frame = frame;
    try {
      return fn();
    } finally {
      this.frame = before;
    }
  }
  private count(name: string): number {
    const n = (this.group.counts.get(name) ?? 0) + 1;
    this.group.counts.set(name, n);
    return n;
  }
  inGroup(name: unknown, o: GroupOpts, fn: () => void): void {
    const title = label(name);
    const scale = o.scale === undefined ? 1 : finite(o.scale, `${title}: scale`);
    if (!(scale > 0)) fail(`${title}: scale muss größer als 0 sein.`);
    const p = o.at === undefined ? ([0, 0, 0] as Vec3) : place(o.at, `${title}: at`);
    const frame: Frame = { p: this.world(p), q: quatMul(this.frame.q, yawQuat(finite(o.rotY ?? 0, `${title}: rotY`))), s: this.frame.s * scale };
    const outer = this.group;
    const key = `${outer.key}/${title}#${this.count(`/${title}`)}`;
    this.group = { key, id: outer.single ? outer.id : `p_${this.input.program}_g${hashText(key)}`, name: outer.single ? outer.name : title, single: outer.single || o.single === true, counts: new Map(), rng: rngFrom(seedOf(key, this.input.seed)) };
    try {
      this.within(frame, fn);
    } finally {
      this.group = outer;
    }
  }

  // ---------------------------------------------------------------- Teile

  /** Legt ein Objekt an; `local` und `rot` gelten im aktuellen Bezugssystem. */
  add(ref: string, name: string, local: Vec3, rot: Quat, scale: Vec3, rest: Partial<EntitySpec>, o: Opts = {}): EntitySpec {
    if (this.entities.length >= PROGRAM_LIMITS.entities) fail(`Mehr als ${PROGRAM_LIMITS.entities} Objekte; das Programm baut zu viel (Schleife prüfen oder auf mehrere Programme verteilen).`);
    const pos = this.world(local);
    if (pos.some((c) => Math.abs(c) > PROGRAM_LIMITS.maxCoordinate)) fail(`„${name}“ liegt ausserhalb der Welt (${pos.map((c) => Math.round(c)).join(', ')}).`);
    const s = this.frame.s;
    const title = label(name);
    let key = hashText(`${this.group.key}|${title}#${this.count(title)}`);
    while (this.used.has(key)) key = hashText(`${key}+`);
    this.used.add(key);
    const physics = o.physics ?? (o.solid === false ? 'none' : (rest.physics?.mode ?? 'static'));
    if (!['none', 'static', 'dynamic', 'trigger'].includes(physics)) fail(`${title}: physics „${String(physics)}“ gibt es nicht (none, static, dynamic, trigger).`);
    if (o.script !== undefined && (typeof o.script !== 'string' || o.script.length > 30_000)) fail(`${title}: script muss Text sein (JavaScript, höchstens 30.000 Zeichen).`);
    const state = { ...rest.state, ...(o.state ?? {}) };
    const q = quatMul(this.frame.q, rot).map(r5) as Quat;
    const e: EntitySpec = {
      id: objectId(this.input.program, key),
      ref,
      name: title,
      transform: { pos: pos.map(r4) as Vec3, rot: q, scale: scale.map((c) => r4(c * s)) as Vec3 },
      ...(rest.material ? { material: rest.material } : {}),
      physics: { mode: physics, ...(physics === 'dynamic' ? { mass: o.mass === undefined ? 1 : Math.min(100_000, Math.max(0.01, finite(o.mass, `${title}: mass`))) } : {}) },
      ...(Object.keys(state).length > 0 ? { state } : {}),
      ...(rest.media ? { media: rest.media } : {}),
      ...(rest.modelUrl ? { modelUrl: rest.modelUrl } : {}),
      ...(o.particles ? { particles: { preset: o.particles, enabled: true } } : {}),
      ...(o.script?.trim() ? { script: { source: o.script, enabled: true } } : {}),
      ...(this.group.id ? { group: this.group.id, groupName: this.group.name } : {}),
    };
    this.entities.push(e);
    this.keys.push(key);
    return e;
  }
  rotOf(o: Opts, what: string): Quat {
    if (o.rot !== undefined) {
      if (!Array.isArray(o.rot) || o.rot.length !== 3) return fail(`${what}: rot als [x, y, z] in Grad angeben.`);
      return eulerQuat(o.rot.map((c) => finite(c, `${what}: rot`)) as Vec3);
    }
    return o.rotY === undefined ? IDENTITY : yawQuat(finite(o.rotY, `${what}: rotY`));
  }
  /** Grundform, deren Unterseite mittig auf `at` steht (auch gedreht: um diesen Punkt). */
  solid(kind: 'box' | 'cylinder' | 'cone' | 'sphere', name: unknown, at: unknown, size: unknown, mat: unknown, o: Opts = {}): EntitySpec {
    const title = label(name);
    const p = place(at, title);
    const s = size3(size, title);
    const q = this.rotOf(o, title);
    const lift = rotateVec(q, [0, s[1] / 2, 0]);
    return this.add(`EntitySpec.${kind}`, title, [p[0] + lift[0], p[1] + lift[1], p[2] + lift[2]], q, s, { material: material(mat) }, o);
  }
  /** Stab von a nach b; rund oder als Balken. */
  stick(kind: 'box' | 'cylinder', name: unknown, a: unknown, b: unknown, thick: unknown, mat: unknown, o: Opts = {}): EntitySpec {
    const title = label(name);
    const [p, q] = [place(a, `${title}: Anfang`), place(b, `${title}: Ende`)];
    const t = Array.isArray(thick) ? thick.map((c) => finite(c, `${title}: Dicke`)) : [finite(thick, `${title}: Dicke`), finite(thick, `${title}: Dicke`)];
    const beam = beamTransform(p, q, t[0]);
    return this.add(`EntitySpec.${kind}`, title, beam.center, beam.rot, [Math.max(0.001, t[0]), Math.max(0.001, beam.length), Math.max(0.001, t[1])], { material: material(mat) }, { solid: false, ...o });
  }
  free(name: unknown, at: unknown, shape: FreeformShape, mat: unknown, o: Opts = {}): EntitySpec {
    const title = label(name);
    let state: Record<string, unknown>;
    try {
      state = sanitizeFreeformState(shape) as unknown as Record<string, unknown>;
    } catch (error) {
      return fail(`${title}: ${error instanceof Error ? error.message : 'ungültige Form'}`);
    }
    return this.add(FREEFORM_REF, title, place(at, title), this.rotOf(o, title), [1, 1, 1], { material: material(mat), state }, o);
  }
  prefab(ref: unknown, name: unknown, at: unknown, o: Opts & { material?: Mat; scale?: Vec3; media?: EntitySpec['media']; modelUrl?: string } = {}): EntitySpec {
    const full = String(ref).startsWith('EntitySpec.') ? String(ref) : `EntitySpec.${String(ref)}`;
    if (!PREFAB_REFS.includes(full as never)) fail(`Baustein „${String(ref).slice(0, 40)}“ gibt es nicht. Möglich: ${PREFAB_REFS.map((r) => r.slice(11)).join(', ')}.`);
    const title = label(name);
    return this.add(full, title, place(at, title), this.rotOf(o, title), o.scale ? size3(o.scale, title) : [1, 1, 1], { ...(o.material !== undefined ? { material: material(o.material) } : {}), ...(o.media ? { media: o.media } : {}), ...(o.modelUrl ? { modelUrl: o.modelUrl } : {}) }, o);
  }

  // ---------------------------------------------------------------- Bewegung

  /** Bewegt alles, was `fn` baut, als ein Stück: Achse, Drehpunkt und Weg im aktuellen Bezugssystem. */
  move(m: MoveOpts, fn: () => void): void {
    if (typeof m !== 'object' || m === null) fail('move: zuerst die Bewegung, z. B. move({axis: [0, 0, 1], angle: 20, period: 3}, () => { … }).');
    // Ohne Achse dreht und schwingt es um die Hochachse
    const turnAxis: Vec3 | undefined = m.axis ? place(m.axis, 'move: axis') : m.spin !== undefined || m.angle !== undefined ? [0, 1, 0] : undefined;
    const from = this.entities.length;
    const f = this.frame;
    fn();
    const path = m.path?.map((p) => this.world(place(p, 'move: path')).map(r4) as Vec3);
    if (path && path.length > MOTION_LIMITS.path) fail(`move: Der Weg hat ${path.length} Punkte, höchstens ${MOTION_LIMITS.path}.`);
    const pivot = this.world(m.pivot ? place(m.pivot, 'move: pivot') : [0, 0, 0]);
    let parts = 0;
    for (const e of this.entities.slice(from)) {
      if (m.only && !e.name?.startsWith(m.only)) continue;
      const back = quatInv(e.transform.rot);
      const local = (v: Vec3) => rotateVec(back, rotateVec(f.q, v)).map(r5) as Vec3;
      const old = (e.state?.motion ?? {}) as Record<string, unknown>;
      const t = e.transform.pos;
      const motion = {
        ...old,
        ...(turnAxis ? { axis: local(turnAxis), ...(m.angle !== undefined ? { angle: m.angle } : {}), ...(m.spin !== undefined ? { spin: m.spin } : {}), pivot: rotateVec(back, [pivot[0] - t[0], pivot[1] - t[1], pivot[2] - t[2]]).map(r4) } : {}),
        ...(m.slide ? { slide: local(place(m.slide, 'move: slide').map((c) => c * f.s) as Vec3) } : {}),
        ...(path ? { path, speed: m.speed ?? 1.2 } : {}),
        ...(m.period !== undefined && !(path && old.period) ? { period: m.period } : {}),
        ...(m.phase !== undefined && !(path && old.phase !== undefined) ? { phase: m.phase } : {}),
        ...(m.sound ? { sound: m.sound } : {}),
      };
      const clean = normalizeMotion(motion);
      if (!clean) fail('move: Es fehlt, wie sich etwas bewegt: axis mit angle oder spin, slide oder path (mindestens 3 Punkte).');
      e.state = { ...e.state, motion: clean };
      // Bewegte Teile sind kein Hindernis, das an seinem alten Platz stehen bleibt.
      if (path && e.physics) e.physics = { mode: 'none' };
      parts++;
    }
    if (parts === 0) this.warn('move: nichts zu bewegen (die Funktion baut keine passenden Teile).');
  }

  // ---------------------------------------------------------------- Belegte Flächen

  /** Prüfung in Weltkoordinaten, Eingaben im aktuellen Bezugssystem. */
  private flat(p: V2): V2 {
    const w = this.world([p[0], 0, p[1]]);
    return [w[0], w[2]];
  }
  reserveCircle(x: number, z: number, r: number): void {
    const c = this.flat([x, z]);
    const q = r * this.frame.s;
    this.taken.push({ test: (p, d) => Math.hypot(p[0] - c[0], p[1] - c[1]) < q + d });
  }
  reserveLine(line: V2[], width: number, closed = false): void {
    const pts = line.map((p) => this.flat(p));
    const half = (width / 2) * this.frame.s;
    this.taken.push({ test: (p, d) => lineDistance(p, pts, closed) < half + d });
  }
  reservePolygon(poly: V2[]): void {
    const pts = poly.map((p) => this.flat(p));
    this.taken.push({ test: (p, d) => pointInPolygon(p, pts) || lineDistance(p, pts, true) < d });
  }
  isFree(x: number, z: number, r: number): boolean {
    const p = this.flat([x, z]);
    const d = r * this.frame.s;
    return !this.taken.some((t) => t.test(p, d));
  }

  warn(text: string): void {
    if (this.warnings.length < 40 && !this.warnings.includes(text)) this.warnings.push(text);
  }
  result(): ProgramResult {
    return { entities: this.entities, keys: this.keys, params: this.params, log: this.log, warnings: this.warnings, site: this.site, tours: this.tours, environment: this.environment, island: this.island };
  }
}
