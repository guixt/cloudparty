/** Grundfunktionen der Bauprogramme: Formen, Verteilen, Wege, Zufall. Alles arbeitet im aktuellen Bezugssystem des `Builder`. */
import type { FreeformShape, LoftSection, PathPoint } from '../../../shared/freeform';
import { PROGRAM_LIMITS } from '../../../shared/program';
import { polygonArea, pointInPolygon } from '../../../shared/site';
import type { EntitySpec, MediaSpec, Vec3 } from '../../../shared/types';
import { boardSize } from '../../world/media/helpers';
import { Builder, fail, material, place, size3, type GroupOpts, type Mat, type MoveOpts, type Opts } from './builder';
import { DEG, alongLine, clamp, lerp, lineDistance, mixColor, offsetLine, r4, shadeColor, smoothPoints, type Along, type V2 } from './math';

/** Unterkante der Bildfläche einer Tafel im Maßstab 1 (src/world/media/board.ts). */
const SCREEN_BOTTOM = 0.9;

type Outline = (V2 | PathPoint)[];
const pathPoints = (v: unknown, what: string): PathPoint[] => {
  if (!Array.isArray(v) || v.length < 2) return fail(`${what}: Punkte [[x, z], …] erwartet.`);
  return v.map((p): PathPoint => {
    if (Array.isArray(p)) {
      const q = place(p.length === 3 ? [p[0], p[2]] : p, what);
      return { p: [r4(q[0]), r4(q[2])] };
    }
    const o = p as PathPoint;
    const q = place(o?.p, what);
    return { p: [r4(q[0]), r4(q[2])], ...(typeof o.bulge === 'number' && o.bulge !== 0 ? { bulge: r4(o.bulge) } : {}) };
  });
};
export const flatLine = (v: unknown, what: string): V2[] => pathPoints(v, what).map((p) => p.p as V2);
const num = (v: unknown, what: string): number => (typeof v === 'number' && Number.isFinite(v) ? v : fail(`${what}: Zahl erwartet.`));
/** Dünnt einen Linienzug auf höchstens `max` Punkte aus. */
export const thin = <T>(list: T[], max: number): T[] => (list.length <= max ? list : Array.from({ length: max }, (_, i) => list[Math.round((i * (list.length - 1)) / (max - 1))]));

