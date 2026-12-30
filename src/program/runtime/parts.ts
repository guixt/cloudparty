/**
 * Bauteile für draußen: Pflanzen, Menschen, Wege, Wasser, Spielplatz, Verkehr, einfache Häuser.
 * Jedes Bauteil ist eine eigene Gruppe mit dem Ursprung am Boden und der Vorderseite nach +z.
 */
import type { MaterialSpec, Vec3 } from '../../../shared/types';
import { car as carPiece } from '../../site/templates/homeFurniture';
import { palette } from '../../site/templates/templates';
import type { Basics } from './basics';
import { flatLine, thin } from './basics';
import { fail, type Builder, type Mat } from './builder';
import { DEG, alongLine, offsetLine, type V2 } from './math';
import type { PieceApi } from './pieces';

const m = (color: string, o: Partial<MaterialSpec> = {}): MaterialSpec => ({ color, roughness: 0.85, ...o });
const BARK = m('#6d4c35');
const GREENS = ['#5d8f4e', '#6fa35a', '#4f7f49', '#83b069'];
const STONE = m('#b9b2a6', { roughness: 0.8 });
const WOOD = m('#a9784b', { roughness: 0.7 });
const DARK = m('#33373d', { metallic: 0.5, roughness: 0.45 });
const STEEL = m('#c3c9cd', { metallic: 0.5, roughness: 0.3 });
const GLOW: MaterialSpec = { color: '#fff1d6', emissive: '#ffd9a0', emissiveIntensity: 1.4 };
const SKIN = ['#f0c9ae', '#d9a583', '#a8714f', '#7a4c35', '#e8b898'];
const HAIR = ['#2b1d1a', '#4a2d20', '#7a4a2a', '#c99a5b', '#8d8580', '#e4ddd6'];
const CLOTHES = ['#f2ece2', '#d9574f', '#3f6fa8', '#e2a63a', '#5f9c94', '#8a5a9c', '#c97b4f', '#6b8f4e', '#37475a', '#e9a6a0'];
const TROUSERS = ['#39435c', '#574b42', '#22262c', '#8a7f6f', '#4d5a48'];
const BRIGHT = ['#d9483b', '#f0b02e', '#3f8fc4', '#5aa65a', '#9a5fb5', '#ef7f3a'];

export const TREE_KINDS = ['laub', 'rund', 'nadel', 'zypresse', 'palme', 'bluete', 'birke', 'weide'] as const;
export type TreeKind = (typeof TREE_KINDS)[number];

interface PersonOpts {
  pose?: 'steht' | 'geht' | 'sitzt' | 'winkt' | 'tanzt';
  height?: number;
  shirt?: Mat;
  trousers?: Mat;
  skirt?: boolean;
  skin?: Mat;
  hair?: Mat;
  /** Schrittdauer beim Gehen in Sekunden. */
  step?: number;
  /** Sitzhöhe bei pose „sitzt“. */
  seat?: number;
}

