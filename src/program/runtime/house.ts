/**
 * Hausbau: aus Räumen (Rechtecke im Raster) und Türen entstehen Wände, Decken, Fenster, Türen, Treppen, Dach,
 * Möblierung und Bauplan. Räume stoßen auf Wandachsen aneinander; innen bleibt je Seite `INNER` Putz stehen, außen kommt
 * die Schale `SHELL` dazu. Bezugssystem: vorn = +z, rechts = +x, Boden des Grundstücks y = 0.
 */
import type { SiteDoor, SiteWindow } from '../../../shared/site';
import type { MaterialSpec, Vec3 } from '../../../shared/types';
import { LAYOUT_STYLES, planLayout, templateName, type Obstacle, type TemplateName } from '../../site/templates';
import type { LayoutStyle } from '../../site/templates/types';
import type { Basics } from './basics';
import { fail, material, place, type Builder, type Mat } from './builder';
import { DEG, seedOf, shadeColor, type V2 } from './math';
import type { PieceApi } from './pieces';

const INNER = 0.06;
const SHELL = 0.24;
/** Deckenstärke von Unterkante bis zum fertigen Boden darüber. */
const SLAB = 0.3;
const COVER = 0.02;
const E = 1e-6;

export const SIDES = ['vorn', 'hinten', 'links', 'rechts'] as const;
export type Side = (typeof SIDES)[number];
const OUT: Record<Side, { yaw: number; sgn: 1 | -1; along: 0 | 1 }> = { vorn: { yaw: 0, sgn: 1, along: 0 }, hinten: { yaw: 180, sgn: -1, along: 0 }, rechts: { yaw: 90, sgn: -1, along: 1 }, links: { yaw: -90, sgn: 1, along: 1 } };
const OPPOSITE: Record<Side, Side> = { vorn: 'hinten', hinten: 'vorn', links: 'rechts', rechts: 'links' };

export const DOOR_KINDS = ['tuer', 'offen', 'glas', 'doppel', 'tor', 'haustuer'] as const;
type DoorKind = (typeof DOOR_KINDS)[number];
export interface DoorSpec {
  kind?: DoorKind;
  width?: number;
  height?: number;
  side?: Side;
  /** Lage auf der gemeinsamen Wand, 0 bis 1. */
  at?: number;
}
export interface WindowSpec {
  side: Side;
  at?: number;
  width?: number;
  sill?: number;
  height?: number;
}
export interface RoomSpec {
  name: string;
  /** Nutzung, bestimmt Möbel, Boden und Fenster. */
  use?: string;
  /** [x0, z0, x1, z1] auf den Wandachsen. */
  rect: [number, number, number, number];
  /** Ohne Wände: Terrasse oder Balkon. */
  open?: boolean;
  /** Pergola über einer offenen Fläche. */
  roof?: boolean;
  wall?: Mat;
  floor?: string | MaterialSpec;
  windows?: 'auto' | 'keine' | 'gross' | number | WindowSpec[];
  furnish?: boolean;
  style?: LayoutStyle;
  accent?: string;
  beds?: 'double' | 'twin' | 'single';
  bath?: 'shower' | 'tub';
  max?: number;
  curtains?: boolean;
}
export interface StairSpec {
  /** Raum unten, in dem die Treppe steht. */
  room: string;
  kind?: 'gerade' | 'podest';
  width?: number;
  /** Ecke bzw. Lage: Mitte des Antritts [x, z] und Laufrichtung in Grad; ohne Angabe sucht das Haus einen Platz. */
  at?: V2;
  rotY?: number;
}
export interface LevelSpec {
  name?: string;
  /** Lichte Raumhöhe. */
  height?: number;
  rooms: RoomSpec[];
  /** [Raum, Raum | 'aussen', Angaben?] */
  doors?: [string, string, DoorSpec?][];
  /** Treppe von diesem Geschoss in das nächste. */
  stairs?: StairSpec;
  facade?: Mat;
}
export interface HouseSpec {
  name?: string;
  at?: number[];
  rotY?: number;
  levels: LevelSpec[];
  /** Höhe des Erdgeschossbodens über dem Grundstück. */
  base?: number;
  facade?: Mat;
  plinth?: Mat;
  frames?: string;
  door?: string;
  wall?: Mat;
  roof?: 'sattel' | 'walm' | 'pult' | 'flach';
  roofColor?: string;
  pitch?: number;
  furnish?: boolean;
  style?: LayoutStyle;
  accent?: string;
  curtains?: boolean;
  chimney?: boolean;
  /** Klappläden in dieser Farbe neben den Fenstern. */
  shutters?: string;
  /** Farbe der Fensterfaschen und des Bands zwischen den Geschossen; false = ohne. */
  trim?: string | false;
}
/** Alle erlaubten Angaben; der Typ hält die Listen vollständig. Ein Tippfehler bliebe sonst stumm. */
const keys = <T>(o: Record<keyof T, 1>): string[] => Object.keys(o);
const KEYS = {
  house: keys<HouseSpec>({ name: 1, at: 1, rotY: 1, levels: 1, base: 1, facade: 1, plinth: 1, frames: 1, door: 1, wall: 1, roof: 1, roofColor: 1, pitch: 1, furnish: 1, style: 1, accent: 1, curtains: 1, chimney: 1, shutters: 1, trim: 1 }),
  level: keys<LevelSpec>({ name: 1, height: 1, rooms: 1, doors: 1, stairs: 1, facade: 1 }),
  room: keys<RoomSpec>({ name: 1, use: 1, rect: 1, open: 1, roof: 1, wall: 1, floor: 1, windows: 1, furnish: 1, style: 1, accent: 1, beds: 1, bath: 1, max: 1, curtains: 1 }),
  stairs: keys<StairSpec>({ room: 1, kind: 1, width: 1, at: 1, rotY: 1 }),
  door: keys<DoorSpec>({ kind: 1, side: 1, at: 1, width: 1, height: 1 }),
};
type Rect4 = [number, number, number, number];
interface Room extends RoomSpec {
  key: string;
  r: Rect4;
  template?: TemplateName;
}
interface Opening {
  side: Side;
  /** Lage der Wandachse und Bereich darauf (Grundriss). */
  line: number;
  a: number;
  b: number;
  y0: number;
  y1: number;
}
interface Door extends Opening {
  kind: DoorKind;
  rooms: [Room, Room | null];
}
interface Window extends Opening {
  room: Room;
}
interface Stair {
  room: Room;
  kind: 'gerade' | 'podest';
  /** Mitte des Antritts, Laufrichtung. */
  at: V2;
  yaw: number;
  width: number;
  count: number;
  rise: number;
  foot: Rect4;
  /** Öffnung in der Decke. */
  hole: Rect4;
  /** Freizuhaltende Fläche oben am Austritt. */
  exit: Rect4;
  /** Offene Kante der Deckenöffnung (Austritt). */
  exitSide: Side;
  exitSpan: [number, number];
}
interface Level {
  spec: LevelSpec;
  name: string;
  y: number;
  height: number;
  rooms: Room[];
  doors: Door[];
  windows: Window[];
  stair: Stair | null;
}

const overlap = (a: Rect4, b: Rect4, grow = 0): boolean => a[0] < b[2] + grow - E && b[0] < a[2] + grow - E && a[1] < b[3] + grow - E && b[1] < a[3] + grow - E;
const within = (a: Rect4, b: Rect4): boolean => a[0] >= b[0] - 1e-3 && a[1] >= b[1] - 1e-3 && a[2] <= b[2] + 1e-3 && a[3] <= b[3] + 1e-3;
const inside = (r: Rect4, x: number, z: number): boolean => x > r[0] && x < r[2] && z > r[1] && z < r[3];
const lineOf = (r: Rect4, s: Side): number => (s === 'vorn' ? r[3] : s === 'hinten' ? r[1] : s === 'links' ? r[0] : r[2]);
const spanOf = (r: Rect4, s: Side): V2 => (OUT[s].along === 0 ? [r[0], r[2]] : [r[1], r[3]]);
const outward = (s: Side): V2 => (s === 'vorn' ? [0, 1] : s === 'hinten' ? [0, -1] : s === 'links' ? [-1, 0] : [1, 0]);
const onLine = (s: Side, line: number, t: number, out = 0): V2 => {
  const n = outward(s);
  return OUT[s].along === 0 ? [t, line + n[1] * out] : [line + n[0] * out, t];
};
const inset = (r: Rect4, d: number): Rect4 => [r[0] + d, r[1] + d, r[2] - d, r[3] - d];
const uniq = (v: number[]): number[] => [...new Set(v.map((n) => Math.round(n * 1000) / 1000))].sort((a, b) => a - b);

/** Zerlegt eine Fläche in möglichst große Rechtecke entlang der gegebenen Achsen. */
export function decompose(xs: number[], zs: number[], filled: (x: number, z: number) => boolean): Rect4[] {
  const [X, Z] = [uniq(xs), uniq(zs)];
  const cell = Z.slice(1).map((_, k) => X.slice(1).map((_, i) => filled((X[i] + X[i + 1]) / 2, (Z[k] + Z[k + 1]) / 2)));
  const out: Rect4[] = [];
  for (let k = 0; k < cell.length; k++)
    for (let i = 0; i < cell[k].length; i++) {
      if (!cell[k][i]) continue;
      let i1 = i;
      while (cell[k][i1 + 1]) i1++;
      let k1 = k;
      while (k1 + 1 < cell.length && cell[k1 + 1].slice(i, i1 + 1).every(Boolean)) k1++;
      for (let q = k; q <= k1; q++) for (let p = i; p <= i1; p++) cell[q][p] = false;
      out.push([X[i], Z[k], X[i1 + 1], Z[k1 + 1]]);
    }
  return out;
}

