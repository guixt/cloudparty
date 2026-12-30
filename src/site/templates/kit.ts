/** Gemeinsames Werkzeug der Raumvorlagen: Zusammenstellungen, Bewertungen, Licht und Beiwerk. */
import { armchair, ceilingLamp, coffeeTable, floorLamp, picture, plant, rug, shelf, sideTable, sofa, tvBoard, type Palette } from './furniture';
import { HEAD, type Candidate, type Planner, type Score } from './planner';
import type { Anchor, Piece, PlacedPiece, Suite, SuiteItem, TemplateOptions } from './types';

export const it = (piece: Piece, x: number, z: number, yaw = 0, optional = false): SuiteItem => ({ piece, x, z, ...(yaw ? { yaw } : {}), ...(optional ? { optional } : {}) });
/** Ein Möbel mit dem Rücken an der Wand. */
export const single = (piece: Piece): Suite => ({ items: [it(piece, 0, piece.d / 2)] });
export const free = (piece: Piece): Suite => ({ items: [it(piece, 0, 0)] });
export const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** Esstisch mit Stühlen an den Längsseiten, Mitte im Ursprung. */
export function diningSet(t: Piece, makeChair: () => Piece, ends = false): Suite {
  const n = Math.max(1, Math.floor((t.w - 0.2) / (makeChair().w + 0.04)));
  const z = t.d / 2 + 0.14;
  const items = [it(t, 0, 0)];
  for (const i of range(n)) {
    const x = (i - (n - 1) / 2) * ((t.w - 0.2) / n);
    items.push(it(makeChair(), x, -z), it(makeChair(), x, z, 180));
  }
  if (ends) items.push(it(makeChair(), -t.w / 2 - 0.14, 0, 90, true), it(makeChair(), t.w / 2 + 0.14, 0, -90, true));
  return { items };
}

export interface Kit {
  p: Planner;
  pal: Palette;
  o: TemplateOptions;
  /** Nummer des Versuchs (kleine Bäder: andere Reihenfolge). */
  attempt: number;
  /** Ecken bevorzugen. */
  corner: Score;
  farFromDoor: Score;
}

export function addLight(k: Kit, at: { x: number; z: number; yaw: number }[] = [{ x: k.p.center[0], z: k.p.center[1], yaw: 0 }], drop = 0.35, dia = 0.45, name?: string): void {
  const h = k.p.room.height;
  if (h < 2.3) return;
  const range = Math.max(6, Math.min(16, Math.sqrt(k.p.area) * 2.2));
  const label = name ?? 'Deckenlampe';
  // Unterkante mindestens auf Kopfhöhe (HEAD), sonst zählt die Lampe als Hindernis
  at.forEach((a, i) => {
    const lamp = ceilingLamp(k.pal, h, Math.min(drop, h - 0.04 - HEAD), dia, i === 0 && k.o.light !== false ? { intensity: 0.55, range } : null, label);
    if (!k.p.exact(lamp, a)) k.p.skipped.push(label);
  });
}
export function decorate(k: Kit, plants: number, pictures: number): void {
  for (let i = 0; i < plants; i++) k.p.atWall('Zimmerpflanze', [single(plant(k.pal, k.p.rng))], (c) => k.corner(c) * 2, true);
  for (let i = 0; i < pictures; i++) k.p.atWall('Wandbild', [{ items: [it(picture(k.pal, 0.7, 0.9, 1.2), 0, 0.025)] }], (c) => 2 - Math.abs(c.along - 0.5) * 3, true);
}
export const wallLen = (c: Candidate) => c.wall?.len ?? 0;


export const wrap = (a: number) => ((((a + 180) % 360) + 360) % 360) - 180;
/** Bewertung: gegenüber von `a` und möglichst auf dessen Achse. */
export function facing(a: Anchor | undefined): Score {
  return (c) => {
    if (!a) return 0;
    const turned = Math.abs(wrap(c.anchor.yaw - a.yaw));
    const r = (a.yaw * Math.PI) / 180;
    const off = Math.abs((c.anchor.x - a.x) * Math.cos(r) - (c.anchor.z - a.z) * Math.sin(r));
    return (turned > 150 ? 3 : turned > 60 ? 0.5 : -2) - (turned > 150 ? off : 0);
  };
}
/** Leseplatz in einer Ecke: Sessel, Beistelltisch, Stehlampe. */
export function lounge(k: Kit, name: string): PlacedPiece[] | null {
  const { p, pal } = k;
  const s = (m: number): Suite => ({ corner: m > 0 ? 'start' : 'end', items: [it(armchair(pal), m * 0.75, 0.8, m * 45), it(floorLamp(pal), m * 0.23, 0.23), it(sideTable(pal), m * 1.27, 0.27, 0, true)] });
  const m = p.rng() < 0.5 ? 1 : -1;
  return p.atWall(name, [s(m), s(-m)], k.farFromDoor);
}


export const SOFA_DEPTH = 0.95;
export function sofaGroup(k: Kit, seats: number, tvW: number, dist: number, extraSeat: boolean): Suite {
  const { pal } = k;
  const tv = tvBoard(pal, tvW);
  const s = sofa(pal, seats);
  const sz = dist + s.d / 2;
  const tz = dist - 0.45 - 0.3;
  const lane = { ...tv, clear: [{ x: 0, z: tv.d / 2 + 0.35, w: tvW, d: 0.7 }] };
  const items = [it(lane, 0, tv.d / 2), it(s, 0, sz, 180), it(rug(pal, s.w + 0.3, 1.9), 0, dist - 0.55, 0, true), it(coffeeTable(pal), 0, tz)];
  if (extraSeat) items.push(it(armchair(pal), s.w / 2 + 0.15, tz - 0.15, -100, true));
  items.push(it(sideTable(pal), s.w / 2 + 0.26, sz + 0.15, 0, true), it(floorLamp(pal), -s.w / 2 - 0.26, sz + 0.2, 0, true));
  return { items };
}

/** Zwei Regale nebeneinander als ein Möbel. */
export function joinShelves(k: Kit, n: number): Piece {
  const s = range(n).map(() => shelf(k.pal, 0.9, k.p.rng));
  return { ...s[0], w: 0.9 * n, clear: [{ x: 0, z: s[0].d / 2 + 0.3, w: 0.9 * n, d: 0.6 }], parts: s.flatMap((q, i) => q.parts.map((part) => ({ ...part, pos: [part.pos[0] + (i - (n - 1) / 2) * 0.9, part.pos[1], part.pos[2]] as [number, number, number] }))) };
}
/** Gang hinter den Stühlen an einer Tischseite. */
export function withAisle(s: Suite): Suite {
  const t = s.items[0];
  const z = t.piece.d / 2 + 0.4 + 0.35;
  return { ...s, items: [{ ...t, piece: { ...t.piece, clear: [{ x: 0, z, w: t.piece.w, d: 0.7 }, { x: 0, z: -z, w: t.piece.w, d: 0.7 }] } }, ...s.items.slice(1)] };
}