export function createBasics(b: Builder) {
  const rnd = (from = 0, to = 1): number => from + (to - from) * b.random();
  const int = (from: number, to: number): number => Math.floor(rnd(from, to + 1 - 1e-9));
  const chance = (p = 0.5): boolean => b.random() < p;
  function pick<T>(list: readonly T[]): T {
    if (!Array.isArray(list) || list.length === 0) return fail('pick: Liste mit mindestens einem Eintrag erwartet.');
    return list[Math.floor(b.random() * list.length)];
  }
  function shuffle<T>(list: readonly T[]): T[] {
    const out = [...list];
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(b.random() * (i + 1));
      [out[i], out[j]] = [out[j], out[i]];
    }
    return out;
  }

  // ---------------------------------------------------------------- Formen (Ort = Mitte der Unterseite)
  const box = (name: string, at: number[], size: Vec3, mat: Mat, o?: Opts) => b.solid('box', name, at, size, mat, o);
  const cyl = (name: string, at: number[], d: number, h: number, mat: Mat, o?: Opts) => b.solid('cylinder', name, at, [d, h, d], mat, o);
  const cone = (name: string, at: number[], d: number, h: number, mat: Mat, o?: Opts) => b.solid('cone', name, at, [d, h, d], mat, o);
  /** Kugel oder Ellipsoid; Ort = Mitte. */
  const ball = (name: string, center: number[], size: number | Vec3, mat: Mat, o: Opts = {}) => {
    const s = typeof size === 'number' ? ([size, size, size] as Vec3) : size3(size, name);
    return b.add('EntitySpec.sphere', name, place(center, name), b.rotOf(o, name), s, { material: material(mat) }, { solid: false, ...o });
  };
  const ring = (name: string, center: number[], d: number, mat: Mat, o: Opts & { thick?: number } = {}) => b.add('EntitySpec.torus', name, place(center, name), b.rotOf(o, name), [d, (d * (o.thick ?? 0.1)) / 0.3 / Math.max(0.01, d), d], { material: material(mat) }, { solid: false, ...o });
  const stick = (name: string, from: number[], to: number[], d: number, mat: Mat, o?: Opts) => b.stick('cylinder', name, from, to, d, mat, o);
  const beam = (name: string, from: number[], to: number[], size: number | V2, mat: Mat, o?: Opts) => b.stick('box', name, from, to, size, mat, o);
  const rbox = (name: string, at: number[], size: Vec3, radius: number, mat: Mat, o?: Opts) => b.free(name, at, { kind: 'rbox', size: size3(size, name).map(r4) as Vec3, radius: r4(Math.min(radius, Math.min(...size) / 2)), segments: 3 }, mat, o);
  const tube = (name: string, points: Vec3[], radius: number, mat: Mat, o: Opts & { radiusEnd?: number; closed?: boolean; sides?: number; straight?: boolean; segments?: number } = {}) => {
    if (!Array.isArray(points) || points.length < 2) return fail(`${name}: mindestens 2 Punkte [x, y, z].`);
    const path = thin(points.map((p) => place(p, name).map(r4) as Vec3), 200);
    return b.free(name, [0, 0, 0], { kind: 'tube', path, radius, ...(o.radiusEnd !== undefined ? { radiusEnd: o.radiusEnd } : {}), ...(o.closed ? { closed: true } : {}), smooth: !o.straight && points.length > 2, sides: o.sides ?? (radius < 0.04 ? 8 : 12), segments: o.segments ?? 4 }, mat, { solid: false, ...o });
  };
  const extrude = (name: string, at: number[], outline: Outline, height: number, mat: Mat, o: Opts & { bevel?: number; holes?: Outline[]; segments?: number } = {}) =>
    b.free(name, at, { kind: 'extrude', outline: thin(pathPoints(outline, name), 200), height: num(height, `${name}: Höhe`), ...(o.bevel ? { bevel: o.bevel, bevelSegments: 2 } : {}), ...(o.holes?.length ? { holes: o.holes.map((h) => pathPoints(h, `${name}: Loch`)) } : {}), segments: o.segments ?? 10 }, mat, o);
  const lathe = (name: string, at: number[], profile: V2[], mat: Mat, o: Opts & { segments?: number; sweep?: number; start?: number; ellipse?: number } = {}) =>
    b.free(name, at, { kind: 'lathe', profile: thin(profile, 200).map((p) => [r4(Math.max(0, num(p?.[0], name))), r4(num(p?.[1], name))] as V2), segments: o.segments ?? 32, ...(o.sweep !== undefined ? { sweepDeg: o.sweep } : {}), ...(o.start !== undefined ? { startDeg: o.start } : {}), ...(o.ellipse !== undefined ? { ellipse: o.ellipse } : {}) }, mat, o);
  const loft = (name: string, at: number[], sections: LoftSection[], mat: Mat, o: Opts & { sharp?: boolean; sides?: number } = {}) => b.free(name, at, { kind: 'loft', sections, smooth: !o.sharp, sides: o.sides ?? 28 }, mat, o);
  const surface = (name: string, at: number[], grid: Vec3[][], mat: Mat, o: Opts & { thickness?: number; degree?: 1 | 2 | 3; detail?: number } = {}) => b.free(name, at, { kind: 'patch', grid, degree: o.degree ?? 3, thickness: o.thickness ?? 0.05, subdivisions: [o.detail ?? 20, o.detail ?? 20] }, mat, o);
  /** Band (Wand, Weg, Kante) entlang einer Linie. */
  const strip = (name: string, line: Outline, o: Opts & { width: number; height: number; y?: number; closed?: boolean; segments?: number; wave?: { amplitude: number; length: number } }, mat: Mat) =>
    b.free(name, [0, 0, 0], { kind: 'sweep', path: thin(pathPoints(line, name), 200), ...(o.closed ? { closedPath: true } : {}), height: num(o.height, `${name}: height`), thickness: num(o.width, `${name}: width`), y0: o.y ?? 0, segments: o.segments ?? 8, ...(o.wave ? { wave: o.wave } : {}) }, mat, o);
  const freeform = (name: string, at: number[], shape: FreeformShape, mat: Mat, o?: Opts) => b.free(name, at, shape, mat, o);
  const prefab = (kind: string, name: string, at: number[], o?: Opts & { material?: Mat; scale?: Vec3; media?: MediaSpec }) => b.prefab(kind, name, at, o);
  const model = (name: string, at: number[], url: string, o: Opts & { scale?: number | Vec3 } = {}) => {
    if (typeof url !== 'string' || !/^https:\/\//.test(url)) return fail(`${name}: Modelladresse muss mit https:// beginnen.`);
    return b.prefab('model', name, at, { ...o, scale: typeof o.scale === 'number' ? [o.scale, o.scale, o.scale] : (o.scale ?? [1, 1, 1]), modelUrl: url });
  };
  const light = (at: number[], o: { color?: string; intensity?: number; range?: number; name?: string } = {}) => b.prefab('light', o.name ?? 'Licht', at, { material: { color: o.color ?? '#ffe3b5' }, solid: false, state: { intensity: clamp(o.intensity ?? 0.7, 0, 10), range: clamp(o.range ?? 10, 1, 100) * b.scale } });
  const water = (name: string, at: number[], size: V2, o: { color?: string; waves?: number; depth?: number; round?: boolean; height?: number } = {}) => b.prefab('water', name, at, { scale: [num(size?.[0], name), o.height ?? 1, num(size?.[1], name)], material: { color: o.color ?? '#3f9fb8' }, physics: 'trigger', state: { shape: o.round ? 'round' : 'rect', waves: o.waves ?? 0.2, depth: o.depth ?? 0.5, flow: 0.2 } });
  /** Tafel mit genau dieser Größe; Unterkante der Fläche auf `at`, Vorderseite +z. Mit `stand` auf Füßen. */
  const board = (name: string, at: number[], media: MediaSpec, size: V2, stand: boolean, o: Opts) => {
    const [w, h] = [num(size?.[0], name), num(size?.[1], name)];
    const base = boardSize(media.kind, w / h);
    const s = w / base.width;
    const p = place(at, name);
    return b.prefab(media.kind === 'text' ? 'media-text' : 'media-image', name, [p[0], p[1] - (stand ? 0 : SCREEN_BOTTOM * s), p[2]], { ...o, scale: [s, s, s], media, state: { aspect: w / h, ...(stand ? {} : { stand: false }) } });
  };
  const text = (name: string, at: number[], content: string, o: Opts & { size?: V2; stand?: boolean } = {}) => board(name, at, { kind: 'text', text: String(content).slice(0, 2000) }, o.size ?? [2, 1], o.stand === true, o);
  const image = (name: string, at: number[], url: string, o: Opts & { size?: V2; stand?: boolean } = {}) => {
    if (typeof url !== 'string' || !/^(https:\/\/|data:image\/)/.test(url)) return fail(`${name}: Bildadresse muss mit https:// oder data:image/ beginnen.`);
    return board(name, at, { kind: 'image', url }, o.size ?? [2, 1.5], o.stand === true, o);
  };
  const sound = (name: string, at: number[], url: string, o: { volume?: number; range?: number; loop?: boolean } = {}) => b.prefab('sound', name, at, { solid: false, state: { url, volume: clamp(o.volume ?? 0.6, 0, 1), range: o.range ?? 30, loop: o.loop !== false, playing: true } });
  const spawn = (at: number[], rotY = 0) => b.prefab('avatar-spawn', 'Startpunkt', at, { rotY, solid: false });

  // ---------------------------------------------------------------- Aufbau
  const group = (name: string, a: GroupOpts | (() => void), c?: () => void): void => (typeof a === 'function' ? b.inGroup(name, {}, a) : b.inGroup(name, a ?? {}, c as () => void));
  const at = (where: number[], rotY: number | (() => void), fn?: () => void): void => (typeof rotY === 'function' ? b.at(where, 0, rotY) : b.at(where, rotY, fn as () => void));
  const move = (m: MoveOpts, fn: () => void): void => b.move(m, fn);
  /** Wiederholt `fn(i, t)`; t läuft von 0 bis 1. */
  const times = (n: number, fn: (i: number, t: number) => void): void => {
    const k = Math.floor(num(n, 'times'));
    if (k > PROGRAM_LIMITS.entities) fail(`times: ${k} Wiederholungen sind zu viele.`);
    for (let i = 0; i < k; i++) fn(i, k > 1 ? i / (k - 1) : 0);
  };
  /** Teile im Kreis; `fn` baut mit +z nach außen. */
  const around = (n: number, r: number, fn: (i: number, deg: number) => void, o: { start?: number; sweep?: number; y?: number; inward?: boolean } = {}): void => times(n, (i) => {
    const sweep = o.sweep ?? 360;
    const deg = (o.start ?? 0) + (sweep / (sweep >= 360 ? n : Math.max(1, n - 1))) * i;
    b.at([r * Math.sin(deg * DEG), o.y ?? 0, r * Math.cos(deg * DEG)], deg + (o.inward ? 180 : 0), () => fn(i, deg));
  });
  const grid = (nx: number, nz: number, dx: number, dz: number, fn: (i: number, k: number) => void): void => times(nz, (k) => times(nx, (i) => b.at([(i - (nx - 1) / 2) * dx, 0, (k - (nz - 1) / 2) * dz], 0, () => fn(i, k))));
  /** Teile entlang einer Linie; `fn` baut mit +z in Laufrichtung, `side` = Abstand nach rechts. */
  const along = (line: V2[], step: number, fn: (i: number, p: Along) => void, o: { closed?: boolean; side?: number; rotY?: number; y?: number } = {}): void => {
    alongLine(flatLine(line, 'along'), num(step, 'along: Abstand'), o.closed).forEach((p, i) => b.at([p.p[0] + p.right[0] * (o.side ?? 0), o.y ?? 0, p.p[1] + p.right[1] * (o.side ?? 0)], p.yaw + (o.rotY ?? 0), () => fn(i, p)));
  };
  /** Links und rechts: baut `fn` zweimal, gespiegelte Seite um 180° gedreht. */
  const bothSides = (fn: (s: -1 | 1) => void): void => {
    fn(-1);
    fn(1);
  };

  // ---------------------------------------------------------------- Linien und Zahlen
  const curve = (points: number[][], o: { closed?: boolean; n?: number } = {}): number[][] => {
    if (!Array.isArray(points) || points.length < 2) return fail('curve: mindestens 2 Punkte.');
    return smoothPoints(points, o.closed === true, clamp(Math.round(o.n ?? 8), 1, 40)).map((p) => p.map(r4));
  };
  const shapeArgs = (what: string, r: unknown, n: unknown, c: unknown): void => { if (typeof r !== 'number' || !(r > 0) || typeof n !== 'number' || !(n >= 3) || !Array.isArray(c) || c.length !== 2) fail(`${what}: Radius (Zahl), Punktzahl und Mitte [x, z] erwartet.`); };
  const circle = (r: number, n = 48, c: V2 = [0, 0]): V2[] => { shapeArgs('circle(radius, punkte, [x, z])', r, n, c); return Array.from({ length: n }, (_, i) => [r4(c[0] + r * Math.sin((i / n) * 2 * Math.PI)), r4(c[1] + r * Math.cos((i / n) * 2 * Math.PI))]); };
  /** Unregelmäßiger Umriss (Teich, Beet, Insel). */
  const blob = (r: number, wobble = 0.15, n = 40, c: V2 = [0, 0]): V2[] => {
    shapeArgs('blob(radius, unruhe, punkte, [x, z])', r, n, c);
    const f = [rnd(0, 6.28), rnd(0, 6.28), rnd(0, 6.28)];
    return Array.from({ length: n }, (_, i) => {
      const t = (i / n) * 2 * Math.PI;
      const q = r * (1 + wobble * (0.6 * Math.sin(2 * t + f[0]) + 0.4 * Math.sin(3 * t + f[1]) + 0.2 * Math.sin(5 * t + f[2])));
      return [r4(c[0] + q * Math.sin(t)), r4(c[1] + q * Math.cos(t))];
    });
  };
  const rect = (w: number, d: number, c: V2 = [0, 0]): V2[] => [[c[0] - w / 2, c[1] - d / 2], [c[0] + w / 2, c[1] - d / 2], [c[0] + w / 2, c[1] + d / 2], [c[0] - w / 2, c[1] + d / 2]];
  const polar = (r: number, deg: number): V2 => [r4(r * Math.sin(deg * DEG)), r4(r * Math.cos(deg * DEG))];
  const offset = (line: V2[], d: number, closed = false): V2[] => offsetLine(flatLine(line, 'offset'), d, closed).map((p) => [r4(p[0]), r4(p[1])]);
  /** Weicher Zufall −1…1 über die Fläche. */
  const noise = (x: number, z = 0): number => {
    const h = (i: number, k: number) => { let v = Math.imul(i, 374761393) ^ Math.imul(k, 668265263) ^ Math.imul(b.input.seed + 11, 1274126177); v = Math.imul(v ^ (v >>> 13), 1274126177); return ((v ^ (v >>> 16)) >>> 0) / 4294967295; };
    const [i, k] = [Math.floor(x), Math.floor(z)];
    const s = (t: number) => t * t * (3 - 2 * t);
    const [u, v] = [s(x - i), s(z - k)];
    return lerp(lerp(h(i, k), h(i + 1, k), u), lerp(h(i, k + 1), h(i + 1, k + 1), u), v) * 2 - 1;
  };

  // ---------------------------------------------------------------- Flächen belegen und füllen
  type Area = { circle: [number, number, number] } | { polygon: V2[] } | { rect: [number, number, number, number] };
  const reserve = (a: { circle?: [number, number, number]; line?: V2[]; width?: number; closed?: boolean; polygon?: V2[] }): void => {
    if (a?.circle) b.reserveCircle(...a.circle);
    else if (a?.line) b.reserveLine(flatLine(a.line, 'reserve'), a.width ?? 1, a.closed);
    else if (a?.polygon) b.reservePolygon(flatLine(a.polygon, 'reserve'));
    else fail('reserve: {circle: [x, z, r]}, {line, width} oder {polygon} angeben.');
  };
  const isFree = (x: number, z: number, r = 0.5): boolean => b.isFree(x, z, r);
  const areaPolygon = (a: Area): V2[] | null => ('polygon' in a ? flatLine(a.polygon, 'scatter') : 'rect' in a ? [[a.rect[0], a.rect[1]], [a.rect[2], a.rect[1]], [a.rect[2], a.rect[3]], [a.rect[0], a.rect[3]]] : null);
  /** Sucht freie Plätze mit Abstand `r`, belegt sie und baut dort. Ergebnis: Anzahl der gefundenen Plätze. */
  const scatter = (n: number, r: number, area: Area, fn: (i: number, p: V2) => void, o: { rotate?: boolean; edge?: boolean } = {}): number => {
    const poly = areaPolygon(area);
    const c = 'circle' in area ? area.circle : null;
    if (!poly && !c) return fail('scatter: Fläche als {circle: [x, z, r]}, {rect: [x0, z0, x1, z1]} oder {polygon} angeben.');
    const xs = poly?.map((p) => p[0]) ?? [];
    const zs = poly?.map((p) => p[1]) ?? [];
    const box4 = poly ? [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] : [];
    let done = 0;
    for (let tries = 0; done < n && tries < Math.min(200_000, n * 60); tries++) {
      let p: V2;
      if (c) {
        const [q, t] = [Math.sqrt(b.random()) * Math.max(0, c[2] - (o.edge ? 0 : r)), b.random() * 2 * Math.PI];
        p = [c[0] + q * Math.sin(t), c[1] + q * Math.cos(t)];
      } else {
        p = [rnd(box4[0], box4[2]), rnd(box4[1], box4[3])];
        if (!pointInPolygon(p, poly!) || (!o.edge && lineDistance(p, poly!, true) < r)) continue;
      }
      if (!b.isFree(p[0], p[1], r)) continue;
      b.reserveCircle(p[0], p[1], r);
      const i = done++;
      b.at([p[0], 0, p[1]], o.rotate === false ? 0 : rnd(0, 360), () => fn(i, p));
    }
    return done;
  };

  return {
    rnd, int, chance, pick, shuffle, noise, times, around, grid, along, bothSides, curve, circle, blob, rect, polar, offset, reserve, isFree, scatter,
    box, cyl, cone, ball, ring, stick, beam, rbox, tube, extrude, lathe, loft, surface, strip, freeform, prefab, model, light, water, text, image, sound, spawn,
    group, at, move, mix: mixColor, shade: shadeColor, lerp, clamp,
    sin: (deg: number) => Math.sin(deg * DEG), cos: (deg: number) => Math.cos(deg * DEG),
    area: (p: V2[]) => Math.abs(polygonArea(p)),
  };
}
export type Basics = ReturnType<typeof createBasics>;
export type Obj = EntitySpec;