export function createParts(b: Builder, g: Basics, f: PieceApi) {
  const { group, at, box, cyl, cone, ball, stick, rbox, tube, extrude, lathe, strip, light, water, move, pick, rnd, chance, times, mix, shade } = g;

  // ---------------------------------------------------------------- Pflanzen

  const tree = (kind: TreeKind | TreeKind[] = 'laub', where: number[] = [0, 0], o: { height?: number; color?: string; name?: string } = {}): void => {
    const k = Array.isArray(kind) ? pick(kind) : kind;
    if (!TREE_KINDS.includes(k)) fail(`tree: Art „${String(k)}“ gibt es nicht (${TREE_KINDS.join(', ')}).`);
    const h = o.height ?? { laub: rnd(5, 7.5), rund: rnd(4, 5.5), nadel: rnd(6, 10), zypresse: rnd(5, 8), palme: rnd(5.5, 8), bluete: rnd(4, 5.5), birke: rnd(6, 9), weide: rnd(5, 6.5) }[k];
    group(o.name ?? { laub: 'Laubbaum', rund: 'Kugelbaum', nadel: 'Tanne', zypresse: 'Zypresse', palme: 'Palme', bluete: 'Blütenbaum', birke: 'Birke', weide: 'Weide' }[k], { at: where, rotY: rnd(0, 360) }, () => {
      const green = o.color ?? (k === 'bluete' ? pick(['#f3b6c6', '#f7cfd8', '#ec9ab2', '#fbe3e4']) : k === 'nadel' ? pick(['#3f6b45', '#476f4a']) : k === 'zypresse' ? '#3d6b46' : pick(GREENS));
      const leaf = (d = 0): MaterialSpec => m(shade(green, d));
      if (k === 'nadel') {
        cyl('Stamm', [0, 0], h * 0.05, h * 0.25, BARK);
        times(4, (i) => cone('Nadelkranz', [0, h * (0.14 + i * 0.2), 0], h * (0.46 - i * 0.09), h * 0.32, leaf(i * 0.04), { solid: i === 0 }));
        return;
      }
      if (k === 'zypresse') {
        cyl('Stamm', [0, 0], h * 0.035, h * 0.12, BARK);
        lathe('Krone', [0, h * 0.08, 0], [[0, 0], [h * 0.075, h * 0.05], [h * 0.105, h * 0.28], [h * 0.07, h * 0.65], [0, h * 0.92]], leaf(), { segments: 14 });
        return;
      }
      if (k === 'palme') {
        const bend = rnd(0.3, 0.9);
        tube('Stamm', [[0, 0, 0], [bend * 0.3, h * 0.35, 0], [bend * 0.75, h * 0.7, 0], [bend, h * 0.94, 0]], h * 0.026, m('#93714f'), { radiusEnd: h * 0.018, solid: true });
        at([bend, h * 0.94, 0], 0, () => {
          g.around(9, 0.05, (i) => frond(g, 'Wedel', h * 0.4, leaf((i % 3) * 0.06)), { start: rnd(0, 40) });
          times(3, (i) => ball('Kokosnuss', [Math.sin(i * 2.1) * 0.16, -0.12, Math.cos(i * 2.1) * 0.16], 0.17, m('#6b4a2e')));
        });
        return;
      }
      const birch = k === 'birke';
      const trunk = h * (k === 'rund' ? 0.45 : 0.4);
      tube('Stamm', [[0, 0, 0], [rnd(-0.08, 0.08), trunk * 0.5, rnd(-0.08, 0.08)], [0, trunk * 1.25, 0]], h * (birch ? 0.018 : 0.028), birch ? m('#e6e1d8') : BARK, { radiusEnd: h * 0.014, solid: true, sides: 8, segments: 3 });
      if (k === 'rund') {
        ball('Krone', [0, h * 0.7, 0], [h * 0.52, h * 0.56, h * 0.52], leaf(), { solid: true });
        return;
      }
      if (k !== 'birke') times(3, (i) => stick('Ast', [0, trunk * 0.85, 0], [Math.sin(i * 2.1) * h * 0.15, h * 0.58, Math.cos(i * 2.1) * h * 0.15], h * 0.02, BARK));
      const n = k === 'weide' ? 7 : 6;
      ball('Krone', [0, h * 0.72, 0], [h * (birch ? 0.3 : 0.44), h * (birch ? 0.46 : 0.42), h * (birch ? 0.3 : 0.44)], leaf(), {});
      times(n, (i) => {
        const a = i * 2.4 + rnd(0, 0.5);
        const r = h * (birch ? 0.1 : 0.19);
        const s = h * (birch ? rnd(0.18, 0.25) : rnd(0.24, 0.33));
        ball('Laub', [Math.sin(a) * r, h * (0.56 + (i / n) * (birch ? 0.32 : 0.26)), Math.cos(a) * r], [s, s * (k === 'weide' ? 1.5 : 0.85), s], leaf(rnd(-0.08, 0.14)));
      });
      if (k === 'weide') times(12, (i) => { const a = i * 0.5236; const r = h * 0.27; tube('Zweig', [[Math.sin(a) * r * 0.6, h * 0.72, Math.cos(a) * r * 0.6], [Math.sin(a) * r, h * 0.58, Math.cos(a) * r], [Math.sin(a) * r * 1.12, h * rnd(0.12, 0.25), Math.cos(a) * r * 1.12]], 0.09, leaf(0.05), { radiusEnd: 0.03, sides: 6, segments: 3 }); });
    });
  };
  const bush = (where: number[] = [0, 0], o: { size?: number; color?: string; flowers?: string } = {}): void => {
    const s = o.size ?? rnd(0.8, 1.4);
    group('Busch', { at: where, rotY: rnd(0, 360) }, () => {
      const c = o.color ?? pick(GREENS);
      times(4, (i) => ball('Laub', [Math.sin(i * 1.9) * s * 0.28 * (i ? 1 : 0), s * 0.36, Math.cos(i * 1.9) * s * 0.28 * (i ? 1 : 0)], [s * (i ? 0.62 : 0.85), s * (i ? 0.6 : 0.8), s * (i ? 0.62 : 0.85)], m(shade(c, i * 0.05))));
      if (o.flowers) times(7, (i) => ball('Blüte', [Math.sin(i * 2.4) * s * 0.4, s * rnd(0.4, 0.75), Math.cos(i * 2.4) * s * 0.4], s * 0.12, m(o.flowers as string)));
    });
  };
  const hedge = (line: V2[], o: { height?: number; width?: number; color?: string; closed?: boolean } = {}): void => {
    const [h, w] = [o.height ?? 1.1, o.width ?? 0.6];
    group('Hecke', {}, () => strip('Hecke', line, { width: w, height: h, closed: o.closed }, m(o.color ?? '#4f7f49', { roughness: 1, pattern: 'rauschen', patternColor: '#3e6a3c', uvScale: 2 })));
    b.reserveLine(flatLine(line, 'hedge'), w + 0.2, o.closed);
  };
  /** Beet: Umriss mit Einfassung, Erde und Blüten. */
  const flowerbed = (outline: V2[], o: { colors?: string[]; density?: number; border?: Mat; tulips?: boolean } = {}): void => {
    const colors = o.colors ?? ['#e2574f', '#f2c14e', '#f7f3ea', '#b569b8'];
    group('Blumenbeet', {}, () => {
      strip('Einfassung', outline, { solid: false, width: 0.12, height: 0.2, closed: true, segments: 1 }, o.border ?? STONE);
      extrude('Erde', [0, 0.01, 0], outline, 0.12, m('#5a4231', { roughness: 1 }), { solid: false, segments: 1 });
      const n = Math.min(160, Math.round(g.area(outline) * (o.density ?? 5)));
      const xs = outline.map((p) => p[0]), zs = outline.map((p) => p[1]);
      const inner = offsetLine(outline, 0, true);
      let done = 0;
      for (let t = 0; done < n && t < n * 8; t++) {
        const p: V2 = [rnd(Math.min(...xs), Math.max(...xs)), rnd(Math.min(...zs), Math.max(...zs))];
        if (!inPolygon(p, inner)) continue;
        done++;
        const h = rnd(0.25, 0.45);
        if (o.tulips !== false && chance(0.6)) stick('Stiel', [p[0], 0.1, p[1]], [p[0], 0.1 + h, p[1]], 0.02, m('#5d8f4e'));
        else ball('Blattwerk', [p[0], 0.18, p[1]], [0.3, 0.24, 0.3], m(pick(GREENS)));
        ball('Blüte', [p[0], 0.12 + h, p[1]], [0.13, 0.11, 0.13], m(pick(colors), { roughness: 0.6 }));
      }
    });
    b.reservePolygon(outline);
  };
  const rock = (where: number[] = [0, 0], size = 1, color = '#8f8c86'): void => {
    b.prefab('rock', 'Fels', [where[0], where.length > 2 ? where[1] : -size * 0.08, where[where.length - 1]], { scale: [size, size, size], rotY: rnd(0, 360), material: color });
  };

  // ---------------------------------------------------------------- Menschen (Vorderseite +z)

  const person = (where: number[] = [0, 0], rotY = 0, o: PersonOpts = {}): void => {
    const pose = o.pose ?? 'steht';
    if (!['steht', 'geht', 'sitzt', 'winkt', 'tanzt'].includes(pose)) fail(`person: pose „${String(pose)}“ gibt es nicht (steht, geht, sitzt, winkt, tanzt).`);
    const s = (o.height ?? rnd(1.6, 1.84)) / 1.75;
    const shirt = o.shirt ?? pick(CLOTHES);
    const legs = o.trousers ?? pick(TROUSERS);
    const skin = o.skin ?? pick(SKIN);
    const hair = o.hair ?? pick(HAIR);
    const skirt = o.skirt ?? (pose !== 'sitzt' && chance(0.3));
    const period = (o.step ?? rnd(0.95, 1.1)) * Math.sqrt(s);
    const phase = rnd();
    group('Person', { at: where, rotY, scale: s }, () => {
      const limb = (name: string, a: Vec3, c: Vec3, d: number, mat: Mat, sign: number, angle: number): void => {
        const part = () => { stick(name, a, c, d, mat); };
        if (pose === 'geht') move({ axis: [1, 0, 0], angle: angle * sign, pivot: a, period, phase }, part);
        else part();
      };
      const head = (y: number, z = 0): void => {
        ball('Kopf', [0, y, z], [0.19, 0.24, 0.21], skin);
        ball('Haar', [0, y + 0.045, z - 0.03], 0.216, hair);
        if (chance(0.35)) ball('Zopf', [0, y - 0.02, z - 0.14], [0.1, 0.22, 0.1], hair);
        cyl('Hals', [0, y - 0.19, z - 0.01], 0.09, 0.12, skin, { solid: false });
      };
      if (pose === 'sitzt') {
        at([0, (o.seat ?? 0.45) / s - 0.45, 0], 0, () => {
          ball('Rumpf', [0, 0.76, -0.02], [0.38, 0.66, 0.26], shirt);
          for (const x of [-1, 1]) {
            stick('Oberschenkel', [x * 0.09, 0.5, 0], [x * 0.1, 0.5, 0.42], 0.14, legs);
            stick('Unterschenkel', [x * 0.1, 0.5, 0.42], [x * 0.1, 0.06, 0.46], 0.11, legs);
            rbox('Schuh', [x * 0.1, 0, 0.5], [0.1, 0.08, 0.26], 0.03, '#2c2a2b', { solid: false });
            stick('Arm', [x * 0.19, 0.98, 0], [x * 0.17, 0.6, 0.3], 0.08, shirt);
            ball('Hand', [x * 0.17, 0.58, 0.33], 0.085, skin);
          }
          head(1.24);
        });
        return;
      }
      const body = () => {
        for (const x of [-1, 1]) {
          limb('Bein', [x * 0.09, 0.84, 0], [x * 0.09, 0.07, 0], skirt ? 0.1 : 0.135, skirt ? skin : legs, x, 24);
          const shoe = () => { rbox('Schuh', [x * 0.09, 0, 0.04], [0.1, 0.08, 0.26], 0.03, '#2c2a2b', { solid: false }); };
          if (pose === 'geht') move({ axis: [1, 0, 0], angle: 24 * x, pivot: [x * 0.09, 0.84, 0], period, phase }, shoe);
          else shoe();
        }
        if (skirt) lathe('Rock', [0, 0.46, 0], [[0.23, 0], [0.13, 0.5], [0, 0.5]], shirt, { segments: 18, solid: false });
        ball('Rumpf', [0, 1.1, 0], [0.38, 0.66, 0.25], shirt);
        head(1.58);
        for (const x of [-1, 1]) {
          if ((pose === 'winkt' && x === 1) || pose === 'tanzt') {
            const arm = () => { stick('Arm', [x * 0.18, 1.32, 0], [x * 0.42, 1.72, 0.05], 0.08, shirt); ball('Hand', [x * 0.44, 1.77, 0.05], 0.09, skin); };
            move({ axis: [0, 0, 1], angle: 18, pivot: [x * 0.18, 1.32, 0], period: pose === 'winkt' ? 0.9 : 1.2, phase: phase + (x > 0 ? 0.5 : 0) }, arm);
          } else {
            limb('Arm', [x * 0.2, 1.32, 0], [x * 0.27, 0.84, 0.06], 0.08, shirt, -x, 20);
            const hand = () => { ball('Hand', [x * 0.275, 0.8, 0.07], 0.085, skin); };
            if (pose === 'geht') move({ axis: [1, 0, 0], angle: -20 * x, pivot: [x * 0.2, 1.32, 0], period, phase }, hand);
            else hand();
          }
        }
      };
      if (pose === 'tanzt') move({ axis: [0, 1, 0], angle: 22, slide: [0, 0.05, 0], period: 1.2, phase }, body);
      else body();
    });
  };
  const child = (where: number[] = [0, 0], rotY = 0, o: PersonOpts = {}): void => person(where, rotY, { height: rnd(1.05, 1.35), step: 0.8, ...o });
  /** Lässt, was `fn` baut (Blick nach +z, Ursprung am Boden), auf einem geschlossenen Rundweg laufen. */
  const walk = (route: number[][], o: { speed?: number; start?: number; side?: number; reverse?: boolean }, fn: () => void): void => {
    if (!Array.isArray(route) || route.length < 3) fail('walk: Rundweg mit mindestens 3 Punkten [x, z] angeben.');
    const base = route.map((p) => (p.length === 3 ? (p as Vec3) : ([p[0], 0, p[1]] as Vec3)));
    let pts = thin(o.reverse ? [...base].reverse() : base, 60);
    if (o.side) {
      const flat = offsetLine(pts.map((p) => [p[0], p[2]] as V2), o.side, true);
      pts = pts.map((p, i) => [flat[i][0], p[1], flat[i][1]]);
    }
    const n = pts.length;
    const start = Math.floor(((((o.start ?? 0) % 1) + 1) % 1) * n);
    pts = [...pts.slice(start), ...pts.slice(0, start)];
    const [prev, next] = [pts[n - 1], pts[1]];
    move({ path: pts, speed: o.speed ?? 1.2 }, () => at(pts[0], Math.atan2(next[0] - prev[0], next[2] - prev[2]) / DEG, fn));
  };
  /** Mehrere Spaziergänger verteilt auf einem Rundweg, in beide Richtungen. */
  const walkers = (n: number, route: number[][], o: { side?: number; speed?: number; children?: number } = {}): void => times(n, (i) => {
    const speed = (o.speed ?? 1.2) * rnd(0.85, 1.15);
    const small = chance(o.children ?? 0.15);
    walk(route, { speed, start: (i + rnd(0, 0.6)) / n, side: o.side ?? 0.7, reverse: i % 2 === 1 }, () => (small ? child : person)([0, 0], 0, { pose: 'geht', step: 1.15 / Math.max(0.5, speed) }));
  });

  // ---------------------------------------------------------------- Wege, Plätze, Wasser

  /** Weg entlang einer Linie; belegt seine Fläche für scatter. */
  const path = (line: number[][], width = 2.2, o: { material?: Mat; edge?: Mat | false; closed?: boolean; smooth?: boolean; height?: number } = {}): V2[] => {
    const raw = flatLine(line, 'path');
    const pts = (o.smooth === false ? raw : g.curve(raw, { closed: o.closed, n: 6 })) as V2[];
    const h = o.height ?? 0.05;
    group('Weg', {}, () => {
      strip('Weg', pts, { width, height: h, closed: o.closed, segments: 1 }, o.material ?? m('#c9b394', { roughness: 0.95 }));
      if (o.edge !== false) for (const s of [-1, 1]) strip('Wegkante', offsetLine(thin(pts, 190), (s * (width + 0.1)) / 2, o.closed), { solid: false, width: 0.1, height: h + 0.04, closed: o.closed, segments: 1 }, o.edge ?? STONE);
    });
    b.reserveLine(pts, width + 0.3, o.closed);
    return pts;
  };
  const plaza = (r: number, where: number[] = [0, 0], o: { material?: Mat; edge?: Mat } = {}): void => {
    group('Platz', { at: where }, () => {
      cyl('Platz', [0, 0], r * 2, 0.06, o.material ?? m('#cdbb9f', { roughness: 0.9 }));
      lathe('Platzkante', [0, 0], [[r, 0], [r + 0.18, 0], [r + 0.18, 0.09], [r, 0.09], [r, 0]], o.edge ?? STONE, { segments: 64, solid: false });
    });
    b.reserveCircle(where[0], where[where.length - 1], r + 0.3);
  };
  const pond = (where: number[], size: number | V2, o: { color?: string; lilies?: number; reeds?: number; stones?: boolean } = {}): void => {
    const [w, d] = typeof size === 'number' ? [size, size] : size;
    group('Teich', { at: where }, () => {
      water('Teichwasser', [0, 0.02, 0], [w, d], { color: o.color ?? '#3f8fa3', round: true, waves: 0.12, depth: 0.7 });
      const edge = (a: number, k: number): V2 => [Math.sin(a) * (w / 2) * k, Math.cos(a) * (d / 2) * k];
      const around = Math.PI * (w + d) * 0.5;
      if (o.stones !== false) times(Math.min(70, Math.round(around / 0.75)), (i) => { const n = Math.min(70, Math.round(around / 0.75)); const p = edge((i / n) * 2 * Math.PI, 1.03); const s = rnd(0.5, 0.85); ball('Uferstein', [p[0], 0.05, p[1]], [s, s * 0.55, s * 0.8], shade('#a39b8e', rnd(-0.15, 0.2)), { rotY: rnd(0, 180) }); });
      times(o.lilies ?? Math.round(w * d * 0.06), () => { const p = edge(rnd(0, 6.28), rnd(0.2, 0.8)); cyl('Seerosenblatt', [p[0], 0.075, p[1]], rnd(0.4, 0.65), 0.015, '#5c9457', { solid: false }); if (chance(0.45)) ball('Seerose', [p[0], 0.13, p[1]], [0.2, 0.13, 0.2], pick(['#f6d3df', '#ffffff', '#f3b6c6'])); });
      times(o.reeds ?? Math.round(around * 0.5), () => { const p = edge(rnd(0, 6.28), rnd(0.93, 1.06)); const h = rnd(0.9, 1.7); stick('Schilf', [p[0], 0, p[1]], [p[0] + rnd(-0.12, 0.12), h, p[1] + rnd(-0.12, 0.12)], 0.035, m('#7f9a55')); if (chance(0.4)) ball('Schilfkolben', [p[0], h * 0.98, p[1]], [0.07, 0.24, 0.07], '#6b4428'); });
    });
    b.reserveCircle(where[0], where[where.length - 1], Math.max(w, d) / 2 + 0.6);
  };
  const fountain = (where: number[] = [0, 0], o: { size?: number; material?: Mat } = {}): void => {
    const s = (o.size ?? 4) / 4;
    const stone = o.material ?? m('#e6dfd3', { roughness: 0.45 });
    group('Brunnen', { at: where, scale: s }, () => {
      lathe('Becken', [0, 0], [[0, 0], [2, 0], [2.05, 0.45], [1.98, 0.55], [1.8, 0.55], [1.78, 0.12], [0, 0.12]], stone, { segments: 56 });
      cyl('Wasser', [0, 0.36, 0], 3.58, 0.03, { color: '#7fc0d0', alpha: 0.75, roughness: 0.05, reflect: 0.6 }, { solid: false });
      lathe('Schale', [0, 0.1, 0], [[0, 0], [0.4, 0], [0.2, 0.25], [0.16, 1.1], [0.95, 1.35], [0.98, 1.42], [0.85, 1.42], [0.1, 1.24], [0, 1.24]], stone, { segments: 40 });
      cyl('Wasserspiegel', [0, 1.46, 0], 1.7, 0.02, { color: '#9bd3de', alpha: 0.8, roughness: 0.05 }, { solid: false });
      const jet: MaterialSpec = { color: '#dff3f8', alpha: 0.55, roughness: 0.1 };
      move({ slide: [0, 0.07, 0], period: 1.3 }, () => {
        times(8, (i) => at([0, 0], i * 45, () => tube('Wasserstrahl', [[0, 1.5, 0.05], [0, 2.35, 0.35], [0, 2.2, 0.7], [0, 1.5, 0.9]], 0.022, jet, { sides: 6 })));
        stick('Wasserstrahl', [0, 1.4, 0], [0, 2.6, 0], 0.05, jet);
      });
      times(12, (i) => { const a = i * 30 * DEG; tube('Wasserschleier', [[Math.sin(a) * 0.95, 1.5, Math.cos(a) * 0.95], [Math.sin(a) * 1.15, 1.2, Math.cos(a) * 1.15], [Math.sin(a) * 1.25, 0.4, Math.cos(a) * 1.25]], 0.02, jet, { sides: 6, segments: 3 }); });
    });
    b.reserveCircle(where[0], where[where.length - 1], 2.4 * s);
  };
  /** Bogenbrücke von a nach b. */
  const bridge = (from: number[], to: number[], o: { width?: number; rise?: number; material?: Mat; rail?: Mat } = {}): void => {
    const [a, c] = flatLine([from, to], 'bridge');
    const L = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const [w, r] = [o.width ?? 2.4, o.rise ?? L * 0.14];
    const wood = o.material ?? WOOD;
    const y = (t: number) => 0.08 + r * Math.sin(Math.PI * t);
    group('Brücke', { at: a, rotY: Math.atan2(c[0] - a[0], c[1] - a[1]) / DEG }, () => {
      const n = Math.max(6, Math.round(L / 0.45));
      times(n, (i) => { const t = (i + 0.5) / n; const slope = Math.atan((r * Math.PI * Math.cos(Math.PI * t)) / L) / DEG; box('Bohle', [0, y(t) - 0.08, t * L], [w, 0.09, (L / n) * 1.02 / Math.cos(slope * DEG)], wood, { rot: [-slope, 0, 0] }); });
      for (const s of [-1, 1]) {
        const line = (d: number): Vec3[] => Array.from({ length: 11 }, (_, i) => [s * (w / 2 - 0.05), y(i / 10) + d, (i / 10) * L]);
        tube('Träger', line(-0.18), 0.09, wood);
        tube('Handlauf', line(0.95), 0.045, o.rail ?? wood, { solid: true });
        const k = Math.max(3, Math.round(L / 1.2));
        times(k + 1, (i) => stick('Geländerpfosten', [s * (w / 2 - 0.05), y(i / k) - 0.1, (i / k) * L], [s * (w / 2 - 0.05), y(i / k) + 0.97, (i / k) * L], 0.07, o.rail ?? wood));
      }
    });
    b.reserveLine([a, c], w + 0.6);
  };

  // ---------------------------------------------------------------- Ausstattung

  const lamp = (where: number[] = [0, 0], o: { height?: number; light?: boolean; style?: 'modern' | 'klassisch'; material?: Mat } = {}): void => {
    const h = o.height ?? 3.6;
    const metal = o.material ?? DARK;
    group('Laterne', { at: where }, () => {
      cyl('Sockel', [0, 0], 0.26, 0.18, metal);
      cyl('Mast', [0, 0], 0.09, h - 0.3, metal);
      if (o.style === 'klassisch') { lathe('Laternenglas', [0, h - 0.34, 0], [[0.1, 0], [0.18, 0.36], [0, 0.36]], GLOW, { segments: 6, solid: false }); lathe('Laternendach', [0, h + 0.02, 0], [[0.22, 0], [0.05, 0.16], [0, 0.24]], metal, { segments: 6, solid: false }); }
      else ball('Leuchtkugel', [0, h - 0.15, 0], 0.36, GLOW);
      if (o.light !== false) light([0, h - 0.1, 0.02], { intensity: 0.5, range: h * 2.6 });
    });
  };
  const bench = (where: number[] = [0, 0], rotY = 0, o: { length?: number; material?: Mat; people?: number } = {}): void => {
    const L = o.length ?? 1.8;
    const wood = o.material ?? WOOD;
    group('Parkbank', { at: where, rotY }, () => {
      times(4, (i) => rbox('Sitzlatte', [0, 0.41, -0.18 + i * 0.12], [L, 0.04, 0.1], 0.012, wood));
      times(3, (i) => rbox('Rückenlatte', [0, 0.54 + i * 0.13, -0.27 - i * 0.03], [L, 0.1, 0.03], 0.012, wood));
      for (const s of [-1, 1]) tube('Gestell', [[s * (L / 2 - 0.2), 0, 0.2], [s * (L / 2 - 0.2), 0.4, 0.2], [s * (L / 2 - 0.2), 0.39, -0.22], [s * (L / 2 - 0.2), 0.9, -0.36]], 0.025, DARK, { straight: true });
      for (const s of [-1, 1]) stick('Bankbein', [s * (L / 2 - 0.2), 0, -0.26], [s * (L / 2 - 0.2), 0.4, -0.2], 0.05, DARK);
    });
    if (o.people) times(o.people, (i) => at(where, rotY, () => person([(i - (o.people! - 1) / 2) * 0.62, 0.0, -0.02], rnd(-12, 12), { pose: 'sitzt', seat: 0.46 })));
  };
  const bin = (where: number[] = [0, 0]): void => group('Papierkorb', { at: where }, () => { cyl('Papierkorb', [0, 0], 0.42, 0.8, DARK); lathe('Rand', [0, 0.78, 0], [[0.17, 0], [0.23, 0], [0.23, 0.06], [0.17, 0.06], [0.17, 0]], STEEL, { solid: false, segments: 20 }); });
  const fence = (line: V2[], o: { height?: number; material?: Mat; closed?: boolean; style?: 'latten' | 'pfosten' } = {}): void => {
    const pts = flatLine(line, 'fence');
    const h = o.height ?? 1;
    const mat = o.material ?? m('#efe9de');
    group('Zaun', {}, () => {
      alongLine(pts, 2, o.closed).forEach((p) => box('Zaunpfosten', [p.p[0], 0, p.p[1]], [0.1, h + 0.1, 0.1], mat, { rotY: p.yaw }));
      for (const y of [h * 0.25, h * 0.75]) strip('Querlatte', pts, { width: 0.04, height: 0.09, y, closed: o.closed, segments: 1 }, mat);
      if (o.style !== 'pfosten') alongLine(pts, 0.22, o.closed).forEach((p) => box('Latte', [p.p[0] + p.right[0] * 0.03, 0.06, p.p[1] + p.right[1] * 0.03], [0.02, h, 0.1], mat, { rotY: p.yaw, solid: false }));
    });
    b.reserveLine(pts, 0.4, o.closed);
  };
  const parasol = (where: number[] = [0, 0], o: { color?: string; chairs?: number; people?: number } = {}): void => {
    group('Cafétisch', { at: where }, () => {
      cyl('Tischplatte', [0, 0.71, 0], 1.0, 0.035, WOOD); lathe('Tischfuß', [0, 0], [[0.28, 0], [0.28, 0.04], [0.04, 0.08], [0.04, 0.71]], DARK, { segments: 20 }); stick('Schirmstange', [0, 0, 0], [0, 2.5, 0], 0.05, WOOD);
      const c = o.color ?? pick(BRIGHT);
      lathe('Schirm', [0, 2.12, 0], [[1.35, 0], [0.7, 0.3], [0, 0.46]], m(c), { segments: 8, solid: false });
      const n = o.chairs ?? 4;
      times(n, (i) => at([0, 0], (360 / n) * i, () => { at([0, 0, 0.85], 180, () => { box('Sitz', [0, 0.43, 0], [0.44, 0.04, 0.42], m(c)); box('Lehne', [0, 0.5, -0.2], [0.44, 0.4, 0.035], m(c)); for (const x of [-0.18, 0.18]) for (const z of [-0.17, 0.17]) stick('Stuhlbein', [x, 0, z], [x, 0.43, z], 0.025, DARK); }); }));
      times(n, (i) => { cyl('Tasse', [Math.sin(i * 1.57) * 0.3, 0.745, Math.cos(i * 1.57) * 0.3], 0.08, 0.08, '#fbf8f2', { solid: false }); });
    });
    times(Math.min(o.people ?? 0, o.chairs ?? 4), (i) => { const a = (360 / (o.chairs ?? 4)) * i; at(where, 0, () => person([Math.sin(a * DEG) * 0.85, Math.cos(a * DEG) * 0.85], a + 180, { pose: 'sitzt' })); });
    b.reserveCircle(where[0], where[where.length - 1], 1.6);
  };

  // ---------------------------------------------------------------- Spielplatz und Fahrgeschäfte

  const swing = (where: number[] = [0, 0], rotY = 0, o: { seats?: number; children?: boolean; color?: string } = {}): void => {
    const n = o.seats ?? 2;
    const w = n * 1.5 + 0.8;
    group('Schaukel', { at: where, rotY }, () => {
      const c = m(o.color ?? pick(BRIGHT), { roughness: 0.4 });
      stick('Querbalken', [-w / 2, 2.4, 0], [w / 2, 2.4, 0], 0.12, c);
      for (const s of [-1, 1]) for (const z of [-0.9, 0.9]) stick('Strebe', [(s * w) / 2, 2.42, 0], [s * (w / 2 + 0.12), 0, z], 0.1, c, { solid: true });
      times(n, (i) => {
        const x = (i - (n - 1) / 2) * 1.5;
        move({ axis: [1, 0, 0], angle: rnd(24, 36), pivot: [x, 2.35, 0], period: 2.9, phase: i * 0.37 }, () => {
          for (const s of [-0.24, 0.24]) stick('Kette', [x + s, 2.35, 0], [x + s, 0.5, 0], 0.02, STEEL);
          box('Schaukelsitz', [x, 0.47, 0], [0.56, 0.05, 0.24], '#333940', { solid: false });
          if (o.children !== false) child([x, 0.24, 0], 0, { pose: 'sitzt', seat: 0.26 });
        });
      });
    });
    b.reserveCircle(where[0], where[where.length - 1], Math.max(2.8, w / 2 + 0.6));
  };
  const slide = (where: number[] = [0, 0], rotY = 0, o: { height?: number; color?: string } = {}): void => {
    const h = o.height ?? 2;
    group('Rutsche', { at: where, rotY }, () => {
      const c = m(o.color ?? pick(BRIGHT), { roughness: 0.25, clearcoat: 0.6 });
      box('Podest', [0, h - 0.06, -0.6], [1.1, 0.08, 1.1], WOOD);
      for (const x of [-0.5, 0.5]) for (const z of [-1.1, -0.1]) box('Pfosten', [x, 0, z], [0.1, h + 0.95, 0.1], WOOD);
      for (const x of [-0.5, 0.5]) stick('Handlauf', [x, h + 0.8, -1.1], [x, h + 0.8, -0.1], 0.06, c);
      cone('Dach', [0, h + 0.95, -0.6], 1.9, 0.8, c);
      times(Math.round(h / 0.3), (i) => box('Leitersprosse', [0, 0.25 + i * 0.3, -1.2], [0.7, 0.05, 0.08], WOOD));
      const L = h * 1.7;
      g.surface('Rutschbahn', [0, 0, 0], [0, 0.2, 0.75, 1].map((t) => { const y = h * (1 - t) * (t < 0.3 ? 1 : 0.86) + 0.28 * t; const z = t * L; return [[-0.34, y + 0.2, z], [-0.3, y - 0.06, z], [0.3, y - 0.06, z], [0.34, y + 0.2, z]] as Vec3[]; }), c, { thickness: 0.04, detail: 14 });
    });
    b.reserveCircle(where[0], where[where.length - 1], h * 1.3 + 1);
  };
  const seesaw = (where: number[] = [0, 0], rotY = 0, o: { children?: boolean } = {}): void => {
    group('Wippe', { at: where, rotY }, () => {
      cone('Bock', [0, 0], 0.6, 0.62, DARK);
      move({ axis: [1, 0, 0], angle: 13, pivot: [0, 0.6, 0], period: 2.6 }, () => {
        rbox('Balken', [0, 0.56, 0], [0.24, 0.1, 3.4], 0.03, pick(BRIGHT), { solid: false });
        for (const s of [-1, 1]) { stick('Griff', [-0.16, 0.92, s * 1.1], [0.16, 0.92, s * 1.1], 0.035, STEEL); stick('Griffstange', [0, 0.62, s * 1.1], [0, 0.92, s * 1.1], 0.035, STEEL); if (o.children !== false) child([0, 0.42, s * 1.42], s > 0 ? 180 : 0, { pose: 'sitzt', seat: 0.24 }); }
      });
    });
    b.reserveCircle(where[0], where[where.length - 1], 2.2);
  };
  const sandbox = (where: number[] = [0, 0], size = 3): void => {
    group('Sandkasten', { at: where }, () => {
      for (const [i, s] of [[0, 1], [0, -1], [1, 1], [1, -1]]) rbox('Rand', i ? [(s * size) / 2, 0, 0] : [0, 0, (s * size) / 2], i ? [0.24, 0.28, size + 0.24] : [size + 0.24, 0.28, 0.24], 0.03, WOOD);
      box('Sand', [0, 0], [size, 0.15, size], '#ecd9a6');
      times(2, () => cone('Sandburg', [rnd(-0.3, 0.3) * size, 0.14, rnd(-0.3, 0.3) * size], 0.55, 0.32, '#e2cb92', { solid: false }));
      cyl('Eimer', [size * 0.2, 0.15, size * 0.1], 0.2, 0.2, pick(BRIGHT), { solid: false });
      child([-size * 0.2, 0.0, size * 0.15], rnd(0, 360), { pose: 'sitzt', seat: 0.2 });
    });
    b.reserveCircle(where[0], where[where.length - 1], size * 0.8);
  };
  const carousel = (where: number[] = [0, 0], o: { size?: number; seats?: number; seconds?: number; colors?: V2 | string[] } = {}): void => {
    const R = (o.size ?? 7) / 2;
    const n = o.seats ?? 8;
    const spin = 360 / (o.seconds ?? 18);
    const [c1, c2] = (o.colors as string[] | undefined) ?? ['#d9483b', '#f4e6c8'];
    group('Karussell', { at: where }, () => {
      cyl('Sockel', [0, 0], R * 2 + 0.3, 0.28, STONE);
      cyl('Mittelsäule', [0, 0.28, 0], 0.7, 3.1, c2);
      move({ axis: [0, 1, 0], spin, pivot: [0, 0, 0] }, () => {
        cyl('Drehscheibe', [0, 0.29, 0], R * 2, 0.08, WOOD, { solid: false });
        times(16, (i) => lathe('Dachsegment', [0, 3.35, 0], [[R + 0.15, 0], [R * 0.45, 0.85], [0, 1.45]], i % 2 ? c1 : c2, { start: i * 22.5, sweep: 22.5, segments: 3, solid: false }));
        lathe('Dachkranz', [0, 3.05, 0], [[R + 0.12, 0], [R + 0.2, 0], [R + 0.2, 0.36], [R + 0.12, 0.36], [R + 0.12, 0]], c1, { segments: 48, solid: false });
        times(16, (i) => ball('Lämpchen', [Math.sin(i * 22.5 * DEG) * (R + 0.22), 3.2, Math.cos(i * 22.5 * DEG) * (R + 0.22)], 0.11, GLOW));
        ball('Spitze', [0, 4.95, 0], 0.32, { color: '#e2b04a', metallic: 0.5, roughness: 0.3 });
      });
      times(n, (i) => {
        const a = (360 / n) * i;
        const r = R * 0.74;
        const p: V2 = [Math.sin(a * DEG) * r, Math.cos(a * DEG) * r];
        // Drehen und Auf und Ab zugleich: außen die Scheibe, innen der Hub
        move({ axis: [0, 1, 0], spin, pivot: [0, 0, 0], slide: [0, 0.16, 0], period: 3.2, phase: i / 3 }, () => {
          stick('Stange', [p[0], 0.75, p[1]], [p[0], 3.05, p[1]], 0.05, { color: '#e2b04a', metallic: 0.5, roughness: 0.3 });
          at([p[0], 0.7, p[1]], a - 90, () => horse(g, pick(['#f7f1e6', '#c98f5a', '#5a4238', '#d9c1a3']), pick(BRIGHT)));
        });
      });
      light([0, 2.8, R * 0.6], { intensity: 0.6, range: R * 3 });
    });
    b.reserveCircle(where[0], where[where.length - 1], R + 1);
  };
  const ferrisWheel = (where: number[] = [0, 0], rotY = 0, o: { size?: number; cabins?: number; seconds?: number } = {}): void => {
    const R = (o.size ?? 14) / 2;
    const n = o.cabins ?? 10;
    const spin = 360 / (o.seconds ?? 60);
    const hub = R + 1.6;
    group('Riesenrad', { at: where, rotY }, () => {
      const c = m('#f4efe6', { metallic: 0.2, roughness: 0.4 });
      for (const z of [-0.9, 0.9]) for (const s of [-1, 1]) stick('Stütze', [0, hub, z], [s * R * 0.55, 0, z * 1.8], 0.24, c, { solid: true });
      stick('Achse', [0, hub, -1.05], [0, hub, 1.05], 0.4, DARK);
      move({ axis: [0, 0, 1], spin, pivot: [0, hub, 0] }, () => {
        for (const z of [-0.6, 0.6]) { tube('Radkranz', g.circle(R, 48).map((p) => [p[0], hub + p[1], z] as Vec3), 0.08, c, { closed: true, sides: 8, segments: 1 }); times(n, (i) => { const a = (360 / n) * i * DEG; stick('Speiche', [0, hub, z], [Math.sin(a) * R, hub + Math.cos(a) * R, z], 0.07, c); }); }
        times(n, (i) => { const a = (360 / n) * i * DEG; stick('Querstange', [Math.sin(a) * R, hub + Math.cos(a) * R, -0.6], [Math.sin(a) * R, hub + Math.cos(a) * R, 0.6], 0.08, DARK); });
      });
      // Kugelgondeln drehen sich mit dem Rad; durch die Kugelform fällt das nicht auf
      times(n, (i) => {
        const a = (360 / n) * i;
        const color = BRIGHT[i % BRIGHT.length];
        move({ axis: [0, 0, 1], spin, pivot: [0, hub, 0] }, () => at([Math.sin(a * DEG) * R, hub + Math.cos(a * DEG) * R, 0], 0, () => { ball('Gondel', [0, 0, 0], [1.15, 1.15, 1.0], m(color, { roughness: 0.3, clearcoat: 0.6 })); ball('Gondelfenster', [0, 0, 0], [0.9, 0.9, 1.08], { color: '#26323c', roughness: 0.1, reflect: 0.5 }); }));
      });
    });
    b.reserveCircle(where[0], where[where.length - 1], R * 0.8 + 1);
  };

  // ---------------------------------------------------------------- Fahrzeuge, Himmel

  const car = (where: number[] = [0, 0], rotY = 0, o: { color?: string } = {}): void => at(where, rotY, () => f.piece(carPiece(palette('hell', '#444444'), { color: o.color ?? pick(BRIGHT) }), [0, 0], 0));
  const boat = (where: number[] = [0, 0], rotY = 0, o: { sail?: boolean; color?: string; rocking?: boolean } = {}): void => {
    group('Boot', { at: where, rotY }, () => {
      const build = () => {
        g.loft('Rumpf', [0, 0], [{ at: [0, -0.12, 0], shape: 'circle', size: [0.5, 2.6] }, { at: [0, 0.2, 0], shape: 'circle', size: [1.25, 3.7] }, { at: [0, 0.42, 0], shape: 'circle', size: [1.4, 4.1] }], m(o.color ?? pick(BRIGHT), { roughness: 0.35 }));
        g.loft('Deck', [0, 0.43, 0], [{ at: [0, 0, 0], shape: 'circle', size: [1.2, 3.8] }, { at: [0, 0.03, 0], shape: 'circle', size: [1.2, 3.8] }], WOOD);
        for (const z of [-0.6, 0.6]) box('Sitzbank', [0, 0.46, z], [1.05, 0.16, 0.28], WOOD, { solid: false });
        if (o.sail !== false) { stick('Mast', [0, 0.4, 0.3], [0, 4.4, 0.3], 0.07, WOOD); extrude('Segel', [0.02, 0.9, 0.2], [[0, 0], [0, 3.2], [-1.9, 0.1]], 0.02, '#fbf6ec', { rot: [-90, 90, 0], solid: false }); }
      };
      if (o.rocking !== false) move({ axis: [0, 0, 1], angle: 3, slide: [0, 0.04, 0], period: 4.5, phase: rnd() }, build);
      else build();
    });
  };
  const balloon = (where: number[], o: { size?: number; colors?: string[]; drift?: number } = {}): void => {
    const s = (o.size ?? 8) / 8;
    const c = o.colors ?? [pick(BRIGHT), '#fbf3e4'];
    group('Heißluftballon', { at: where, scale: s }, () => move({ slide: [o.drift ?? 0.6, 1.2, 0], period: rnd(14, 22), phase: rnd() }, () => {
      times(12, (i) => lathe('Ballonhülle', [0, 0], [[0.75, 2.6], [1.7, 3.6], [3.3, 5.6], [4, 7.6], [3.7, 9.4], [2.4, 11], [0, 11.8]], c[i % c.length], { start: i * 30, sweep: 30, segments: 4, solid: false }));
      rbox('Korb', [0, 0], [1.3, 1, 1.3], 0.1, '#a9764a', { solid: false });
      for (const x of [-0.55, 0.55]) for (const z of [-0.55, 0.55]) stick('Seil', [x, 0.95, z], [x * 1.1, 2.7, z * 1.1], 0.03, '#d8c8a8');
    }));
  };
  /** Schwarm auf einer Kreisbahn. */
  const birds = (n: number, center: Vec3, r: number, o: { color?: string; speed?: number } = {}): void => times(n, (i) => {
    const q = r * rnd(0.8, 1.2);
    const y = center[1] + rnd(-1.5, 1.5);
    walk(g.circle(q, 16).map((p) => [center[0] + p[0], y + Math.sin(p[0] * 0.3) * 0.6, center[2] + p[1]]), { speed: o.speed ?? 6, start: (i + rnd()) / n }, () => group('Vogel', {}, () => {
      ball('Rumpf', [0, 0, 0], [0.16, 0.14, 0.46], o.color ?? '#f7f5f0');
      for (const s of [-1, 1]) move({ axis: [0, 0, 1], angle: 32 * s, pivot: [0, 0, 0], period: 0.7, phase: i * 0.13 }, () => box('Flügel', [s * 0.32, 0, 0], [0.6, 0.02, 0.2], o.color ?? '#f7f5f0', { solid: false }));
    }));
  });

  // ---------------------------------------------------------------- Bauten im Hintergrund

  /** Einfaches Haus nur von außen (für Straßen und Kulissen); begehbare Häuser baut `house`. */
  const cottage = (where: number[] = [0, 0], rotY = 0, o: { width?: number; depth?: number; floors?: number; color?: string; roof?: string; name?: string } = {}): void => {
    const [w, d, n] = [o.width ?? rnd(7, 10), o.depth ?? rnd(7, 9), o.floors ?? 2];
    const h = n * 2.9 + 0.3;
    group(o.name ?? 'Häuschen', { at: where, rotY }, () => {
      const wall = m(o.color ?? pick(['#f4ead8', '#f1d3b4', '#e8b8a0', '#dfe4d6', '#cfdfe6', '#f3e2a9']));
      const roof = m(o.roof ?? pick(['#a4513f', '#7f4a3a', '#59606b']), { pattern: 'ziegel', patternColor: '#6d3a2c', uvScale: 1.5 });
      const rh = w * 0.38;
      extrude('Hauskörper', [0, 0, d / 2], [[-w / 2, 0], [w / 2, 0], [w / 2, h], [0, h + rh], [-w / 2, h]], d, wall, { rot: [-90, 0, 0], segments: 1 });
      const slope = Math.hypot(w / 2 + 0.45, rh * (1 + 0.9 / w));
      for (const s of [-1, 1]) at([0, 0], 0, () => { b.free('Dach', [0, h + rh + 0.05, 0], { kind: 'extrude', outline: [{ p: [0, -d / 2 - 0.4] }, { p: [s * slope, -d / 2 - 0.4] }, { p: [s * slope, d / 2 + 0.4] }, { p: [0, d / 2 + 0.4] }], height: 0.14, segments: 1 }, roof, { rot: [0, 0, (-s * Math.atan2(rh, w / 2)) / DEG] }); });
      const glass: MaterialSpec = { color: '#6f8794', roughness: 0.12, reflect: 0.5 };
      const window_ = (x: number, y: number, z: number, turn: number) => at([x, y, z], turn, () => { box('Fensterrahmen', [0, 0, 0.02], [1.15, 1.35, 0.08], '#fbf8f2', { solid: false }); box('Fenster', [0, 0.07, 0.05], [1, 1.2, 0.06], chance(0.25) ? { color: '#ffe3b0', emissive: '#ffcf85', emissiveIntensity: 0.7 } : glass, { solid: false }); });
      const k = Math.max(2, Math.round(w / 2.6));
      times(n, (j) => times(k, (i) => { const x = (i - (k - 1) / 2) * (w / k); if (!(j === 0 && i === Math.floor(k / 2))) window_(x, j * 2.9 + 1, d / 2, 0); window_(x, j * 2.9 + 1, -d / 2, 180); }));
      times(n, (j) => for2((s) => window_((s * w) / 2, j * 2.9 + 1, 0, s * 90)));
      const dx = (Math.floor(k / 2) - (k - 1) / 2) * (w / k);
      rbox('Haustür', [dx, 0.05, d / 2 + 0.02], [1.05, 2.15, 0.09], 0.02, pick(['#7a3b2e', '#2f5d62', '#4a5a3c'])); box('Türstufe', [dx, 0, d / 2 + 0.4], [1.6, 0.14, 0.8], STONE);
      box('Schornstein', [w * 0.22, h + rh * 0.45, -d * 0.2], [0.6, rh * 0.8, 0.6], '#a4513f');
    });
    b.reservePolygon(g.rect(Math.hypot(w, d), Math.hypot(w, d), [where[0], where[where.length - 1]]));
  };
  const tower = (where: number[] = [0, 0], rotY = 0, o: { width?: number; depth?: number; height?: number; color?: string; glass?: string; round?: boolean } = {}): void => {
    const [w, d, h] = [o.width ?? rnd(10, 16), o.depth ?? rnd(10, 14), o.height ?? rnd(20, 45)];
    const c = m(o.color ?? pick(['#efe7da', '#d9c6b0', '#b9c4cc', '#e6b9a0']));
    const glass: MaterialSpec = { color: o.glass ?? pick(['#5f7f92', '#6d7c9c', '#7a8f86']), roughness: 0.12, reflect: 0.55, clearcoat: 0.6 };
    group('Hochhaus', { at: where, rotY }, () => {
      const n = Math.round(h / 3.4);
      if (o.round) { cyl('Glaskern', [0, 0], w * 0.94, h, glass); times(n + 1, (i) => cyl('Geschossband', [0, (i * h) / n, 0], w, 0.7, c, { solid: false })); }
      else { rbox('Glaskern', [0, 0], [w * 0.95, h, d * 0.95], 0.4, glass); times(n + 1, (i) => box('Geschossband', [0, (i * h) / n, 0], [w, 0.7, d], c, { solid: false })); }
      box('Technikaufbau', [0, h + 0.6, 0], [w * 0.4, 2.2, d * 0.4], c, { solid: false });
    });
    b.reserveCircle(where[0], where[where.length - 1], Math.hypot(w, d) / 2 + 1);
  };
  const pavilion = (where: number[] = [0, 0], o: { size?: number; color?: string; sides?: number } = {}): void => {
    const R = (o.size ?? 5) / 2;
    const n = o.sides ?? 8;
    group('Pavillon', { at: where }, () => {
      cyl('Boden', [0, 0], R * 2 + 0.5, 0.2, STONE);
      g.around(n, R, () => { cyl('Säule', [0, 0.2, 0], 0.18, 2.6, '#f7f2e8'); }, { start: 180 / n });
      lathe('Gebälk', [0, 2.78, 0], [[R - 0.15, 0], [R + 0.2, 0], [R + 0.2, 0.25], [R - 0.15, 0.25], [R - 0.15, 0]], '#f7f2e8', { segments: n });
      lathe('Dach', [0, 3.0, 0], [[R + 0.5, 0], [R * 0.55, 0.9], [0.1, 1.5], [0, 1.55]], m(o.color ?? '#5f8f8a', { roughness: 0.5 }), { segments: n, solid: false });
      ball('Dachknauf', [0, 4.62, 0], 0.24, { color: '#e2b04a', metallic: 0.5, roughness: 0.3 });
      g.around(4, R * 0.72, () => box('Sitzbank', [0, 0.2, 0], [1.5, 0.45, 0.4], WOOD), { start: 45 });
    });
    b.reserveCircle(where[0], where[where.length - 1], R + 0.8);
  };

  return { tree, bush, hedge, flowerbed, rock, person, child, walk, walkers, path, plaza, pond, fountain, bridge, lamp, bench, bin, fence, parasol, swing, slide, seesaw, sandbox, carousel, ferrisWheel, car, boat, balloon, birds, cottage, tower, pavilion };
}

