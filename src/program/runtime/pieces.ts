/** Möbel in Bauprogrammen: setzt die Stücke der Raumvorlagen (src/site/templates) über den `Builder`. */
import { FREEFORM_REF, sanitizeFreeformState } from '../../../shared/freeform';
import type { Quat, Vec3 } from '../../../shared/types';
import * as basic from '../../site/templates/furniture';
import * as home from '../../site/templates/homeFurniture';
import { ACCENTS, LAYOUT_STYLES_LIST, palette } from '../../site/templates/templates';
import type { LayoutStyle, Part, Piece } from '../../site/templates/types';
import { fail, material, type Builder, type Mat } from './builder';
import { quatMul, r4, rotateVec, yawQuat } from './math';

/** Dreht einen Umriss [z, y] hochkant: Umriss-x → z, Umriss-z → y, Dicke → x. */
const UPRIGHT: Quat = [-0.5, -0.5, -0.5, 0.5];

export interface FurnitureOpts {
  style?: LayoutStyle;
  /** Akzentfarbe (Bezug, Kissen). */
  color?: string;
  width?: number;
  depth?: number;
  seats?: number;
  height?: number;
}
type Maker = (p: basic.Palette, o: FurnitureOpts, rng: () => number, color: { color: string; roughness: number }) => Piece | Piece[];

/** Name im Programm → Möbel. */
export const FURNITURE: Record<string, Maker> = {
  bett: (p, o) => basic.bed(p, o.width ?? 1.8, 'both'),
  einzelbett: (p, o) => basic.bed(p, o.width ?? 1, 'left'),
  kinderbett: (p, _o, _r, c) => home.kidsBed(p, c),
  etagenbett: (p, _o, _r, c) => home.bunkBed(p, c),
  nachttisch: (p) => basic.nightstand(p),
  kleiderschrank: (p, o) => basic.wardrobe(p, o.width ?? 2),
  kleiderregal: (p, o, r) => home.clothesRail(p, o.width ?? 2, r),
  kommode: (p, o) => home.dresser(p, o.width ?? 1.2),
  schminktisch: (p) => home.vanity(p),
  hocker: (p) => home.pouf(p),
  bettbank: (p, o) => basic.luggageBench(p, o.width ?? 1.2),
  sofa: (p, o) => basic.sofa(p, o.seats ?? 3),
  sessel: (p) => basic.armchair(p),
  couchtisch: (p, o) => basic.coffeeTable(p, o.width, o.depth),
  beistelltisch: (p) => basic.sideTable(p),
  tvboard: (p, o) => basic.tvBoard(p, o.width),
  regal: (p, o, r) => basic.shelf(p, o.width, r),
  stehlampe: (p) => basic.floorLamp(p),
  deckenlampe: (p, o) => basic.ceilingLamp(p, o.height ?? 2.7, 0.35, 0.45, { intensity: 0.55, range: 9 }),
  pflanze: (p, _o, r) => basic.plant(p, r),
  teppich: (p, o) => basic.rug(p, o.width ?? 2.4, o.depth ?? 1.6),
  runderteppich: (p, o) => home.roundRug(p, (o.width ?? 1.8) / 2),
  bild: (p, o) => basic.picture(p, o.width ?? 0.9, o.height ?? 0.7, 1.25),
  stuhl: (p) => basic.chair(p, p.accent),
  buerostuhl: (p) => basic.officeChair(p),
  tisch: (p, o) => basic.table(p, o.width ?? 1.8, o.depth ?? 0.9),
  bistrotisch: (p, o) => basic.bistroTable(p, o.width ?? 0.75, o.width ?? 0.75, true),
  schreibtisch: (p, o) => basic.desk(p, o.width, o.depth),
  barhocker: (p) => basic.stool(p),
  aktenschrank: (p, o) => basic.cabinet(p, o.width, o.height),
  kuechenzeile: (p, o) => basic.kitchenRun(p, Math.max(3, Math.round((o.width ?? 3.6) / 0.6)), true, false),
  kuecheninsel: (p, o) => basic.island(p, o.width ?? 2.4),
  theke: (p, o) => basic.bar(p, o.width ?? 3)[1],
  wc: () => basic.toilet(),
  waschtisch: (p, o) => basic.washstand(p, o.width ?? 1),
  dusche: (p, o) => basic.shower(p, o.width ?? 0.9, o.depth ?? 0.9, 'right'),
  badewanne: (_p, o) => basic.tub(o.width, o.depth),
  waschmaschine: (p) => home.washer(p),
  garderobe: (p, o) => home.coatRack(p, o.width),
  konsole: (p, o) => home.consoleTable(p, o.width),
  schuhschrank: (p) => home.shoeCabinet(p),
  kamin: (p) => home.fireplace(p),
  fluegel: (p) => home.grandPiano(p),
  lautsprecher: (p) => home.speaker(p),
  spielzeugregal: (p, _o, r) => home.toyShelf(p, r),
  spielzelt: (p, _o, _r, c) => home.playTent(p, c),
  laufband: (p) => home.treadmill(p),
  hantelbank: (p) => home.weightBench(p),
  werkbank: (p, o) => home.workbench(p, o.width),
  fahrrad: (p, _o, _r, c) => home.bicycle(p, c),
  gartenstuhl: (p) => home.outdoorChair(p),
  gartentisch: (p) => home.parasolTable(p),
  loungesofa: (p, o) => home.outdoorSofa(p, o.seats ?? 3),
  sonnenliege: (p) => home.sunLounger(p),
  pflanzkasten: (p, o, r) => home.planter(p, o.width, r),
  grill: (p) => home.grill(p),
};
export const FURNITURE_NAMES = Object.keys(FURNITURE);

