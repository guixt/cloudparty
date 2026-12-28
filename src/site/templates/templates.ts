/** Die Raumvorlagen: Hotelzimmer, Bad, Wohnzimmer, Küche, Büro, Restaurant. Reine Funktionen: Raum + Startwert → Möbel mit Lage. */
import { armchair, bar, bed, bistroTable, cabinet, ceilingLamp, chair, coffeeTable, desk, floorLamp, handBasin, island, kitchenRun, luggageBench, nightstand, officeChair, picture, plant, rug, shelf, shower, sideTable, sofa, stool, table, toilet, towelRail, tub, tvBoard, wardrobe, washstand, wallTv, whiteboard, type Palette } from './furniture';
import { polygonArea } from '../../../shared/site';
import { HEAD, Planner, type Candidate, type Score } from './planner';
import type { Anchor, Layout, LayoutStyle, Piece, PlacedPiece, Room, Suite, SuiteItem, TemplateOptions } from './types';

export const TEMPLATE_NAMES = ['hotelzimmer', 'bad', 'wohnzimmer', 'kueche', 'buero', 'restaurant'] as const;
export type TemplateName = (typeof TEMPLATE_NAMES)[number];

const ACCENTS: Record<LayoutStyle, string[]> = {
  hell: ['#5b7a8c', '#7f8a62', '#b07c5e', '#6c7196'],
  natur: ['#616f43', '#9c5a34', '#87703f', '#446a62'],
  dunkel: ['#74452a', '#2f4f4a', '#672f35', '#3b4a66'],
  farbig: ['#cc6420', '#1f7884', '#bd9a22', '#a03a57'],
};
function palette(style: LayoutStyle, accent: string): Palette {
  const metal = { color: '#4a4d50', metallic: 0.6, roughness: 0.4 };
  const base = {
    hell: { wood: '#b9945f', dark: '#4d4843', fabric: '#8f8b84', soft: '#a5a19a', linen: '#d9d5cc', front: '#d2cec6', stone: '#aeaaa3', rug: '#8c8578' },
    natur: { wood: '#8a5c35', dark: '#3a2d23', fabric: '#9b8b6c', soft: '#b0a182', linen: '#d8cfbc', front: '#a5784a', stone: '#a89e8c', rug: '#7f6d4f' },
    dunkel: { wood: '#4a3224', dark: '#1f1d1b', fabric: '#3c4046', soft: '#4d5259', linen: '#cbc3b5', front: '#38322e', stone: '#5c5956', rug: '#524c46' },
    farbig: { wood: '#b08150', dark: '#2e3136', fabric: '#466a85', soft: '#5c819c', linen: '#dcd8cd', front: '#d4cfc4', stone: '#aba8a2', rug: '#a86f4c' },
  }[style];
  const m = (color: string, roughness: number) => ({ color, roughness });
  return { wood: m(base.wood, 0.6), dark: m(base.dark, 0.7), fabric: m(base.fabric, 0.95), soft: m(base.soft, 0.95), accent: m(accent, 0.9), linen: m(base.linen, 0.95), metal, front: m(base.front, 0.5), stone: m(base.stone, 0.35), rug: m(base.rug, 1) };
}

const it = (piece: Piece, x: number, z: number, yaw = 0, optional = false): SuiteItem => ({ piece, x, z, ...(yaw ? { yaw } : {}), ...(optional ? { optional } : {}) });
/** Ein Möbel mit dem Rücken an der Wand. */
const single = (piece: Piece): Suite => ({ items: [it(piece, 0, piece.d / 2)] });
const free = (piece: Piece): Suite => ({ items: [it(piece, 0, 0)] });
const range = (n: number) => Array.from({ length: n }, (_, i) => i);