const for2 = (fn: (s: -1 | 1) => void): void => {
  fn(-1);
  fn(1);
};
function inPolygon(p: V2, poly: V2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [a, c] = [poly[i], poly[j]];
    if (a[1] > p[1] !== c[1] > p[1] && p[0] < ((c[0] - a[0]) * (p[1] - a[1])) / (c[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
/** Palmwedel nach +z. */
function frond(g: Basics, name: string, L: number, mat: Mat): void {
  g.surface(name, [0, 0], [0, 0.35, 0.7, 1].map((t) => { const w = L * 0.13 * Math.sin(Math.PI * Math.min(0.97, t * 0.85 + 0.12)); const y = L * (0.42 * t - 0.85 * t * t); const z = L * t * 0.95; return [[-w, y - w * 0.35, z], [0, y, z], [w, y - w * 0.35, z]] as Vec3[]; }), mat, { thickness: 0.015, degree: 2, detail: 6, solid: false });
}
/** Karussellpferd, Sattel bei y ≈ 0,45, Blick nach +z. */
function horse(g: Basics, coat: string, saddle: string): void {
  g.ball('Pferdeleib', [0, 0.35, 0], [0.34, 0.4, 0.95], coat);
  g.stick('Pferdehals', [0, 0.42, 0.34], [0, 0.88, 0.58], 0.2, coat);
  g.ball('Pferdekopf', [0, 0.93, 0.72], [0.17, 0.2, 0.42], coat);
  g.ball('Mähne', [0, 0.78, 0.42], [0.08, 0.42, 0.2], '#3a2b24');
  g.rbox('Sattel', [0, 0.47, -0.04], [0.3, 0.12, 0.4], 0.04, saddle, { solid: false });
  g.tube('Schweif', [[0, 0.42, -0.45], [0, 0.4, -0.65], [0, 0.05, -0.72]], 0.05, '#3a2b24', { radiusEnd: 0.02 });
  for (const x of [-0.12, 0.12]) { g.stick('Bein', [x, 0.25, 0.32], [x, -0.05, 0.62], 0.08, coat); g.stick('Bein', [x, 0.25, -0.32], [x, -0.2, -0.45], 0.08, coat); }
}
export type Parts = ReturnType<typeof createParts>;