export interface PieceApi {
  /** Setzt ein fertiges Möbelstück als Gruppe. */
  piece(p: Piece, at: number[], rotY: number, name?: string): void;
  furniture(name: string, at: number[], rotY?: number, o?: FurnitureOpts): void;
}

export function createPieces(b: Builder): PieceApi {
  const part = (q: Part): void => {
    const s = q.shape;
    const soft = { solid: !q.soft };
    const mat: Mat = q.material ?? '#cccccc';
    let local: Vec3 = [...q.pos];
    let rot = yawQuat(q.yaw ?? 0);
    if (s.kind === 'light') {
      b.add('EntitySpec.light', q.name, local, rot, [1, 1, 1], { material: material(mat), state: { intensity: s.intensity, range: r4(s.range * b.scale) } }, { solid: false });
      return;
    }
    if (s.kind === 'box' || s.kind === 'cylinder' || s.kind === 'sphere') {
      b.add(`EntitySpec.${s.kind}`, q.name, [local[0], local[1] + s.size[1] / 2, local[2]], rot, s.size.map((c) => Math.max(0.001, c)) as Vec3, { material: material(mat) }, soft);
      return;
    }
    const shape =
      s.kind === 'rbox' ? { kind: 'rbox', size: s.size, radius: s.radius, segments: 2 }
      : s.kind === 'extrude' ? { kind: 'extrude', outline: s.outline, ...(s.holes ? { holes: s.holes } : {}), height: s.height, ...(s.bevel ? { bevel: s.bevel, bevelSegments: 2 } : {}), segments: 8 }
      : s.kind === 'lathe' ? { kind: 'lathe', profile: s.profile, segments: 24 }
      : { kind: 'extrude', outline: s.outline.map((p) => ({ p })), height: s.height };
    if (s.kind === 'profile') {
      const shift = rotateVec(rot, [-s.height / 2, 0, 0]);
      rot = quatMul(rot, UPRIGHT);
      local = [local[0] + shift[0], local[1], local[2] + shift[2]];
    }
    b.add(FREEFORM_REF, q.name, local, rot, [1, 1, 1], { material: material(mat), state: sanitizeFreeformState(shape) as unknown as Record<string, unknown> }, soft);
  };
  const piece: PieceApi['piece'] = (p, at, rotY, name) => b.inGroup(name ?? p.name, { at, rotY }, () => p.parts.forEach(part));
  const furniture: PieceApi['furniture'] = (name, at, rotY = 0, o = {}) => {
    const key = String(name).toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z]/g, '');
    const make = Object.hasOwn(FURNITURE, key) ? FURNITURE[key] : undefined;
    if (!make) return fail(`furniture: „${String(name).slice(0, 40)}“ gibt es nicht. Möglich: ${FURNITURE_NAMES.join(', ')}.`);
    const style = o.style ?? 'hell';
    if (!LAYOUT_STYLES_LIST.includes(style)) return fail(`furniture: style „${String(o.style)}“ gibt es nicht (${LAYOUT_STYLES_LIST.join(', ')}).`);
    if (o.color !== undefined && !/^#[0-9a-fA-F]{6}$/.test(o.color)) return fail(`furniture: color braucht '#rrggbb'.`);
    const color = o.color ?? ACCENTS[style][Math.floor(b.random() * ACCENTS[style].length)];
    const made = make(palette(style, color), o, b.random, { color, roughness: 0.8 });
    for (const p of Array.isArray(made) ? made : [made]) piece(p, at, rotY);
  };
  return { piece, furniture };
}