const m = (color: string, o: Partial<MaterialSpec> = {}): MaterialSpec => ({ color, roughness: 0.85, ...o });
export const FLOORS: Record<string, MaterialSpec> = {
  eiche: m('#b8936a', { roughness: 0.5, pattern: 'holz', patternColor: '#a27d55', uvScale: 1 }),
  nussbaum: m('#8a5f40', { roughness: 0.45, pattern: 'holz', patternColor: '#765036', uvScale: 1 }),
  fliesen: m('#cdc8bb', { roughness: 0.25, pattern: 'karo', patternColor: '#bfb9aa', uvScale: 0.8 }),
  stein: m('#c4baa9', { roughness: 0.35, pattern: 'karo', patternColor: '#b9ae9c', uvScale: 0.8 }),
  teppich: m('#cdbfae', { roughness: 1 }),
  beton: m('#a9a8a4', { roughness: 0.7 }),
  holzdeck: m('#a87d55', { roughness: 0.75, pattern: 'holz', patternColor: '#94693f', uvScale: 1 }),
};
const FLOOR_BY: Partial<Record<TemplateName, string>> = { bad: 'fliesen', kueche: 'fliesen', hauswirtschaft: 'fliesen', garage: 'beton', terrasse: 'holzdeck', flur: 'stein', heimkino: 'teppich', bibliothek: 'nussbaum', kinderzimmer: 'eiche', fitness: 'beton' };
const WALL_BY: Partial<Record<TemplateName, string>> = { schlafzimmer: '#c3cdc4', kinderzimmer: '#e6d3a6', bad: '#bcd3d4', kueche: '#ddd3bf', wohnzimmer: '#dccfb8', esszimmer: '#d0b795', bibliothek: '#8fa08c', heimkino: '#4a4550', buero: '#c4cdd0', musikzimmer: '#d3b89c', fitness: '#cfcfca', garage: '#c8c8c4', flur: '#e0d8c8', ankleide: '#d8c3b8', hauswirtschaft: '#d5d9d3' };
/** Fenster je Nutzung: Breite, Brüstung, Höhe, höchstens je Seite. */
const WINDOW_BY: Partial<Record<TemplateName, [number, number, number, number] | null>> = {
  bad: [0.8, 1.35, 0.75, 1], kueche: [1.6, 1.05, 1.15, 2], wohnzimmer: [1.9, 0.08, 2.25, 3], esszimmer: [1.7, 0.08, 2.25, 2], bibliothek: [1.2, 0.6, 1.7, 2], flur: [0.9, 0.9, 1.35, 1], garage: [1.2, 1.7, 0.6, 2],
  hauswirtschaft: [0.8, 1.35, 0.75, 1], ankleide: [0.7, 1.4, 0.7, 1], heimkino: null, fitness: [1.7, 0.5, 1.8, 2], musikzimmer: [1.5, 0.5, 1.8, 2],
};
const trimMat = (spec: HouseSpec): MaterialSpec => m(typeof spec.trim === 'string' ? spec.trim : '#f7f3ea');
const GLASS: MaterialSpec = { color: '#cfe2e8', alpha: 0.28, roughness: 0.04, reflect: 0.3 };
const DOOR_SCRIPT = `let offen = false;
let zu = null;
function onClick() {
  if (!zu) zu = self.getRotation();
  offen = !offen;
  self.rotateTo(zu.x, zu.y + (offen ? -95 : 0), zu.z, 0.9);
  world.playSound('click');
}`;

/** Skripte der Bauteile selbst; alle anderen stammen aus dem Programm und werden dem Nutzer gezeigt. */
export const BUILTIN_SCRIPTS: readonly string[] = [DOOR_SCRIPT];