/** Esstisch mit Stühlen an den Längsseiten, Mitte im Ursprung. */
function diningSet(t: Piece, makeChair: () => Piece, ends = false): Suite {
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

interface Kit {
  p: Planner;
  pal: Palette;
  o: TemplateOptions;
  /** Nummer des Versuchs (kleine Bäder: andere Reihenfolge). */
  attempt: number;
  /** Ecken bevorzugen. */
  corner: Score;
  farFromDoor: Score;
}

function addLight(k: Kit, at: { x: number; z: number; yaw: number }[] = [{ x: k.p.center[0], z: k.p.center[1], yaw: 0 }], drop = 0.35, dia = 0.45, name?: string): void {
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
function decorate(k: Kit, plants: number, pictures: number): void {
  for (let i = 0; i < plants; i++) k.p.atWall('Zimmerpflanze', [single(plant(k.pal, k.p.rng))], (c) => k.corner(c) * 2, true);
  for (let i = 0; i < pictures; i++) k.p.atWall('Wandbild', [{ items: [it(picture(k.pal, 0.7, 0.9, 1.2), 0, 0.025)] }], (c) => 2 - Math.abs(c.along - 0.5) * 3, true);
}
const wallLen = (c: Candidate) => c.wall?.len ?? 0;

// ---------------------------------------------------------------- Vorlagen

function hotelzimmer(k: Kit): void {
  const { p, pal, o } = k;
  const art = (w: number) => it(picture(pal, w, 0.6, 1.35), 0, 0.025, 0, true);
  const beds: Suite[] = [];
  const kind = o.beds ?? 'double';
  if (kind === 'twin') {
    for (const w of [1.2, 1.0, 0.9]) {
      const gap = 0.35 + w / 2 + 0.06;
      const a = bed(pal, w, 'left', 'Einzelbett');
      const b = bed(pal, w, 'right', 'Einzelbett');
      const twin: Suite = { items: [it(a, -gap, a.d / 2), it(b, gap, b.d / 2), it(nightstand(pal), 0, 0.2)] };
      beds.push(twin);
    }
  }
  const widths = kind === 'single' ? [1.0, 0.9] : [1.8, 1.6, 1.4, 1.0];
  for (const w of widths) {
    const b = bed(pal, w, w >= 1.4 ? 'both' : 'left');
    const nx = w / 2 + 0.03 + 0.02 + 0.23;
    beds.push({ items: [it(b, 0, b.d / 2), it(rug(pal, w + 1.2, 1.5), 0, 1.65, 0, true), it(nightstand(pal), -nx, 0.2, 0, true), it(nightstand(pal), nx, 0.2, 0, true), art(w * 0.7)] });
  }
  for (const [sideName, corner] of [['left', 'end'], ['right', 'start']] as const) {
    const w = kind === 'double' ? 1.4 : 0.9;
    const b = bed(pal, w, sideName);
    beds.push({ corner, items: [it(b, 0, b.d / 2), it(nightstand(pal), (sideName === 'left' ? -1 : 1) * (w / 2 + 0.28), 0.2, 0, true)] });
  }
  const got = p.atWall('Bett', beds, (c) => k.farFromDoor(c) * 1.2 - Math.abs(c.along - 0.5) * 3);
  const bedAt = got?.[0].anchor;
  p.atWall('Kleiderschrank', [1.5, 1.2, 1.0, 0.8].map((w) => single(wardrobe(pal, w))), (c) => k.corner(c) * 2 - Math.min(4, p.doorDistance([c.anchor.x, c.anchor.z])));
  const deskSuite = (w: number, tv: boolean): Suite => {
    const t = desk(pal, w, 0.55, false);
    return { items: [it(t, 0, 0.275), it(chair(pal, pal.accent), 0, 0.55 + 0.12, 180), ...(tv ? [it(wallTv(), 0, 0.03, 0, true)] : [])] };
  };
  p.atWall('Schreibtisch', [deskSuite(1.4, true), deskSuite(1.1, true), deskSuite(0.9, false)], facing(bedAt));
  if (p.area > 14) p.atWall('Polsterbank', [single(luggageBench(pal))], (c) => (c.wall && bedAt && Math.abs(wrap(c.wall.yaw - bedAt.yaw)) > 100 ? 1 : 0));
  if (p.area > 18) lounge(k, 'Sessel');
  addLight(k);
  decorate(k, p.area > 16 ? 1 : 0, p.area > 20 ? 1 : 0);
}
const wrap = (a: number) => ((((a + 180) % 360) + 360) % 360) - 180;
/** Bewertung: gegenüber von `a` und möglichst auf dessen Achse. */
function facing(a: Anchor | undefined): Score {
  return (c) => {
    if (!a) return 0;
    const turned = Math.abs(wrap(c.anchor.yaw - a.yaw));
    const r = (a.yaw * Math.PI) / 180;
    const off = Math.abs((c.anchor.x - a.x) * Math.cos(r) - (c.anchor.z - a.z) * Math.sin(r));
    return (turned > 150 ? 3 : turned > 60 ? 0.5 : -2) - (turned > 150 ? off : 0);
  };
}
/** Leseplatz in einer Ecke: Sessel, Beistelltisch, Stehlampe. */
function lounge(k: Kit, name: string): PlacedPiece[] | null {
  const { p, pal } = k;
  const s = (m: number): Suite => ({ corner: m > 0 ? 'start' : 'end', items: [it(armchair(pal), m * 0.75, 0.8, m * 45), it(floorLamp(pal), m * 0.23, 0.23), it(sideTable(pal), m * 1.27, 0.27, 0, true)] });
  const m = p.rng() < 0.5 ? 1 : -1;
  return p.atWall(name, [s(m), s(-m)], k.farFromDoor);
}

const SMALL_BATH = [['dusche', 'wc', 'becken'], ['wc', 'becken', 'dusche'], ['wc', 'dusche', 'becken'], ['becken', 'dusche', 'wc'], ['dusche', 'becken', 'wc'], ['becken', 'wc', 'dusche']] as const;
function bad(k: Kit): void {
  const { p, pal, o } = k;
  const showers = (sizes: [number, number][]): Suite[] => sizes.flatMap(([w, d]) => [{ ...single(shower(pal, w, d, 'right')), corner: 'start' as const }, { ...single(shower(pal, w, d, 'left')), corner: 'end' as const }]);
  const big = showers([[1.2, 0.9], [0.9, 0.9], [0.8, 0.8], [0.75, 0.75]]);
  const tubs = [1.8, 1.7, 1.6].flatMap((w) => [{ ...single(tub(w, 0.78)), corner: 'start' as const }, { ...single(tub(w, 0.78)), corner: 'end' as const }]);
  const away: Score = (c) => k.farFromDoor(c) * 1.5;
  if (p.area < 5.5) {
    // Kleines Bad: planLayout probiert die Reihenfolgen durch und nimmt die mit den wenigsten Lücken.
    const steps = {
      dusche: () => p.atWall('Dusche', showers([[0.9, 0.9], [0.8, 0.8], [0.75, 0.75]]), away),
      wc: () => p.atWall('WC', [single(toilet())], (c) => k.farFromDoor(c) + k.corner(c) * 2),
      becken: () => p.atWall('Waschtisch', [...[0.8, 0.6, 0.5].map((w) => single(washstand(pal, w))), single(handBasin())], k.corner),
    };
    for (const s of SMALL_BATH[k.attempt % SMALL_BATH.length]) steps[s]();
  } else {
    const wantTub = o.bath === 'tub';
    p.atWall(wantTub ? 'Badewanne' : 'Dusche', wantTub ? [...tubs, ...big] : big, away);
    p.atWall('WC', [single(toilet())], (c) => k.farFromDoor(c) + k.corner(c));
    p.atWall('Waschtisch', (p.area > 6 ? [1.2, 1.0, 0.8, 0.6] : [0.8, 0.6, 0.5]).map((w) => single(washstand(pal, w))), (c) => 2 - Math.abs(c.along - 0.5) * 2);
    if (!wantTub && p.area > 9) p.atWall('Badewanne', tubs, away);
  }
  p.atWall('Handtuchheizkörper', [{ items: [it(towelRail(pal), 0, 0.055)] }], () => 0);
  if (p.area > 8) p.atWall('Badschrank', [single(cabinet(pal, 0.9, 1.6, 'Badschrank'))], k.corner, true);
  addLight(k, undefined, 0.22, 0.36);
}

const SOFA_DEPTH = 0.95;
function sofaGroup(k: Kit, seats: number, tvW: number, dist: number, extraSeat: boolean): Suite {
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
function wohnzimmer(k: Kit): void {
  const { p, pal } = k;
  // Abstand TV-Board bis Sofavorderkante: Sofa an der Rückwand, in tiefen Räumen frei mit Gang (0,85 m) dahinter.
  const suites: Suite[] = [];
  const depths = [...new Set(p.walls.filter((w) => w.len > 1.8).map((w) => Math.round(p.depthOf(w) * 100) / 100))].filter(Number.isFinite);
  for (const s of p.area > 14 ? [3, 2] : [2]) {
    for (const depth of depths) {
      const close = depth - SOFA_DEPTH - 0.04;
      const dist = close <= 4.2 ? close : Math.min(3.3, close - 0.85);
      if (dist >= 2.1) suites.push({ ...sofaGroup(k, s, s === 3 ? 1.8 : 1.4, dist, p.area > 16), depth });
    }
    suites.push(sofaGroup(k, s, s === 3 ? 1.8 : 1.4, 2.6, p.area > 16));
  }
  const behind: Score = (c) => Math.min(3, p.doorDistance([c.anchor.x, c.anchor.z])) * 0.5 - Math.abs(c.along - 0.5) * 3;
  let got = p.atWall('Sitzgruppe', suites, behind, true);
  if (!got) {
    got = p.atWall('Sofa', [3, 2].flatMap((s) => { const f = sofa(pal, s); return [{ items: [it({ ...f, clear: [{ x: 0, z: f.d / 2 + 0.35, w: f.w - 0.3, d: 0.7 }] }, 0, f.d / 2), it(sideTable(pal), f.w / 2 + 0.26, 0.3, 0, true)] }]; }), (c) => k.farFromDoor(c));
    p.atWall('TV-Board', [single(tvBoard(pal, 1.4)), single(tvBoard(pal, 1.0))], facing(got?.[0].anchor));
  }
  if (p.area > 30) p.inRoom('Essplatz', [diningSet(table(pal, 1.8, 0.9), () => chair(pal)), diningSet(table(pal, 1.4, 0.85), () => chair(pal))].map(withAisle), (c) => -p.doorDistance([c.anchor.x, c.anchor.z]) * 0.2);
  p.atWall('Regal', [single(joinShelves(k, p.area > 20 ? 2 : 1)), single(shelf(pal, 0.8, p.rng))], (c) => k.corner(c) + wallLen(c) * 0.1);
  if (p.area > 18) lounge(k, 'Leseplatz');
  if (p.area > 14) p.atWall('Sideboard', [single(cabinet(pal, 1.4, 0.8, 'Sideboard'))], (c) => 1 - Math.abs(c.along - 0.5), true);
  addLight(k);
  decorate(k, p.area > 14 ? 2 : 1, 2);
}
/** Zwei Regale nebeneinander als ein Möbel. */
function joinShelves(k: Kit, n: number): Piece {
  const s = range(n).map(() => shelf(k.pal, 0.9, k.p.rng));
  return { ...s[0], w: 0.9 * n, clear: [{ x: 0, z: s[0].d / 2 + 0.3, w: 0.9 * n, d: 0.6 }], parts: s.flatMap((q, i) => q.parts.map((part) => ({ ...part, pos: [part.pos[0] + (i - (n - 1) / 2) * 0.9, part.pos[1], part.pos[2]] as [number, number, number] }))) };
}
/** Gang hinter den Stühlen an einer Tischseite. */
function withAisle(s: Suite): Suite {
  const t = s.items[0];
  const z = t.piece.d / 2 + 0.4 + 0.35;
  return { ...s, items: [{ ...t, piece: { ...t.piece, clear: [{ x: 0, z, w: t.piece.w, d: 0.7 }, { x: 0, z: -z, w: t.piece.w, d: 0.7 }] } }, ...s.items.slice(1)] };
}

function kueche(k: Kit): void {
  const { p, pal } = k;
  const runs: Suite[] = [];
  const flip = p.rng() < 0.5;
  const high = p.room.height >= 2.25;
  const most = p.area > 14 ? 7 : p.area > 8 ? 6 : 5;
  for (let n = most; n >= 3; n--) for (const up of high ? [true, false] : [false]) for (const f of [flip, !flip]) runs.push(single(kitchenRun(pal, n, up, f)));
  const got = p.atWall('Küchenzeile', runs, (c) => k.corner(c) * 0.5 + k.farFromDoor(c) * 0.5 + wallLen(c) * 0.3);
  let islandAt: Anchor | undefined;
  if (got && p.area > 26) {
    const a = got[0].anchor;
    const make = (w: number): Suite => ({ items: [it(island(pal, w), 0, 0), ...range(Math.floor(w / 0.6)).map((i) => it(stool(pal), (i - (Math.floor(w / 0.6) - 1) / 2) * 0.6, 0.55, 180))] });
    const r = (a.yaw * Math.PI) / 180;
    // Parallel vor der Zeile, Arbeitsgang gut 0,9 m, auch seitlich versetzt
    const spots = [2.06, 2.2].flatMap((q) => [0, -0.4, 0.4, -0.8, 0.8].map((x) => ({ x: a.x + Math.sin(r) * q + Math.cos(r) * x, z: a.z + Math.cos(r) * q - Math.sin(r) * x, yaw: a.yaw })));
    islandAt = (p.atSpots(make(2.4), spots) ?? p.atSpots(make(1.8), spots))?.[0].anchor;
    if (!islandAt) p.skipped.push('Kücheninsel');
  }
  const sets = [table(pal, 1.8, 0.9), table(pal, 1.4, 0.8), table(pal, 0.9, 0.8)].map((t) => withAisle(diningSet(t, () => chair(pal, pal.accent), t.w > 1.6)));
  const tableGot = p.area > 9 ? p.inRoom('Essplatz', sets, (c) => k.farFromDoor(c) * 0.3 + (islandAt ? Math.min(3, Math.hypot(c.anchor.x - islandAt.x, c.anchor.z - islandAt.z)) : -Math.hypot(c.anchor.x - p.center[0], c.anchor.z - p.center[1]) * 0.4)) : null;
  if (!tableGot) {
    const t = bistroTable(pal, 0.7, 0.7, true, 'Bistrotisch');
    p.inRoom('Bistrotisch', [{ items: [it(t, 0, 0), it(chair(pal, pal.accent), 0, -0.5), it(chair(pal, pal.accent), 0, 0.5, 180)] }], k.corner, true);
  }
  if (p.area > 12) p.atWall('Vorratsschrank', [single(cabinet(pal, 0.9, 2.0, 'Vorratsschrank'))], k.corner, true);
  const lamp = islandAt ?? tableGot?.[0].anchor;
  addLight(k, lamp ? [{ ...lamp }] : undefined, 0.85, 0.4, 'Pendelleuchte');
  decorate(k, 1, 1);
}

/** Platz zum Sitzen und Zurückrollen vor einem Schreibtisch. */
const seatSpace = (t: Piece): Piece => ({ ...t, clear: [{ x: 0, z: t.d / 2 + 0.5, w: t.w, d: 0.9 }] });
function buero(k: Kit): void {
  const { p, pal, o } = k;
  const max = o.max ?? (p.area > 45 ? 24 : Math.max(1, Math.floor(p.area / 9)));
  const big = p.area > 45 && max >= 4;
  let seats = 0;
  if (big) {
    p.inRoom('Besprechungstisch', [withAisle(diningSet(table(pal, 2.4, 1.1, 'Besprechungstisch'), () => officeChair(pal)))], (c) => k.farFromDoor(c) + Math.hypot(c.anchor.x - p.center[0], c.anchor.z - p.center[1]) * 0.6);
    // Vierer-Blöcke: zwei Tische nebeneinander, zwei Rücken an Rücken
    const block = (): Suite => ({ items: [-1, 1].flatMap((sx) => [-1, 1].flatMap((sz) => [it(desk(pal), sx * 0.81, sz * 0.41, sz > 0 ? 0 : 180), it(officeChair(pal), sx * 0.81, sz * 1.18, sz > 0 ? 180 : 0)])) });
    seats = p.fill(block, [4.3, 4.0], Math.floor(max / 4)) * 4;
  }
  if (!big || seats === 0) {
    // Freier Schreibtisch: Person mit dem Rücken zur Wand, Bildschirm ihr zugewandt
    const turned = (w: number, d: number): Suite => ({ items: [it(seatSpace(desk(pal, w, d)), 0, 1.05 + d / 2, 180), it(officeChair(pal), 0, 0.72)] });
    const atWall = (w: number, d: number): Suite => ({ items: [it(seatSpace(desk(pal, w, d)), 0, d / 2), it(officeChair(pal), 0, d + 0.22, 180)] });
    const variants = p.area > 11 && max <= 2 ? [turned(1.8, 0.8), turned(1.6, 0.8), atWall(1.6, 0.8), atWall(1.2, 0.7)] : [atWall(1.6, 0.8), atWall(1.4, 0.7), atWall(1.2, 0.6)];
    for (let i = 0; i < Math.min(max, 12); i++) if (p.atWall('Schreibtisch', variants, (c) => k.farFromDoor(c) - Math.abs(c.along - 0.5) * (max === 1 ? 3 : 0), i > 0)) seats += 1;
    if (p.area > 22) p.inRoom('Besprechungstisch', [withAisle(diningSet(table(pal, 2.0, 1.0, 'Besprechungstisch'), () => chair(pal)))], (c) => -Math.hypot(c.anchor.x - p.center[0], c.anchor.z - p.center[1]) * 0.5);
  }
  p.notes.push(seats === 1 ? '1 Arbeitsplatz' : `${seats} Arbeitsplätze`);
  p.atWall('Regal', [single(joinShelves(k, p.area > 14 ? 2 : 1)), single(shelf(pal, 0.8, p.rng))], k.corner);
  p.atWall('Aktenschrank', [single(cabinet(pal, 1.2)), single(cabinet(pal, 0.8))], (c) => k.corner(c) - p.doorDistance([c.anchor.x, c.anchor.z]) * 0.2);
  if (p.area > 14) p.atWall('Whiteboard', [{ items: [it(whiteboard(pal), 0, 0.03)] }], (c) => 2 - Math.abs(c.along - 0.5) * 3);
  addLight(k, undefined, 0.35, 0.5);
  decorate(k, p.area > 30 ? 3 : 1, 1);
}

function restaurant(k: Kit): void {
  const { p, pal, o } = k;
  const max = o.max ?? 40;
  if (p.area > 25) {
    const make = (w: number): Suite => {
      const [back, front] = bar(pal, w);
      return { items: [it(back, 0, 0.2), it(front, 0, 0.4 + 0.95 + 0.3), ...range(Math.floor(w / 0.7)).map((i) => it({ ...stool(pal) }, (i - (Math.floor(w / 0.7) - 1) / 2) * 0.7, 2.22, 180, true))] };
    };
    p.atWall('Theke', [4.0, 3.2, 2.4].filter((w) => w * w < p.area * 0.35).map(make), (c) => k.corner(c) - Math.abs(4 - p.doorDistance([c.anchor.x, c.anchor.z])) * 0.4 - wallLen(c) * 0.05);
  }
  decorate(k, p.area > 40 ? 3 : 1, 0);
  const four = (): Suite => diningSet(bistroTable(pal, 1.2, 0.8, false), () => chair(pal, pal.accent));
  const two = (): Suite => ({ items: [it(bistroTable(pal, 0.75, 0.75, true), 0, 0), it(chair(pal, pal.fabric), 0, -0.52), it(chair(pal, pal.fabric), 0, 0.52, 180)] });
  // Je Tisch ringsum gut 0,7 m Gang; einzelne Vierer werden für Abwechslung zu Zweiern.
  const first = p.pieces.length;
  const nFour = p.fill((i) => (i > 1 && p.rng() < 0.25 ? two() : four()), [2.0, 2.4], max);
  const nMore = p.fill(two, [1.5, 2.1], Math.min(max - nFour, 12));
  const tables = p.pieces.slice(first).filter((q) => q.piece.name.startsWith('Tisch'));
  if (nFour + nMore === 0) p.skipped.push('Tische');
  p.notes.push(`${tables.length} Tische, ${tables.reduce((n, t) => n + (t.piece.w >= 1.1 ? 4 : 2), 0)} Plätze`);
  addLight(k, tables.length > 0 ? tables.map((t) => t.anchor) : undefined, 0.9, 0.34, 'Pendelleuchte');
  decorate(k, 0, 3);
}

const TEMPLATES: Record<TemplateName, (k: Kit) => void> = { hotelzimmer, bad, wohnzimmer, kueche, buero, restaurant };

/** „Küche“, „Büro“, „bathroom“ … → Vorlagenname (oder undefined). */
export function templateName(raw: string): TemplateName | undefined {
  const s = raw.trim().toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
  const alias: Record<string, TemplateName> = { badezimmer: 'bad', schlafzimmer: 'hotelzimmer', hotel: 'hotelzimmer', wohnen: 'wohnzimmer', office: 'buero', kitchen: 'kueche', bathroom: 'bad' };
  return TEMPLATE_NAMES.find((n) => n === s) ?? (Object.hasOwn(alias, s) ? alias[s] : undefined);
}

/** Möbliert einen Raum. Gleicher Raum, gleiche Optionen und gleicher `seed` ergeben dasselbe Ergebnis. */
export function planLayout(template: TemplateName, room: Room, seed: number, options: TemplateOptions = {}): Layout {
  let best = attemptLayout(template, room, seed, options, 0);
  // Im kleinen Bad entscheidet die Reihenfolge, ob alles passt; größere Räume brauchen nur einen Versuch.
  if (template === 'bad' && Math.abs(polygonArea(room.polygon)) < 5.5)
    for (let i = 1; i < SMALL_BATH.length && best.skipped.length > 0; i++) {
      const next = attemptLayout(template, room, seed, options, i);
      if (next.skipped.length < best.skipped.length) best = next;
    }
  return best;
}
function attemptLayout(template: TemplateName, room: Room, seed: number, options: TemplateOptions, attempt: number): Layout {
  const p = new Planner(room, seed);
  const style = options.style ?? (['hell', 'natur', 'hell', 'natur', 'dunkel'] as const)[Math.floor(p.rng() * 5)];
  const accents = ACCENTS[style];
  const pal = palette(style, options.accent ?? accents[Math.floor(p.rng() * accents.length)]);
  const k: Kit = {
    p,
    pal,
    o: options,
    attempt,
    corner: (c) => Math.max(0, 1 - (Math.min(c.along, 1 - c.along) * wallLen(c)) / 1.5),
    farFromDoor: (c) => Math.min(5, p.doorDistance([c.anchor.x, c.anchor.z])) * 0.5,
  };
  TEMPLATES[template](k);
  return p.result();
}
