/** Die Raumvorlagen: Hotelzimmer, Bad, Wohnzimmer, Küche, Büro, Restaurant; weitere Wohnräume in homeTemplates.ts. Reine Funktionen: Raum + Startwert → Möbel mit Lage. */
import { bar, bed, bistroTable, cabinet, chair, desk, handBasin, island, kitchenRun, luggageBench, nightstand, officeChair, picture, rug, shelf, shower, sideTable, sofa, stool, table, toilet, towelRail, tub, tvBoard, wardrobe, washstand, wallTv, whiteboard, type Palette } from './furniture';
import { HOME_TEMPLATES } from './homeTemplates';
import { SOFA_DEPTH, addLight, decorate, diningSet, facing, it, joinShelves, lounge, range, single, sofaGroup, wallLen, withAisle, wrap, type Kit } from './kit';
import { polygonArea } from '../../../shared/site';
import { Planner, type Score } from './planner';
import { LAYOUT_STYLES, type Anchor, type Layout, type LayoutStyle, type Piece, type Room, type Suite, type TemplateOptions } from './types';

export const LAYOUT_STYLES_LIST: readonly LayoutStyle[] = LAYOUT_STYLES;

export const TEMPLATE_NAMES = ['hotelzimmer', 'bad', 'wohnzimmer', 'kueche', 'buero', 'restaurant', 'schlafzimmer', 'kinderzimmer', 'esszimmer', 'flur', 'ankleide', 'bibliothek', 'hauswirtschaft', 'fitness', 'musikzimmer', 'heimkino', 'garage', 'terrasse'] as const;
export type TemplateName = (typeof TEMPLATE_NAMES)[number];

export const ACCENTS: Record<LayoutStyle, string[]> = {
  hell: ['#5b7a8c', '#7f8a62', '#b07c5e', '#6c7196'],
  natur: ['#616f43', '#9c5a34', '#87703f', '#446a62'],
  dunkel: ['#74452a', '#2f4f4a', '#672f35', '#3b4a66'],
  farbig: ['#cc6420', '#1f7884', '#bd9a22', '#a03a57'],
};
export function palette(style: LayoutStyle, accent: string): Palette {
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
function kueche(k: Kit): void {
  const { p, pal } = k;
  const runs: Suite[] = [];
  const flip = p.rng() < 0.5;
  const high = p.room.height >= 2.25;
  const most = p.area > 14 ? 7 : p.area > 8 ? 6 : 5;
  for (let n = most; n >= 3; n--) for (const up of high ? [true, false] : [false]) for (const f of [flip, !flip]) runs.push(single(kitchenRun(pal, n, up, f)));
  for (let n = most; n >= 3; n--) for (const f of [flip, !flip]) runs.push(single(kitchenRun(pal, n, false, f, true)));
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

const TEMPLATES: Record<TemplateName, (k: Kit) => void> = { hotelzimmer, bad, wohnzimmer, kueche, buero, restaurant, ...HOME_TEMPLATES };

/** „Küche“, „Büro“, „bathroom“ … → Vorlagenname (oder undefined). */
export function templateName(raw: string): TemplateName | undefined {
  const s = raw.trim().toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss');
  const alias: Record<string, TemplateName> = { salon: 'wohnzimmer', lounge: 'wohnzimmer', atelier: 'buero', speisekammer: 'hauswirtschaft', vorrat: 'hauswirtschaft', abstellraum: 'hauswirtschaft', waeschekammer: 'hauswirtschaft', korridor: 'flur', gang: 'flur', windfang: 'flur', badezimmer: 'bad', hotel: 'hotelzimmer', wohnen: 'wohnzimmer', office: 'buero', kitchen: 'kueche', bathroom: 'bad', wc: 'bad', gaestebad: 'bad', gaestewc: 'bad', toilette: 'bad', bedroom: 'schlafzimmer', gaestezimmer: 'schlafzimmer', elternzimmer: 'schlafzimmer', kind: 'kinderzimmer', kinder: 'kinderzimmer', spielzimmer: 'kinderzimmer', essen: 'esszimmer', dining: 'esszimmer', diele: 'flur', eingang: 'flur', halle: 'flur', foyer: 'flur', galerie: 'flur', bibliothek: 'bibliothek', leseraum: 'bibliothek', waschkueche: 'hauswirtschaft', technik: 'hauswirtschaft', hwr: 'hauswirtschaft', gym: 'fitness', sport: 'fitness', musik: 'musikzimmer', kino: 'heimkino', arbeitszimmer: 'buero', homeoffice: 'buero', studio: 'buero', balkon: 'terrasse', dachterrasse: 'terrasse', veranda: 'terrasse' };
  const known = (n: string): TemplateName | undefined => TEMPLATE_NAMES.find((t) => t === n) ?? (Object.hasOwn(alias, n) ? alias[n] : undefined);
  const exact = known(s);
  if (exact) return exact;
  // Zusammensetzungen und Zusätze: „Elternschlafzimmer“, „Gäste-WC“, „Kinderzimmer Mia“, „Fitnessraum“, „Bad oben“
  const words = s.split(/[^a-z]+/).filter(Boolean);
  for (const w of words) { const t = known(w) ?? known(w.replace(/(raum|zimmer|ecke|bereich)$/, '')); if (t) return t; }
  const names = [...TEMPLATE_NAMES, ...Object.keys(alias)].filter((n) => n.length >= 5).sort((a, b) => b.length - a.length);
  for (const w of words) { const n = names.find((x) => w.endsWith(x)) ?? names.find((x) => w.startsWith(x)); if (n) return known(n); }
  // Kurze Grundwörter nur am Wortende: „Elternbad“, „Dachbad“
  return words.some((w) => /(bad|wc)$/.test(w)) ? 'bad' : undefined;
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