export function createHouse(b: Builder, g: Basics, f: PieceApi) {
  function known(o: unknown, kind: keyof typeof KEYS, where: string): void {
    if (typeof o !== 'object' || o === null) return;
    for (const k of Object.keys(o)) if (!KEYS[kind].includes(k)) b.warn(`${where}: „${k}“ ist unbekannt und wirkt nicht. Möglich: ${KEYS[kind].join(', ')}.`);
  }

  function house(spec: HouseSpec) {
    if (typeof spec !== 'object' || spec === null || !Array.isArray(spec.levels) || spec.levels.length === 0) return fail('house: {name, at, rotY, levels: [{name, height, rooms: [{name, use, rect: [x0, z0, x1, z1]}], doors: [["Flur", "Bad"]]}], roof} erwartet.');
    known(spec, 'house', 'house');
    for (const l of spec.levels) {
      known(l, 'level', `Geschoss „${l?.name ?? ''}“`);
      known(l?.stairs, 'stairs', 'stairs');
      for (const r of Array.isArray(l?.rooms) ? l.rooms : []) known(r, 'room', `Raum „${r?.name}“`);
      for (const d of Array.isArray(l?.doors) ? l.doors : []) if (Array.isArray(d)) known(d[2], 'door', `Tür ${d[0]} – ${d[1]}`);
    }
    if (spec.levels.length > 8) return fail('house: höchstens 8 Geschosse.');
    const title = spec.name ?? 'Haus';
    const roof = spec.roof ?? 'sattel';
    if (!['sattel', 'walm', 'pult', 'flach'].includes(roof)) return fail(`house: roof „${String(roof)}“ gibt es nicht (sattel, walm, pult, flach).`);
    for (const q of [spec, ...spec.levels.flatMap((l) => (Array.isArray(l?.rooms) ? l.rooms : []))]) if (q?.style !== undefined && !LAYOUT_STYLES.includes(q.style)) return fail(`house: style „${String(q.style)}“ gibt es nicht (${LAYOUT_STYLES.join(', ')}).`);
    const base = spec.base ?? 0.3;
    const levels = readLevels(spec, base);
    levels.forEach((l, k) => planDoors(l, k));
    levels.forEach((l, k) => { if (l.spec.stairs) l.stair = planStairs(levels, k, b); });
    levels.forEach((l, k) => planWindows(l, k === 0 ? null : levels[k - 1]));

    const where = spec.at === undefined ? ([0, 0, 0] as Vec3) : place(spec.at, `${title}: at`);
    b.at(where, spec.rotY ?? 0, () => {
      b.inGroup(title, {}, () => build(spec, title, roof, levels));
      writeSite(title, levels);
    });
    const [x0, z0, x1, z1] = bounds(levels.flatMap((l) => l.rooms.map((r) => r.r)));
    b.at(where, spec.rotY ?? 0, () => b.reservePolygon([[x0 - 0.5, z0 - 0.5], [x1 + 0.5, z0 - 0.5], [x1 + 0.5, z1 + 0.5], [x0 - 0.5, z1 + 0.5]]));

    const find = (name: string): { l: Level; r: Room } => {
      for (const l of levels) { const r = l.rooms.find((q) => q.name === name); if (r) return { l, r }; }
      return fail(`${title}: Raum „${name}“ gibt es nicht (${levels.flatMap((l) => l.rooms.map((r) => r.name)).join(', ')}).`);
    };
    return {
      size: [x1 - x0, z1 - z0] as V2,
      levels: levels.map((l) => ({ name: l.name, floorY: l.y, height: l.height })),
      /** Maße eines Raums im Bezugssystem des Hauses. */
      room: (name: string) => { const { l, r } = find(name); return { center: [(r.r[0] + r.r[2]) / 2, l.y, (r.r[1] + r.r[3]) / 2] as Vec3, rect: [...r.r] as Rect4, floorY: l.y, height: l.height }; },
      /** Baut in einem Raum; Ursprung = Raummitte auf dem Fußboden. */
      in: (name: string, fn: () => void): void => { const { l, r } = find(name); b.at(where, spec.rotY ?? 0, () => b.at([(r.r[0] + r.r[2]) / 2, l.y, (r.r[1] + r.r[3]) / 2], 0, fn)); },
    };
  }

  // ================================================================ Planen

  function readLevels(spec: HouseSpec, base: number): Level[] {
    let y = base;
    const names = new Set<string>();
    return spec.levels.map((l, k) => {
      if (!Array.isArray(l?.rooms) || l.rooms.length === 0) return fail(`house: Geschoss ${k + 1} braucht rooms.`);
      const name = l.name ?? (k === 0 ? 'Erdgeschoss' : `${k}. Obergeschoss`);
      const height = l.height ?? 2.7;
      if (!(height >= 2.1 && height <= 8)) fail(`house: height von „${name}“ zwischen 2,1 und 8 m angeben.`);
      const rooms = l.rooms.map((r): Room => {
        if (typeof r?.name !== 'string' || !r.name.trim()) return fail(`house: Jeder Raum in „${name}“ braucht einen Namen.`);
        if (names.has(r.name)) fail(`house: Raumname „${r.name}“ ist doppelt; jeder Raum im Haus braucht einen eigenen.`);
        names.add(r.name);
        if (!Array.isArray(r.rect) || r.rect.length !== 4 || r.rect.some((n) => typeof n !== 'number' || !Number.isFinite(n))) return fail(`house: „${r.name}“ braucht rect: [x0, z0, x1, z1].`);
        const q = [Math.min(r.rect[0], r.rect[2]), Math.min(r.rect[1], r.rect[3]), Math.max(r.rect[0], r.rect[2]), Math.max(r.rect[1], r.rect[3])].map((n) => Math.round(n * 1000) / 1000) as Rect4;
        if (q[2] - q[0] < 0.8 || q[3] - q[1] < 0.8) fail(`house: „${r.name}“ ist schmaler als 0,8 m.`);
        const use = r.use ?? r.name;
        const template = templateName(use) ?? templateName(use.replace(/[\s\d]+$/u, '')) ?? (r.open ? 'terrasse' : undefined);
        if (!r.use && !template && r.furnish !== false && spec.furnish !== false) b.warn(`„${r.name}“ bleibt leer: use fehlt (z. B. wohnzimmer, bad, flur; 'leer' = absichtlich).`);
        if (r.use && !template && r.use !== 'leer') b.warn(`„${r.name}“: Für use „${r.use}“ gibt es keine Möblierung.`);
        return { ...r, key: r.name, r: q, template };
      });
      rooms.forEach((a, i) => rooms.slice(i + 1).forEach((c) => { if (overlap(a.r, c.r)) fail(`house: „${a.name}“ und „${c.name}“ überschneiden sich (${name}). Räume stoßen aneinander, überlappen aber nicht.`); }));
      if (!rooms.some((r) => !r.open)) fail(`house: „${name}“ braucht mindestens einen geschlossenen Raum.`);
      const level: Level = { spec: l, name, y, height, rooms, doors: [], windows: [], stair: null };
      y += height + SLAB;
      return level;
    });
  }

  /** Freie Wandstücke einer Raumseite, an die kein geschlossener Raum grenzt. */
  function outerSpans(l: Level, r: Room, s: Side): V2[] {
    let free: V2[] = [spanOf(r.r, s)];
    for (const o of l.rooms) {
      if (o === r || o.open || Math.abs(lineOf(o.r, OPPOSITE[s]) - lineOf(r.r, s)) > 1e-3) continue;
      const [a, c] = spanOf(o.r, s);
      free = free.flatMap(([p, q]): V2[] => [[p, Math.min(q, a)], [Math.max(p, c), q]].filter((v) => v[1] - v[0] > 0.01) as V2[]);
    }
    return free;
  }
  function planDoors(l: Level, k: number): void {
    for (const entry of l.spec.doors ?? []) {
      if (!Array.isArray(entry) || typeof entry[0] !== 'string' || typeof entry[1] !== 'string') fail(`house: Tür in „${l.name}“ als ["Raum", "Raum"] oder ["Raum", "aussen", {side: "vorn"}] angeben.`);
      const [an, cn, o = {}] = entry;
      const find = (n: string): Room | null => (/^au(ss|ß)en$/i.test(n) ? null : (l.rooms.find((r) => r.name === n) ?? fail(`house: Tür in „${l.name}“: Raum „${n}“ gibt es dort nicht.`)));
      let A = find(an);
      let C = find(cn);
      if (!A || (A.open && C && !C.open)) [A, C] = [C, A];
      if (!A || A.open) return fail(`house: Tür ${an} – ${cn}: mindestens ein geschlossener Raum nötig.`);
      if (o.side !== undefined && !SIDES.includes(o.side)) fail(`house: Tür ${an} – ${cn}: side „${String(o.side)}“ gibt es nicht (${SIDES.join(', ')}).`);
      const outer = !C || C.open === true;
      const kind = o.kind ?? (outer ? (C ? 'glas' : A.template === 'garage' ? 'tor' : k === 0 ? 'haustuer' : 'glas') : 'tuer');
      if (!DOOR_KINDS.includes(kind)) fail(`house: Tür ${an} – ${cn}: kind „${String(kind)}“ gibt es nicht (${DOOR_KINDS.join(', ')}).`);
      const spans = SIDES.filter((s) => !o.side || s === o.side).flatMap((s): { s: Side; span: V2 }[] => {
        if (!C) return outerSpans(l, A, s).filter((span) => !l.rooms.some((r) => r.open && Math.abs(lineOf(r.r, OPPOSITE[s]) - lineOf(A.r, s)) < 1e-3 && spanOf(r.r, s)[0] < (span[0] + span[1]) / 2 && spanOf(r.r, s)[1] > (span[0] + span[1]) / 2)).map((span) => ({ s, span }));
        if (Math.abs(lineOf(C.r, OPPOSITE[s]) - lineOf(A.r, s)) > 1e-3) return [];
        const [p, q] = [spanOf(A.r, s), spanOf(C.r, s)];
        const span: V2 = [Math.max(p[0], q[0]), Math.min(p[1], q[1])];
        return span[1] - span[0] > 0.5 ? [{ s, span }] : [];
      });
      if (spans.length === 0) return fail(C ? `house: „${an}“ und „${cn}“ haben keine gemeinsame Wand für eine Tür (${l.name}).` : `house: „${A.name}“ hat ${o.side ? `an der Seite „${o.side}“ ` : ''}keine freie Außenwand für eine Tür.`);
      const best = spans.sort((p, q) => Number(q.s === 'vorn') * (C ? 0 : 1) - Number(p.s === 'vorn') * (C ? 0 : 1) || q.span[1] - q.span[0] - (p.span[1] - p.span[0]))[0];
      const room = best.span[1] - best.span[0] - 0.24;
      const std = { tuer: A.template === 'bad' || C?.template === 'bad' ? 0.82 : 0.92, offen: Math.min(room, 3), glas: Math.min(2, room - 0.4), doppel: 1.5, tor: Math.min(room, (best.span[1] - best.span[0]) > 5 ? 4.8 : 2.6), haustuer: 1.1 }[kind];
      const w = Math.min(o.width ?? std, room);
      if (w < 0.6) return fail(`house: Zwischen „${an}“ und „${cn}“ ist nur ${room.toFixed(2)} m Wand; für eine Tür zu wenig.`);
      const h = Math.min(o.height ?? { tuer: 2.05, offen: Math.min(2.5, l.height - 0.2), glas: Math.min(2.3, l.height - 0.2), doppel: 2.1, tor: 2.25, haustuer: 2.2 }[kind], l.height - 0.1);
      const pos = o.at !== undefined ? best.span[0] + 0.12 + w / 2 + (room - w) * Math.min(1, Math.max(0, o.at)) : bestDoorSpot(l, A, C, best.s, best.span, w, outer || kind === 'offen');
      l.doors.push({ kind, rooms: [A, C], side: best.s, line: lineOf(A.r, best.s), a: pos - w / 2, b: pos + w / 2, y0: 0, y1: h });
    }
  }
  /** Innen nah an einer Ecke (lässt Stellwände frei), nicht vor anderen Türen; außen mittig. */
  function bestDoorSpot(l: Level, A: Room, C: Room | null, s: Side, span: V2, w: number, centered: boolean): number {
    const [lo, hi] = [span[0] + 0.12 + w / 2, span[1] - 0.12 - w / 2];
    if (hi <= lo) return (span[0] + span[1]) / 2;
    let best = (lo + hi) / 2;
    let score = -Infinity;
    const n = Math.max(1, Math.round((hi - lo) / 0.1));
    for (let i = 0; i <= n; i++) {
      const t = lo + ((hi - lo) * i) / n;
      const p = onLine(s, lineOf(A.r, s), t);
      let v = centered ? -Math.abs(t - (lo + hi) / 2) * 0.3 : -Math.min(Math.abs(t - lo - 0.05), Math.abs(hi - 0.05 - t)) * 0.3;
      for (const d of l.doors) {
        if (!d.rooms.includes(A) && !(C && d.rooms.includes(C))) continue;
        const q = onLine(d.side, d.line, (d.a + d.b) / 2);
        const gap = Math.hypot(p[0] - q[0], p[1] - q[1]) - (w + d.b - d.a) / 2;
        if (gap < 0.35) v -= 5 + (0.35 - gap) * 5;
      }
      if (v > score + 1e-9) [score, best] = [v, t];
    }
    return best;
  }
  const doorZone = (d: Door, r: Room, depth = 0.95): Rect4 => {
    // Streifen im Raum r vor der Tür
    const s = d.rooms[0] === r ? d.side : OPPOSITE[d.side];
    const n = outward(s);
    const [p, q] = [onLine(d.side, d.line, d.a), onLine(d.side, d.line, d.b)];
    const e: V2 = [-n[0] * depth, -n[1] * depth];
    return [Math.min(p[0], q[0], p[0] + e[0]), Math.min(p[1], q[1], p[1] + e[1]), Math.max(p[0], q[0], p[0] + e[0]), Math.max(p[1], q[1], p[1] + e[1])];
  };

  function planStairs(all: Level[], k: number, bb: Builder): Stair | null {
    const l = all[k];
    const up = all[k + 1];
    const st = l.spec.stairs!;
    if (!up) return fail(`house: „${l.name}“ hat eine Treppe, aber kein Geschoss darüber.`);
    const room = l.rooms.find((r) => r.name === st.room);
    if (!room) return fail(`house: stairs in „${l.name}“: Raum „${String(st.room)}“ gibt es dort nicht.`);
    const H = l.height + SLAB;
    const count = Math.max(3, Math.round(H / 0.17));
    const rise = H / count;
    const tread = 0.27;
    const width = Math.min(3, Math.max(0.7, st.width ?? 0.95));
    const R = room.open ? room.r : inset(room.r, INNER);
    const make = (kind: 'gerade' | 'podest', at: V2, yaw: number): Stair => {
      const [sn, cs] = [Math.sin(yaw * DEG), Math.cos(yaw * DEG)];
      const pt = (u: number, v: number): V2 => [at[0] + u * cs + v * sn, at[1] - u * sn + v * cs];
      const box = (u0: number, u1: number, v0: number, v1: number): Rect4 => { const [p, q] = [pt(u0, v0), pt(u1, v1)]; return [Math.min(p[0], q[0]), Math.min(p[1], q[1]), Math.max(p[0], q[0]), Math.max(p[1], q[1])]; };
      const sideAt = (deg: number): Side => { const a = ((Math.round(deg / 90) % 4) + 4) % 4; return (['vorn', 'rechts', 'hinten', 'links'] as const)[a]; };
      if (kind === 'gerade') {
        const run = (count - 1) * tread;
        const low = Math.max(0, Math.floor((l.height - 2.12) / rise) - 1) * tread;
        const hole = box(-width / 2, width / 2, low, run);
        const exitSide = sideAt(yaw);
        return { room, kind, at, yaw, width, count, rise, foot: box(-width / 2, width / 2, 0, run), hole, exit: box(-width / 2, width / 2, run, run + 0.9), exitSide, exitSpan: spanOf(hole, exitSide) };
      }
      // Zwei Läufe nebeneinander, Podest am Ende; der zweite kommt zurück
      const n1 = Math.ceil(count / 2) - 1;
      const run = n1 * tread;
      const foot = box(-width / 2, width * 1.5 + 0.1, 0, run + width);
      const n2 = count - n1 - 2;
      const end = run - n2 * tread;
      const exitSide = sideAt(yaw + 180);
      const lane = box(width / 2 + 0.1, width * 1.5 + 0.1, 0, 1);
      return { room, kind, at, yaw, width, count, rise, foot, hole: box(-width / 2, width * 1.5 + 0.1, end, run + width), exit: box(width / 2 + 0.1, width * 1.5 + 0.1, end - 0.9, end), exitSide, exitSpan: spanOf(lane, exitSide) };
    };
    const okay = (s: Stair): number => {
      if (!within(s.foot, R)) return -Infinity;
      const top = up.rooms.find((r) => !r.open && within(s.hole, inset(r.r, INNER)));
      if (!top || !within(s.exit, inset(top.r, INNER))) return -Infinity;
      const start = make(s.kind, s.at, s.yaw);
      const [sn, cs] = [Math.sin(s.yaw * DEG), Math.cos(s.yaw * DEG)];
      const foreCenter: V2 = [s.at[0] - sn * 0.45, s.at[1] - cs * 0.45];
      const fore: Rect4 = [foreCenter[0] - 0.45, foreCenter[1] - 0.45, foreCenter[0] + 0.45, foreCenter[1] + 0.45];
      if (!inside(R, foreCenter[0], foreCenter[1])) return -Infinity;
      let v = 0;
      for (const d of l.doors) if (d.rooms.includes(room)) { if (overlap(doorZone(d, room, 0.75), start.foot)) return -Infinity; if (overlap(doorZone(d, room, 0.5), fore)) v -= 0.2; }
      for (const d of up.doors) if (d.rooms.includes(top) && overlap(doorZone(d, top, 0.75), s.hole)) return -Infinity;
      const mid: V2 = [(R[0] + R[2]) / 2, (R[1] + R[3]) / 2];
      v += Math.hypot((s.foot[0] + s.foot[2]) / 2 - mid[0], (s.foot[1] + s.foot[3]) / 2 - mid[1]) * 0.1;
      return v - (s.kind === 'podest' ? 0.05 : 0);
    };
    if (st.at) {
      const s = make(st.kind ?? 'gerade', st.at, st.rotY ?? 0);
      if (Math.round((st.rotY ?? 0) / 90) * 90 !== (st.rotY ?? 0)) return fail('house: stairs.rotY nur in 90-Grad-Schritten.');
      if (okay(s) === -Infinity) bb.warn(`Treppe in „${room.name}“ steht einer Tür im Weg oder passt oben nicht in einen Raum.`);
      return s;
    }
    let best: Stair | null = null;
    let score = -Infinity;
    for (const kind of st.kind ? [st.kind] : (['gerade', 'podest'] as const))
      for (const yaw of [0, 90, 180, 270]) {
        const probe = make(kind, [0, 0], yaw);
        const [x0, z0, x1, z1] = probe.foot;
        for (const px of uniq([R[0] - x0, R[2] - x1, ...Array.from({ length: 9 }, (_, i) => R[0] - x0 + ((R[2] - x1 - R[0] + x0) * i) / 8)]))
          for (const pz of uniq([R[1] - z0, R[3] - z1, ...Array.from({ length: 9 }, (_, i) => R[1] - z0 + ((R[3] - z1 - R[1] + z0) * i) / 8)])) {
            const atWall = Math.min(Math.abs(px + x0 - R[0]), Math.abs(px + x1 - R[2])) < 0.01 || Math.min(Math.abs(pz + z0 - R[1]), Math.abs(pz + z1 - R[3])) < 0.01;
            const s = make(kind, [px, pz], yaw);
            const v = okay(s) + (atWall ? 1 : 0);
            if (v > score) [score, best] = [v, s];
          }
      }
    if (!best) {
      const n1 = Math.ceil(count / 2) - 1;
      return fail(`house: Die Treppe passt nicht in „${room.name}“ (oder oben liegt dort kein durchgehender Raum mit Platz am Austritt). Platzbedarf gerade: ${width.toFixed(2)} × ${((count - 1) * tread + 0.9).toFixed(1)} m, mit Podest: ${(2 * width + 0.1).toFixed(2)} × ${(n1 * tread + width + 0.9).toFixed(1)} m; Türen müssen frei bleiben.`);
    }
    return best;
  }

  function planWindows(l: Level, below: Level | null): void {
    for (const r of l.rooms) {
      if (r.open || r.windows === 'keine' || r.windows === 0) continue;
      const add = (s: Side, t: number, w: number, sill: number, h: number): void => {
        l.windows.push({ room: r, side: s, line: lineOf(r.r, s), a: t - w / 2, b: t + w / 2, y0: Math.max(0.05, sill), y1: Math.min(l.height - 0.12, sill + h) });
      };
      const spansOf = (s: Side) => outerSpans(l, r, s).filter(([p, q]) => q - p > 0.9);
      if (Array.isArray(r.windows)) {
        for (const w of r.windows) {
          if (!SIDES.includes(w?.side)) fail(`house: Fenster in „${r.name}“: side angeben (${SIDES.join(', ')}).`);
          const span = spansOf(w.side).sort((p, q) => q[1] - q[0] - (p[1] - p[0]))[0];
          if (!span) { b.warn(`„${r.name}“ hat an der Seite „${w.side}“ keine Außenwand für ein Fenster.`); continue; }
          const width = Math.min(w.width ?? 1.4, span[1] - span[0] - 0.4);
          add(w.side, span[0] + 0.2 + width / 2 + (span[1] - span[0] - 0.4 - width) * (w.at ?? 0.5), width, w.sill ?? 0.9, w.height ?? 1.35);
        }
        continue;
      }
      const std = r.template && r.template in WINDOW_BY ? WINDOW_BY[r.template] : ([1.4, 0.9, 1.35, 2] as [number, number, number, number]);
      if (!std && r.windows !== 'gross' && typeof r.windows !== 'number') continue;
      const [w, sill, h, max] = r.windows === 'gross' ? [2.2, 0.08, l.height - 0.4, 4] : (std ?? [1.4, 0.9, 1.35, 2]);
      const total = typeof r.windows === 'number' ? r.windows : Infinity;
      let made = 0;
      for (const s of (['vorn', 'hinten', 'rechts', 'links'] as const))
        for (const span of spansOf(s)) {
          // Türen und der Treppenlauf an dieser Wand sind tabu
          const taken = l.doors.filter((d) => d.side === s && Math.abs(d.line - lineOf(r.r, s)) < 1e-3 && d.rooms[0] === r).map((d): V2 => [d.a - 0.3, d.b + 0.3]);
          for (const st of [l.stair, below?.stair]) if (st && Math.abs(lineOf(st.foot, s) - lineOf(inset(r.r, INNER), s)) < 0.3 && overlap(st.foot, r.r)) taken.push(spanOf(st.foot, s));
          let parts: V2[] = [[span[0] + 0.3, span[1] - 0.3]];
          for (const [p, q] of taken) parts = parts.flatMap(([a, c]): V2[] => [[a, Math.min(c, p)], [Math.max(a, q), c]].filter((v) => v[1] - v[0] > 0.01) as V2[]);
          for (const [p, q] of parts) {
            const len = q - p;
            const width = Math.min(w, len);
            if (width < Math.min(0.7, w)) continue;
            const n = Math.min(max, total - made, Math.max(1, Math.floor((len + 0.9) / (w + 0.9))));
            for (let i = 0; i < n; i++) add(s, p + (len * (i + 0.5)) / n, width, sill, h);
            made += Math.max(0, n);
          }
        }
    }
  }

  // ================================================================ Bauen

  function bounds(rects: Rect4[]): Rect4 {
    return [Math.min(...rects.map((r) => r[0])), Math.min(...rects.map((r) => r[1])), Math.max(...rects.map((r) => r[2])), Math.max(...rects.map((r) => r[3]))];
  }
  /** Stehende Wandplatte mit Ausschnitten; `d0`…`d1` = Abstand von der Achse nach außen. */
  function panel(name: string, s: Side, line: number, a: number, c: number, y0: number, y1: number, d0: number, d1: number, open: Opening[], mat: Mat): void {
    const cuts = open.filter((o) => o.b > a + 0.01 && o.a < c - 0.01).sort((p, q) => p.a - q.a);
    if (cuts.length > 7) {
      const split = (cuts[3].b + cuts[4].a) / 2;
      panel(name, s, line, a, split, y0, y1, d0, d1, cuts, mat);
      panel(name, s, line, split, c, y0, y1, d0, d1, cuts, mat);
      return;
    }
    const mid = (a + c) / 2;
    const { yaw, sgn } = OUT[s];
    const p = onLine(s, line, mid);
    b.at([p[0], 0, p[1]], yaw, () => {
      const U = (t: number) => (t - mid) * sgn;
      const outline: V2[] = [];
      let open0 = false;
      const doors = cuts.filter((o) => o.y0 <= y0 + 0.02);
      if (!doors[0] || doors[0].a > a + 0.01) outline.push([U(a), y0]);
      for (const o of doors) {
        const [l, r] = [Math.max(a, o.a), Math.min(c, o.b)];
        if (l > a + 0.01) outline.push([U(l), y0]);
        outline.push([U(l), o.y1], [U(r), o.y1]);
        open0 = r >= c - 0.01;
        if (!open0) outline.push([U(r), y0]);
      }
      if (!open0) outline.push([U(c), y0]);
      outline.push([U(c), y1], [U(a), y1]);
      const clean = outline.filter((q, i) => i === 0 || Math.hypot(q[0] - outline[i - 1][0], q[1] - outline[i - 1][1]) > 1e-4);
      const holes = cuts.filter((o) => o.y0 > y0 + 0.02).map((o) => { const [l, r] = [Math.max(a + 0.02, o.a), Math.min(c - 0.02, o.b)]; return [[U(l), o.y0], [U(r), o.y0], [U(r), o.y1], [U(l), o.y1]] as V2[]; });
      g.extrude(name, [0, 0, d1], clean, d1 - d0, mat, { rot: [-90, 0, 0], holes, segments: 1 });
    });
  }
  const slab = (name: string, r: Rect4, top: number, h: number, mat: Mat, solid = true): void => {
    b.solid('box', name, [(r[0] + r[2]) / 2, top - h, (r[1] + r[3]) / 2], [r[2] - r[0], h, r[3] - r[1]], mat, { solid });
  };
  const axes = (rects: Rect4[]): [number[], number[]] => [rects.flatMap((r) => [r[0], r[2]]), rects.flatMap((r) => [r[1], r[3]])];

  function build(spec: HouseSpec, title: string, roof: NonNullable<HouseSpec['roof']>, levels: Level[]): void {
    const facade = material(spec.facade ?? '#e3d6bf');
    const plinth = material(spec.plinth ?? '#8f8b84');
    const frames = spec.frames ?? '#3b4046';
    const roofMat = m(spec.roofColor ?? '#5a4a44', { roughness: 0.7, pattern: 'ziegel', patternColor: shadeColor(spec.roofColor ?? '#5a4a44', -0.25), uvScale: 2 });
    const closed = (l: Level | undefined, x: number, z: number): boolean => !!l?.rooms.some((r) => !r.open && inside(r.r, x, z));
    const anyRoom = (l: Level | undefined, x: number, z: number): boolean => !!l?.rooms.some((r) => inside(r.r, x, z));
    const top = levels[levels.length - 1];
    const topRects = top.rooms.filter((r) => !r.open).map((r) => r.r);
    const topBox = bounds(topRects);
    const full = Math.abs(topRects.reduce((n, r) => n + (r[2] - r[0]) * (r[3] - r[1]), 0) - (topBox[2] - topBox[0]) * (topBox[3] - topBox[1])) < 0.01;
    const shape = roof !== 'flach' && !full ? 'flach' : roof;
    if (shape !== roof) b.warn(`${title}: Das oberste Geschoss ist nicht rechteckig, deshalb Flachdach statt „${roof}“.`);
    const topY = top.y + top.height + SLAB;

    // ---- Sockel
    b.inGroup(`${title} Sockel`, {}, () => {
      const g0 = levels[0];
      const base = g0.y;
      const [xs, zs] = axes(g0.rooms.map((r) => r.r));
      if (base > COVER + 0.01) {
        for (const r of decompose(xs, zs, (x, z) => closed(g0, x, z))) slab('Sockel', [r[0] - SHELL - 0.03, r[1] - SHELL - 0.03, r[2] + SHELL + 0.03, r[3] + SHELL + 0.03], base - COVER, base - COVER, plinth);
        for (const r of g0.rooms.filter((q) => q.open)) {
          slab('Terrassensockel', r.r, base - 0.03, base - 0.03, plinth);
          if (base > 0.22) slab('Terrassenstufe', [r.r[0] - 0.38, r.r[1] - 0.38, r.r[2] + 0.38, r.r[3] + 0.38], base / 2, base / 2, plinth);
        }
      }
    });

    levels.forEach((l, k) => {
      const up = levels[k + 1];
      const down = levels[k - 1];
      const label = `${title} ${l.name}`;
      const shellMat = l.spec.facade ? material(l.spec.facade) : facade;
      const hole = l.stair?.hole;
      const below = down?.stair?.hole;

      // ---- Außenschale
      b.inGroup(`${label} Fassade`, {}, () => {
        interface Run { s: Side; line: number; a: number; c: number; y0: number; y1: number; cap: boolean }
        const runs: Run[] = [];
        for (const r of l.rooms.filter((q) => !q.open))
          for (const s of SIDES)
            for (const [a, c] of outerSpans(l, r, s)) {
              const line = lineOf(r.r, s);
              const n = outward(s);
              const cutsAt = uniq([a, c, ...[down, up].flatMap((o) => o?.rooms.flatMap((q) => spanOf(q.r, s)) ?? []).filter((t) => t > a && t < c)]);
              for (let i = 0; i + 1 < cutsAt.length; i++) {
                const p = onLine(s, line, (cutsAt[i] + cutsAt[i + 1]) / 2);
                const q: V2 = [p[0] - n[0] * 0.05, p[1] - n[1] * 0.05];
                const cap = up ? !anyRoom(up, q[0], q[1]) : shape === 'flach';
                runs.push({ s, line, a: cutsAt[i], c: cutsAt[i + 1], y0: l.y - (k > 0 && !closed(down, q[0], q[1]) ? SLAB : 0), y1: l.y + l.height + SLAB + (cap ? 0.32 : 0), cap });
              }
            }
        const merged: Run[] = [];
        for (const r of runs.sort((p, q) => p.s.localeCompare(q.s) || p.line - q.line || p.a - q.a)) {
          const last = merged[merged.length - 1];
          if (last && last.s === r.s && Math.abs(last.line - r.line) < 1e-3 && Math.abs(last.c - r.a) < 1e-3 && last.y0 === r.y0 && last.y1 === r.y1) last.c = r.c;
          else merged.push({ ...r });
        }
        for (const r of merged) {
          const n = outward(r.s);
          // Ecken: die Wände vorn und hinten laufen durch, die seitlichen stoßen an
          const corner = (t: number, dir: -1 | 1): number => {
            if (OUT[r.s].along !== 0) return 0;
            const p = onLine(r.s, r.line, t + dir * 0.02);
            return !closed(l, p[0] - n[0] * 0.02, p[1] - n[1] * 0.02) && !closed(l, p[0] + n[0] * 0.02, p[1] + n[1] * 0.02) ? SHELL : 0;
          };
          const [a, c] = [r.a - corner(r.a, -1), r.c + corner(r.c, 1)];
          const cuts = [...l.doors.filter((d) => !d.rooms[1] || d.rooms[1].open), ...l.windows].filter((o) => o.side === r.s && Math.abs(o.line - r.line) < 1e-3).map((o) => ({ ...o, y0: l.y + o.y0, y1: l.y + o.y1 }));
          panel('Außenwand', r.s, r.line, a, c, r.y0, r.y1, 0, SHELL, cuts, shellMat);
          if (up && spec.trim !== false && !r.cap) {
            const p = onLine(r.s, r.line, (a + c) / 2, SHELL + 0.015);
            const over = OUT[r.s].along === 0 ? 0.06 : 0;
            b.at([p[0], l.y + l.height + 0.08, p[1]], OUT[r.s].yaw, () => b.solid('box', 'Gurtband', [0, 0], [c - a + over, 0.16, 0.03], trimMat(spec), { solid: false }));
          }
          if (r.cap) {
            const p = onLine(r.s, r.line, (a + c) / 2, SHELL / 2);
            b.at([p[0], r.y1, p[1]], OUT[r.s].yaw, () => b.solid('box', 'Attika', [0, 0], [c - a + 0.06, 0.04, SHELL + 0.08], frames, { solid: false }));
          }
        }
      });

      // ---- Innenputz, Böden
      for (const r of l.rooms) {
        const style = r.template;
        const raw = r.floor ?? (style && FLOOR_BY[style]) ?? (r.open ? 'holzdeck' : 'eiche');
        const floor = typeof raw === 'string' && Object.hasOwn(FLOORS, raw) ? FLOORS[raw] : material(raw);
        b.inGroup(`${label} ${r.name}`, {}, () => {
          const [xs, zs] = axes([r.r, ...(below && overlap(below, r.r) ? [below] : [])]);
          for (const q of decompose(xs, zs, (x, z) => inside(r.r, x, z) && !(below && inside(below, x, z)))) {
            const h = r.open ? 0.03 : COVER;
            // Als Freiform: Muster laufen in Metern, unabhängig von der Raumgröße
            g.extrude('Boden', [0, l.y - h, 0], [[q[0], q[1]], [q[2], q[1]], [q[2], q[3]], [q[0], q[3]]], h, floor, { segments: 1 });
          }
          if (r.open) return;
          const wall = r.wall ?? spec.wall ?? (style && WALL_BY[style]) ?? '#ded8cb';
          for (const s of SIDES) {
            const line = lineOf(r.r, s);
            const [a, c] = spanOf(r.r, s);
            const trim = OUT[s].along === 0 ? 0 : INNER;
            const cuts = [...l.doors.filter((d) => d.rooms.includes(r)), ...l.windows.filter((w) => w.room === r)].filter((o) => OUT[o.side].along === OUT[s].along && Math.abs(o.line - line) < 1e-3).map((o) => ({ ...o, y0: l.y + o.y0, y1: l.y + o.y1 }));
            panel('Wand', s, line, a + trim, c - trim, l.y, l.y + l.height, -INNER, 0, cuts, wall);
            skirting(s, line, a + INNER, c - INNER, l, cuts, style);
          }
        });
      }

      // ---- Decke über diesem Geschoss
      b.inGroup(`${label} Decke`, {}, () => {
        const rects = [...l.rooms.map((r) => r.r), ...(up?.rooms.map((r) => r.r) ?? []), ...(hole ? [hole] : [])];
        const [xs, zs] = axes(rects);
        const filled = (x: number, z: number) => (closed(l, x, z) || anyRoom(up, x, z)) && !(hole && inside(hole, x, z));
        for (const r of decompose(xs, zs, filled)) slab('Decke', r, l.y + l.height + SLAB - COVER - 0.01, SLAB - COVER - 0.01, '#f7f5f0');
        // Freie Decke wird Flachdach
        for (const r of decompose(xs, zs, (x, z) => closed(l, x, z) && !anyRoom(up, x, z) && !(!up && shape !== 'flach'))) slab('Dachkies', r, l.y + l.height + SLAB + 0.05, 0.06, m('#b5b0a6', { pattern: 'rauschen', patternColor: '#9b968c', uvScale: 2 }));
      });
      b.inGroup(`${label} Fenster`, {}, () => l.windows.forEach((w) => windowUnit(l, w, frames, (w.room.curtains ?? spec.curtains) !== false, spec)));
      l.doors.forEach((d) => doorUnit(l, d, k, frames, spec.door ?? '#7a4a34'));
      if (l.stair) stairUnit(l, up!, l.stair, `${label} Treppe`);
      for (const r of l.rooms.filter((q) => q.open)) openArea(l, r, k, down, closed, frames, title);
    });
    if (shape !== 'flach') b.inGroup(`${title} Dach`, {}, () => roofUnit(shape, topBox, topY, spec, facade, roofMat, frames));

    // ---- Möbel
    if (spec.furnish !== false) for (const [k, l] of levels.entries()) for (const r of l.rooms) if (r.template && r.furnish !== false) furnish(spec, levels, k, l, r);
  }

  function skirting(s: Side, line: number, a: number, c: number, l: Level, cuts: Opening[], style: TemplateName | undefined): void {
    if (style === 'bad' || style === 'garage') return;
    let parts: V2[] = [[a, c]];
    for (const o of cuts.filter((q) => q.y0 <= l.y + 0.1)) parts = parts.flatMap(([p, q]): V2[] => [[p, Math.min(q, o.a - 0.07)], [Math.max(p, o.b + 0.07), q]].filter((v) => v[1] - v[0] > 0.05) as V2[]);
    for (const [p, q] of parts) {
      const at = onLine(s, line, (p + q) / 2, -INNER - 0.006);
      b.at([at[0], l.y, at[1]], OUT[s].yaw, () => b.solid('box', 'Sockelleiste', [0, 0], [q - p, 0.07, 0.014], '#fbf9f4', { solid: false }));
    }
  }

  function windowUnit(l: Level, w: Window, frames: string, curtains: boolean, spec: HouseSpec): void {
    const [W, H] = [w.b - w.a, w.y1 - w.y0];
    const p = onLine(w.side, w.line, (w.a + w.b) / 2);
    b.at([p[0], l.y + w.y0, p[1]], OUT[w.side].yaw, () => {
      const t = 0.055;
      const panes = W > 1.3 ? (W > 2.6 ? 3 : 2) : 1;
      const pane = (W - t * (panes + 1)) / panes;
      const holes = Array.from({ length: panes }, (_, i): V2[] => { const x0 = -W / 2 + t + i * (pane + t); return [[x0, t], [x0 + pane, t], [x0 + pane, H - t], [x0, H - t]]; });
      g.extrude('Fensterrahmen', [0, 0, 0.13], [[-W / 2, 0], [W / 2, 0], [W / 2, H], [-W / 2, H]], 0.07, m(frames, { roughness: 0.5 }), { rot: [-90, 0, 0], holes, segments: 1 });
      b.solid('box', 'Fensterglas', [0, t / 2, 0.095], [W - t, H - t, 0.016], GLASS);
      b.solid('box', 'Fensterbank außen', [0, -0.03, 0.2], [W + 0.08, 0.03, 0.2], frames, { solid: false });
      if (spec.trim !== false) g.extrude('Fensterfasche', [0, 0, SHELL + 0.02], [[-W / 2 - 0.12, -0.03], [W / 2 + 0.12, -0.03], [W / 2 + 0.12, H + 0.12], [-W / 2 - 0.12, H + 0.12]], 0.03, trimMat(spec), { rot: [-90, 0, 0], holes: [[[-W / 2, 0], [W / 2, 0], [W / 2, H], [-W / 2, H]]], segments: 1, solid: false });
      if (spec.shutters && w.y0 > 0.3 && H > 0.9) {
        // So breit, wie bis zur nächsten Öffnung oder Hausecke Platz ist
        const [lo, hi] = outerSpans(l, w.room, w.side).find(([p, q]) => p < w.b && q > w.a) ?? [w.a, w.b];
        const others = [...l.windows, ...l.doors].filter((o) => (o as Window) !== w && Math.abs(o.line - w.line) < 1e-3 && OUT[o.side].along === OUT[w.side].along);
        const room = Math.min(w.a - lo + 0.1, hi - w.b + 0.1, ...others.map((o) => (Math.max(o.a - w.b, w.a - o.b) - 0.36) / 2).filter((n) => n > -0.2)) - 0.14;
        const sw = Math.min(0.55, W / 2, room);
        if (sw >= 0.24) for (const s of [-1, 1]) {
          b.solid('box', 'Klappladen', [s * (W / 2 + 0.14 + sw / 2), 0, SHELL + 0.03], [sw, H, 0.035], m(spec.shutters, { roughness: 0.6 }), { solid: false });
          for (const q of [0.28, 0.72]) b.solid('box', 'Ladenfeld', [s * (W / 2 + 0.14 + sw / 2), H * (q - 0.19), SHELL + 0.052], [sw - 0.14, H * 0.38, 0.015], m(shadeColor(spec.shutters, -0.18), { roughness: 0.6 }), { solid: false });
        }
      }
      if (w.y0 > 0.3) b.solid('box', 'Fensterbank', [0, -0.012, -0.06], [W + 0.06, 0.03, 0.22], '#fbf9f4', { solid: false });
      const cosy = !['bad', 'kueche', 'garage', 'hauswirtschaft', 'fitness', 'flur'].includes(w.room.template ?? '');
      if (!curtains || !cosy) return;
      const drop = Math.min(l.height - 0.08, w.y1 + 0.22);
      const cloth = m(w.room.accent ? shadeColor(w.room.accent, 0.55) : '#efe6d8', { roughness: 1 });
      const fold = Math.max(0.2, Math.min(0.42, W * 0.17));
      for (const s of [-1, 1]) {
        const x0 = s * (W / 2 + 0.1);
        g.strip('Vorhang', [[x0, -INNER - 0.08], [x0 - s * fold, -INNER - 0.08]], { width: 0.02, height: drop - 0.05, y: -w.y0 + 0.03, solid: false, wave: { amplitude: 0.028, length: 0.1 }, segments: 14 }, cloth);
      }
      g.stick('Vorhangstange', [-W / 2 - 0.2, drop - w.y0, -INNER - 0.08], [W / 2 + 0.2, drop - w.y0, -INNER - 0.08], 0.025, frames);
    });
  }

  function doorUnit(l: Level, d: Door, k: number, frames: string, color: string): void {
    const [W, H] = [d.b - d.a, d.y1];
    const outer = !d.rooms[1] || d.rooms[1].open === true;
    const [z0, z1] = outer ? [-INNER, SHELL] : [-INNER, INNER];
    const p = onLine(d.side, d.line, (d.a + d.b) / 2);
    const names = { tuer: 'Tür', offen: 'Durchgang', glas: 'Glastür', doppel: 'Flügeltür', tor: 'Garagentor', haustuer: 'Haustür' }[d.kind];
    b.at([p[0], l.y, p[1]], OUT[d.side].yaw, () => b.inGroup(`${names} ${d.rooms[0].name}`, {}, () => {
      const t = 0.045;
      const trim = m(outer ? frames : '#fbf9f4', { roughness: 0.5 });
      // Zarge steht rundum etwas vor
      g.extrude('Zarge', [0, 0, z1 + 0.012], [[-W / 2 - 0.05, 0], [-W / 2 + t, 0], [-W / 2 + t, H - t], [W / 2 - t, H - t], [W / 2 - t, 0], [W / 2 + 0.05, 0], [W / 2 + 0.05, H + 0.05], [-W / 2 - 0.05, H + 0.05]], z1 - z0 + 0.024, trim, { rot: [-90, 0, 0], segments: 1, solid: false });
      b.solid('box', 'Schwelle', [0, -0.012, (z0 + z1) / 2], [W, 0.016, z1 - z0 + 0.02], outer ? '#8f8b84' : '#b48655', { solid: false });
      const w = W - 2 * t;
      const h = H - t;
      const knob = (x: number, z: number) => { b.solid('box', 'Klinke', [x, 1.02, z], [0.13, 0.022, 0.13], { color: '#c9ccd0', metallic: 0.6, roughness: 0.3 }, { solid: false }); };
      if (d.kind === 'tuer' || d.kind === 'doppel') {
        // Flügel stehen offen in den ersten Raum
        for (const s of d.kind === 'doppel' ? [-1, 1] : [((d.a + d.b) / 2 - (spanOf(d.rooms[0].r, d.side)[0] + spanOf(d.rooms[0].r, d.side)[1]) / 2) * OUT[d.side].sgn > 0 ? 1 : -1]) {
          const lw = d.kind === 'doppel' ? w / 2 : w;
          b.at([s * (w / 2), 0, z0 + 0.02], -s * 84, () => { b.solid('box', 'Türblatt', [-s * (lw / 2), 0.01, 0], [lw, h - 0.02, 0.04], m('#f6f3ec', { roughness: 0.5 }), { solid: false }); knob(-s * (lw - 0.08), 0); });
        }
      } else if (d.kind === 'glas') {
        const n = W > 1.4 ? 2 : 1;
        for (let i = 0; i < n; i++) {
          // Schiebetür: ein Flügel steht offen vor dem anderen
          const lw = n === 1 ? w : w / 2 + 0.03;
          const x = n === 1 ? 0 : i === 0 ? -w / 4 : -w / 4 + 0.12;
          const z = (z0 + z1) / 2 + (i ? 0.06 : 0);
          if (n === 1) { b.at([-w / 2, 0, z], 84, () => leaf(lw, h, lw / 2, 0, trim)); continue; }
          leaf(lw, h, x, z, trim);
        }
      } else if (d.kind === 'tor') {
        const rows = 5;
        for (let i = 0; i < rows; i++) b.solid('box', 'Torfeld', [0, (i * h) / rows + 0.01, 0.12], [w, h / rows - 0.015, 0.05], m('#e9e6df', { roughness: 0.5 }));
      } else if (d.kind === 'haustuer') {
        const body = m(color, { roughness: 0.45, clearcoat: 0.3 });
        g.extrude('Haustürblatt', [-w / 2, 0, 0.12], [[0, -0.025], [w - 0.01, -0.025], [w - 0.01, 0.025], [0, 0.025]], h - 0.02, body, { script: DOOR_SCRIPT, segments: 1 });
        b.solid('box', 'Hausnummer', [W / 2 + 0.28, 1.55, SHELL + 0.012], [0.2, 0.2, 0.02], frames, { solid: false });
        b.solid('cylinder', 'Außenleuchte', [-W / 2 - 0.3, 1.7, SHELL + 0.07], [0.1, 0.26, 0.1], { color: '#fff0d2', emissive: '#ffd79a', emissiveIntensity: 1.3 }, { solid: false });
      }
      // Eingang: Vordach und Stufen, wenn draußen keine Terrasse liegt
      if (outer && !d.rooms[1] && k === 0) {
        if (d.kind === 'haustuer') { b.solid('box', 'Vordach', [0, H + 0.25, SHELL + 0.6], [W + 1.1, 0.08, 1.2], frames, { solid: false }); for (const s of [-1, 1]) g.stick('Zugstab', [s * (W / 2 + 0.35), H + 0.33, SHELL + 1.05], [s * (W / 2 + 0.35), H + 0.95, SHELL + 0.01], 0.025, frames); }
        const base = l.y;
        const steps = Math.max(0, Math.ceil(base / 0.17) - 1);
        if (d.kind === 'tor') { if (base > 0.02) g.extrude('Rampe', [-W / 2 - 0.1, 0, SHELL], [[0, 0], [base * 6, 0], [0, base - 0.02]], W + 0.2, '#a9a49b', { rot: [-90, 0, -90], segments: 1 }); }
        else {
          b.solid('box', 'Eingangspodest', [0, 0, SHELL + 0.5], [W + 0.9, base - 0.02, 1.0], '#a9a49b');
          for (let i = 0; i < steps; i++) b.solid('box', 'Eingangsstufe', [0, 0, SHELL + 1.0 + 0.16 + i * 0.32], [W + 0.9, (base * (steps - i)) / (steps + 1), 0.34], '#a9a49b');
        }
      }
      if (outer && k > 0 && !d.rooms[1]) {
        // Französischer Balkon statt Absturz
        for (const y of [0.15, 0.4, 0.65, 0.9]) g.stick('Geländerstab', [-W / 2 - 0.05, y, SHELL + 0.05], [W / 2 + 0.05, y, SHELL + 0.05], 0.03, frames, { solid: true });
      }
    }));
  }
  const leaf = (w: number, h: number, x: number, z: number, mat: Mat): void => {
    const t = 0.06;
    g.extrude('Flügelrahmen', [x, 0.01, z + 0.02], [[-w / 2, 0], [w / 2, 0], [w / 2, h - 0.02], [-w / 2, h - 0.02]], 0.04, mat, { rot: [-90, 0, 0], holes: [[[-w / 2 + t, t], [w / 2 - t, t], [w / 2 - t, h - 0.02 - t], [-w / 2 + t, h - 0.02 - t]]], segments: 1, solid: false });
    b.solid('box', 'Türglas', [x, 0.04, z], [w - t, h - 0.08, 0.014], GLASS, { solid: false });
  };

  /** Geländer entlang einer Linie: Handlauf, Untergurt, Stäbe. */
  function railing(line: Vec3[], color: string, h = 0.95): void {
    for (let i = 0; i + 1 < line.length; i++) {
      const [p, q] = [line[i], line[i + 1]];
      const len = Math.hypot(q[0] - p[0], q[2] - p[2]);
      if (len < 0.05) continue;
      const up = (v: Vec3, y: number): Vec3 => [v[0], v[1] + y, v[2]];
      g.stick('Handlauf', up(p, h), up(q, h), 0.05, color, { solid: true });
      g.stick('Untergurt', up(p, 0.1), up(q, 0.1), 0.025, color);
      const n = Math.max(1, Math.round(len / 0.14));
      for (let j = 0; j <= n; j++) {
        const t = j / n;
        const c: Vec3 = [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t, p[2] + (q[2] - p[2]) * t];
        g.stick('Geländerstab', up(c, j === 0 || j === n ? 0 : 0.1), up(c, h), j === 0 || j === n ? 0.045 : 0.016, color);
      }
    }
  }

  function stairUnit(l: Level, up: Level, s: Stair, name: string): void {
    const tread = 0.27;
    const wood = m('#b98654', { roughness: 0.45, pattern: 'holz', patternColor: '#a37143', uvScale: 1 });
    const white = m('#f4f1ea');
    const rail = '#3b4046';
    b.inGroup(name, {}, () => {
      const R = inset(s.room.r, INNER);
      b.at([s.at[0], l.y, s.at[1]], s.yaw, () => {
        /** Lauf nach +z ab Höhe y0 mit n Stufen. */
        const flight = (n: number, y0: number): void => {
          const pts: V2[] = [[0, 0]];
          for (let i = 0; i < n; i++) pts.push([i * tread, (i + 1) * s.rise - 0.035], [(i + 1) * tread, (i + 1) * s.rise - 0.035]);
          const under = Math.min(0.26, s.rise * 1.4);
          pts.push([n * tread, Math.max(0, n * s.rise - s.rise - under)], [Math.min(n * tread, (under / s.rise) * tread + tread), 0]);
          const clean = pts.filter((p, i) => i === 0 || Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) > 1e-3);
          // Umriss (z, y) hochkant, quer zum Lauf
          g.freeform('Treppenlauf', [-s.width / 2, y0, 0], { kind: 'extrude', outline: clean.map((p) => ({ p })), height: s.width, segments: 1 }, white, { rot: [-90, 0, -90] });
          for (let i = 0; i < n; i++) b.solid('box', 'Trittstufe', [0, y0 + (i + 1) * s.rise - 0.035, (i + 0.5) * tread - 0.012], [s.width, 0.035, tread + 0.025], wood);
        };
        const free = (u: number): boolean => { const [sn, cs] = [Math.sin(s.yaw * DEG), Math.cos(s.yaw * DEG)]; const p: V2 = [s.at[0] + u * cs + 1 * sn, s.at[1] - u * sn + 1 * cs]; return inside(R, p[0], p[1]) && Math.min(p[0] - R[0], R[2] - p[0], p[1] - R[1], R[3] - p[1]) > 0.12; };
        if (s.kind === 'gerade') {
          const n = s.count - 1;
          flight(n, 0);
          for (const u of [-1, 1]) if (free(u * (s.width / 2 + 0.05))) railing([[u * (s.width / 2 - 0.04), s.rise, tread / 2], [u * (s.width / 2 - 0.04), n * s.rise, (n - 0.5) * tread]], rail);
          return;
        }
        const n1 = Math.ceil(s.count / 2) - 1;
        const n2 = s.count - n1 - 2;
        const run = n1 * tread;
        flight(n1, 0);
        const top = (n1 + 1) * s.rise;
        b.solid('box', 'Podest', [s.width / 2 + 0.05, top - 0.2, run + s.width / 2], [2 * s.width + 0.1, 0.165, s.width], white);
        b.solid('box', 'Podestbelag', [s.width / 2 + 0.05, top - 0.035, run + s.width / 2 - 0.012], [2 * s.width + 0.1, 0.035, s.width + 0.025], wood);
        b.at([s.width + 0.1, 0, run], 180, () => flight(n2, top));
        const u = s.width / 2 - 0.03;
        railing([[u, s.rise, tread / 2], [u, n1 * s.rise, (n1 - 0.5) * tread], [u, top, run + 0.05]], rail);
        railing([[u + 0.16, top, run + 0.05], [u + 0.16, top + s.rise, run - tread / 2], [u + 0.16, top + n2 * s.rise, run - (n2 - 0.5) * tread]], rail);
        if (free(-(s.width / 2 + 0.05))) railing([[-u, s.rise, tread / 2], [-u, n1 * s.rise, (n1 - 0.5) * tread], [-u, top, run + s.width - 0.05]], rail);
      });
      // Geländer oben um die Öffnung, Austritt bleibt frei
      const h = s.hole;
      const topRoom = up.rooms.find((r) => !r.open && within(h, inset(r.r, INNER)));
      const Q = topRoom ? inset(topRoom.r, INNER) : null;
      for (const side of SIDES) {
        const line = lineOf(h, side);
        if (Q && Math.abs(line - lineOf(Q, side)) < 0.2) continue;
        const [a, c] = spanOf(h, side);
        const spans: V2[] = side === s.exitSide ? ([[a, s.exitSpan[0]], [s.exitSpan[1], c]] as V2[]) : [[a, c]];
        for (const [p, q] of spans) if (q - p > 0.12) { const [A, C] = [onLine(side, line, p, 0.04), onLine(side, line, q, 0.04)]; railing([[A[0], up.y, A[1]], [C[0], up.y, C[1]]], rail); }
        // Stirnseite der Decke
        const e = onLine(side, line, (a + c) / 2, 0.005);
        b.at([e[0], up.y - SLAB, e[1]], OUT[side].yaw, () => b.solid('box', 'Deckenkante', [0, 0], [c - a, SLAB, 0.02], white, { solid: false }));
      }
    });
  }

  function openArea(l: Level, r: Room, k: number, down: Level | undefined, closed: (l: Level | undefined, x: number, z: number) => boolean, frames: string, title: string): void {
    b.inGroup(`${title} ${r.name}`, {}, () => {
      const edges: { s: Side; a: number; c: number }[] = SIDES.flatMap((s) => outerSpans(l, r, s).filter(([p, q]) => q - p > 0.1).flatMap(([a, c]) => (l.rooms.some((o) => o !== r && o.open && Math.abs(lineOf(o.r, OPPOSITE[s]) - lineOf(r.r, s)) < 1e-3 && spanOf(o.r, s)[0] <= a + 0.01 && spanOf(o.r, s)[1] >= c - 0.01) ? [] : [{ s, a, c }])));
      if (k > 0) {
        for (const e of edges) {
          const [p, q] = [onLine(e.s, lineOf(r.r, e.s), e.a, -0.07), onLine(e.s, lineOf(r.r, e.s), e.c, -0.07)];
          railing([[p[0], l.y, p[1]], [q[0], l.y, q[1]]], frames, 1);
          const mid = onLine(e.s, lineOf(r.r, e.s), (e.a + e.c) / 2, 0.012);
          b.at([mid[0], l.y - SLAB, mid[1]], OUT[e.s].yaw, () => b.solid('box', 'Balkonkante', [0, 0], [e.c - e.a + 0.04, SLAB + 0.01, 0.03], frames, { solid: false }));
        }
        // Freie Ecken auf Stützen
        for (const x of [r.r[0] + 0.15, r.r[2] - 0.15]) for (const z of [r.r[1] + 0.15, r.r[3] - 0.15]) {
          if (closed(down, x, z) || edges.filter((e) => Math.abs(onLine(e.s, lineOf(r.r, e.s), 0)[OUT[e.s].along === 0 ? 1 : 0] - (OUT[e.s].along === 0 ? z : x)) < 0.2).length < 2) continue;
          b.solid('box', 'Balkonstütze', [x, 0, z], [0.16, l.y - SLAB, 0.16], frames);
        }
      }
      if (r.roof) {
        const [w, d] = [r.r[2] - r.r[0], r.r[3] - r.r[1]];
        const wood = m('#8f6a48');
        for (const x of [r.r[0] + 0.12, r.r[2] - 0.12]) for (const z of [r.r[1] + 0.12, r.r[3] - 0.12]) if (!closed(l, x + Math.sign(x - (r.r[0] + r.r[2]) / 2) * 0.3, z) && !closed(l, x, z + Math.sign(z - (r.r[1] + r.r[3]) / 2) * 0.3)) b.solid('box', 'Pergolapfosten', [x, l.y, z], [0.13, 2.45, 0.13], wood);
        for (const z of [r.r[1] + 0.12, r.r[3] - 0.12]) b.solid('box', 'Pergolabalken', [(r.r[0] + r.r[2]) / 2, l.y + 2.45, z], [w, 0.16, 0.1], wood, { solid: false });
        const n = Math.max(3, Math.round(w / 0.5));
        for (let i = 0; i < n; i++) b.solid('box', 'Pergolalatte', [r.r[0] + 0.1 + ((w - 0.2) * i) / (n - 1), l.y + 2.61, (r.r[1] + r.r[3]) / 2], [0.06, 0.13, d - 0.02], wood, { solid: false });
      }
    });
  }

  function roofUnit(kind: 'sattel' | 'walm' | 'pult', box: Rect4, y: number, spec: HouseSpec, facade: MaterialSpec, mat: MaterialSpec, trim: string): void {
    const [w0, d0] = [box[2] - box[0] + 2 * SHELL, box[3] - box[1] + 2 * SHELL];
    const c: V2 = [(box[0] + box[2]) / 2, (box[1] + box[3]) / 2];
    // First entlang der längeren Seite; hier immer entlang lokal z
    const turn = w0 > d0;
    const [W, L] = turn ? [d0, w0] : [w0, d0];
    const pitch = Math.min(60, Math.max(3, spec.pitch ?? (kind === 'pult' ? 8 : kind === 'walm' ? 28 : 36))) * DEG;
    const [tan, over, T] = [Math.tan(pitch), 0.5, 0.18];
    b.at([c[0], y, c[1]], turn ? 90 : 0, () => {
      if (kind === 'pult') {
        const H = W * tan;
        const len = (W + 2 * over) / Math.cos(pitch);
        b.solid('box', 'Dach', [0, H / 2, 0], [len, T, L + 2 * over], mat, { rot: [0, 0, pitch / DEG] });
        g.extrude('Giebelwand', [0, 0, L / 2], [[-W / 2, 0], [W / 2, 0], [W / 2, H + 0.01]], L, facade, { rot: [-90, 0, 0], segments: 1 });
        g.stick('Dachrinne', [-W / 2 - over - 0.05, -over * tan + 0.05, -L / 2 - over], [-W / 2 - over - 0.05, -over * tan + 0.05, L / 2 + over], 0.12, trim);
        return;
      }
      const H = (W / 2) * tan;
      if (kind === 'sattel') {
        const len = (W / 2 + over) / Math.cos(pitch);
        for (const s of [-1, 1]) {
          const x = (s * (W / 2 + over)) / 2;
          b.solid('box', 'Dach', [x, H - Math.abs(x) * tan + 0.01, 0], [len, T, L + 2 * 0.4], mat, { rot: [0, 0, (-s * pitch) / DEG] });
          const ex = s * (W / 2 + over + 0.05);
          const ey = -over * tan + 0.04;
          g.stick('Dachrinne', [ex, ey, -L / 2 - 0.42], [ex, ey, L / 2 + 0.42], 0.12, trim);
          for (const z of [-1, 1]) g.tube('Fallrohr', [[ex, ey, z * (L / 2 - 0.15)], [s * (W / 2 + 0.07), ey - 0.4, z * (L / 2 - 0.15)], [s * (W / 2 + 0.07), -y + 0.05, z * (L / 2 - 0.15)]], 0.04, trim, { straight: true, sides: 8 });
        }
        for (const z of [L / 2, -L / 2 + SHELL]) g.extrude('Giebel', [0, 0, z], [[-W / 2, 0], [W / 2, 0], [0, H]], SHELL, facade, { rot: [-90, 0, 0], segments: 1 });
        for (const s of [-1, 1]) b.at([0, H * 0.3, (s * L) / 2], s > 0 ? 0 : 180, () => { g.extrude('Giebelfenster', [0, 0, 0.03], g.circle(Math.min(0.5, H * 0.2), 28).map((p) => [p[0], p[1] + 0.35] as V2), 0.05, { color: '#6f8794', roughness: 0.1, reflect: 0.5 }, { rot: [-90, 0, 0], segments: 1, solid: false }); });
        g.stick('First', [0, H + T / Math.cos(pitch) - 0.09, -L / 2 - 0.42], [0, H + T / Math.cos(pitch) - 0.09, L / 2 + 0.42], 0.24, m(shadeColor(mat.color ?? '#5a4a44', -0.15)));
      } else {
        const ridge = Math.max(0.05, L - W);
        const [bw, bl] = [W + 2 * over, L + 2 * over];
        g.loft('Dach', [0, -over * tan, 0], [{ at: [0, 0, 0], shape: 'rect', size: [bw, bl] }, { at: [0, 0.14, 0], shape: 'rect', size: [bw, bl] }, { at: [0, H + over * tan + 0.14, 0], shape: 'rect', size: [0.05, ridge] }], mat, { sharp: true });
        for (const s of [-1, 1]) { g.stick('Dachrinne', [s * (bw / 2 + 0.05), -over * tan + 0.05, -bl / 2], [s * (bw / 2 + 0.05), -over * tan + 0.05, bl / 2], 0.12, trim); g.stick('Dachrinne', [-bw / 2, -over * tan + 0.05, s * (bl / 2 + 0.05)], [bw / 2, -over * tan + 0.05, s * (bl / 2 + 0.05)], 0.12, trim); }
        if (ridge > 0.3) g.stick('First', [0, H + 0.12, -ridge / 2], [0, H + 0.12, ridge / 2], 0.2, m(shadeColor(mat.color ?? '#5a4a44', -0.15)));
      }
      if (spec.chimney !== false) {
        const x = W * 0.16;
        const yy = H - x * tan;
        b.solid('box', 'Schornstein', [x, yy - 0.3, -L * 0.2], [0.62, 1.5, 0.62], m('#9c5a45', { pattern: 'ziegel', patternColor: '#7d4635', uvScale: 3 }));
        b.solid('box', 'Schornsteinkopf', [x, yy + 1.2, -L * 0.2], [0.74, 0.08, 0.74], '#8f8b84');
      }
    });
  }

  function furnish(spec: HouseSpec, levels: Level[], k: number, l: Level, r: Room): void {
    const q = r.open ? inset(r.r, 0.15) : inset(r.r, INNER);
    const polygon: V2[] = [[q[0], q[1]], [q[2], q[1]], [q[2], q[3]], [q[0], q[3]]];
    const doors: SiteDoor[] = l.doors.filter((d) => d.rooms.includes(r)).flatMap((d) => {
      const s = d.rooms[0] === r ? d.side : OPPOSITE[d.side];
      const line = lineOf(q, s);
      // Breite Durchgänge zählen als mehrere schmale: sonst bliebe zu viel Fläche leer
      const n = Math.max(1, Math.round((d.b - d.a) / 1.25));
      return Array.from({ length: n }, (_, i): SiteDoor => ({ at: onLine(s, line, d.a + ((d.b - d.a) * (i + 0.5)) / n), width: (d.b - d.a) / n }));
    });
    const windows: SiteWindow[] = l.windows.filter((w) => w.room === r).map((w) => ({ at: onLine(w.side, lineOf(q, w.side), (w.a + w.b) / 2), width: w.b - w.a, sill: w.y0, height: w.y1 - w.y0 }));
    const block = (t: Rect4, y0: number, y1: number): Obstacle => ({ rect: { x: (t[0] + t[2]) / 2, z: (t[1] + t[3]) / 2, hw: (t[2] - t[0]) / 2, hd: (t[3] - t[1]) / 2, yaw: 0 }, y0, y1 });
    const obstacles: Obstacle[] = [];
    const st = l.stair;
    if (st?.room === r) {
      const [sn, cs] = [Math.sin(st.yaw * DEG), Math.cos(st.yaw * DEG)];
      const fore: V2 = [st.at[0] - sn * 0.45, st.at[1] - cs * 0.45];
      obstacles.push(block(st.foot, 0, l.height), block([fore[0] - 0.47, fore[1] - 0.47, fore[0] + 0.47, fore[1] + 0.47], 0, 2));
    }
    const from = levels[k - 1]?.stair;
    if (from && overlap(from.hole, r.r)) obstacles.push(block([from.hole[0] - 0.1, from.hole[1] - 0.1, from.hole[2] + 0.1, from.hole[3] + 0.1], 0, l.height), block(from.exit, 0, 2));
    const layout = planLayout(r.template!, { polygon, doors, windows, obstacles, height: l.height }, seedOf(r.name, b.input.seed), {
      style: r.style ?? spec.style ?? 'hell',
      ...(r.accent ?? spec.accent ? { accent: r.accent ?? spec.accent } : {}),
      ...(r.beds ? { beds: r.beds } : {}), ...(r.bath ? { bath: r.bath } : {}), ...(r.max ? { max: r.max } : {}),
      light: !r.open,
    });
    b.inGroup(`${r.name} Möbel`, {}, () => { for (const p of layout.pieces) f.piece(p.piece, [p.anchor.x, l.y, p.anchor.z], p.anchor.yaw); });
    if (layout.skipped.length > 0) b.warn(`${r.name}: kein Platz für ${layout.skipped.join(', ')}.`);
  }

  function writeSite(title: string, levels: Level[]): void {
    const pre = `${b.input.program}_h${b.site.levels.length + 1}`;
    const w = (p: V2): V2 => { const v = b.world([p[0], 0, p[1]]); return [Math.round(v[0] * 1000) / 1000, Math.round(v[2] * 1000) / 1000]; };
    levels.forEach((l, k) => {
      const id = `${pre}_${k}`;
      b.site.levels.push({ id, name: `${title}: ${l.name}`.slice(0, 60), floorY: Math.round(b.world([0, l.y, 0])[1] * 1000) / 1000, height: l.height * b.scale });
      l.rooms.forEach((r, i) => {
        const q = r.open ? r.r : inset(r.r, INNER);
        b.site.zones.push({
          id: `${id}_r${i + 1}`, name: r.name.slice(0, 60), level: id, polygon: ([[q[0], q[1]], [q[2], q[1]], [q[2], q[3]], [q[0], q[3]]] as V2[]).map(w), use: r.use ?? r.template,
          doors: l.doors.filter((d) => d.rooms.includes(r)).slice(0, 8).map((d) => ({ at: w(onLine(d.side, lineOf(q, d.rooms[0] === r ? d.side : OPPOSITE[d.side]), (d.a + d.b) / 2)), width: (d.b - d.a) * b.scale })),
          windows: l.windows.filter((v) => v.room === r).slice(0, 16).map((v) => ({ at: w(onLine(v.side, lineOf(q, v.side), (v.a + v.b) / 2)), width: (v.b - v.a) * b.scale, sill: v.y0 * b.scale, height: (v.y1 - v.y0) * b.scale })),
        });
      });
    });
    // Treppenöffnungen im Boden des Geschosses darüber (nur achsparallele Häuser: der Bauplan kennt keine gedrehten Öffnungen)
    levels.forEach((l, k) => {
      const turned = Math.abs(Math.sin(b.yaw * DEG * 2)) > 1e-3;
      if (!l.stair || turned) return;
      const [p, q] = [w([l.stair.hole[0], l.stair.hole[1]]), w([l.stair.hole[2], l.stair.hole[3]])];
      b.site.openings.push({ id: `${pre}_t${k}`, name: 'Treppe', levels: [`${pre}_${k + 1}`], center: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], size: [Math.abs(q[0] - p[0]), Math.abs(q[1] - p[1])], shape: 'rect' });
    });
  }
  return house;
}
export type House = ReturnType<typeof createHouse>;
