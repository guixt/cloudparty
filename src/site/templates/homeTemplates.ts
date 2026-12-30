/** Raumvorlagen für Wohnhäuser. Reine Funktionen über dem Platzsucher (planner.ts), wie in templates.ts. */
import { bed, chair, coffeeTable, desk, floorLamp, luggageBench, nightstand, officeChair, picture, rug, shelf, sofa, table, wardrobe } from './furniture';
import { bicycle, boiler, bunkBed, car, cinemaScreen, cinemaSeat, clothesRail, coatRack, consoleTable, dresser, dumbbells, fireplace, grandPiano, grill, kidsBed, laundryShelf, outdoorChair, outdoorSofa, parasolTable, planter, playTent, pouf, roundRug, shoeCabinet, speaker, sunLounger, toyShelf, treadmill, tyres, utilitySink, vanity, wallMirror, washer, weightBench, workbench, yogaMat } from './homeFurniture';
import { addLight, decorate, diningSet, facing, it, joinShelves, lounge, range, single, wallLen, withAisle, type Kit } from './kit';
import type { Score } from './planner';
import type { Piece, Suite } from './types';

const near = (k: Kit): Score => (c) => -Math.hypot(c.anchor.x - k.p.center[0], c.anchor.z - k.p.center[1]);
const free = (piece: Piece): Suite => ({ items: [it(piece, 0, 0)] });
const mid: Score = (c) => 2 - Math.abs(c.along - 0.5) * 3;
const CARS = ['#a8322c', '#2f5d8a', '#d8d6cf', '#3c5a48', '#c98a2b'];

function schlafzimmer(k: Kit): void {
  const { p, pal, o } = k;
  const widths = o.beds === 'single' ? [1.0, 0.9] : [1.8, 1.6, 1.4, 1.0];
  const beds = widths.map((w): Suite => {
    const b = bed(pal, w, w >= 1.4 ? 'both' : 'left');
    const nx = w / 2 + 0.28;
    return { items: [it(b, 0, b.d / 2), it(rug(pal, w + 1.3, 1.6), 0, 1.7, 0, true), it(nightstand(pal), -nx, 0.2, 0, true), it(nightstand(pal), nx, 0.2, 0, true), it(picture(pal, w * 0.65, 0.55, 1.4), 0, 0.025, 0, true)] };
  });
  const got = p.atWall('Bett', beds, (c) => k.farFromDoor(c) * 1.1 - Math.abs(c.along - 0.5) * 3 + wallLen(c) * 0.15);
  const at = got?.[0].anchor;
  p.atWall('Kleiderschrank', [2.5, 2.0, 1.5, 1.0].map((w) => single(wardrobe(pal, w))), (c) => k.corner(c) * 2 - Math.min(4, p.doorDistance([c.anchor.x, c.anchor.z])) * 0.6);
  if (p.area > 13) p.atWall('Kommode', [single(dresser(pal)), single(dresser(pal, 0.9))], facing(at));
  if (p.area > 17) p.atWall('Schminktisch', [{ items: [it(vanity(pal), 0, 0.23), it(pouf(pal), 0, 0.62)] }], k.corner, true);
  if (p.area > 15 && at) {
    const r = (at.yaw * Math.PI) / 180;
    p.exact(luggageBench(pal, 1.3), { x: at.x + Math.sin(r) * 2.42, z: at.z + Math.cos(r) * 2.42, yaw: at.yaw });
  }
  if (p.area > 22) lounge(k, 'Leseplatz');
  addLight(k, undefined, 0.35, 0.5);
  decorate(k, p.area > 14 ? 1 : 0, 1);
}

function kinderzimmer(k: Kit): void {
  const { p, pal, o } = k;
  const bunk: Suite = { items: [it(bunkBed(pal, pal.accent), 0, 0.52)] };
  const one = (): Suite[] => { const b = kidsBed(pal, pal.accent); return [{ corner: 'start', items: [it(b, 0, b.d / 2)] }, { items: [it(b, 0, b.d / 2)] }]; };
  p.atWall('Bett', o.beds === 'twin' ? [bunk, ...one()] : one(), (c) => k.farFromDoor(c) + k.corner(c));
  const work = (w: number): Suite => ({ items: [it(desk(pal, w, 0.6, false), 0, 0.3), it(officeChair(pal), 0, 0.78, 180)] });
  p.atWall('Schreibtisch', [work(1.3), work(1.1), work(0.9)], (c) => mid(c) * 0.5);
  p.atWall('Kleiderschrank', [1.5, 1.0].map((w) => single(wardrobe(pal, w))), (c) => k.corner(c) * 2);
  p.atWall('Spielzeugregal', [single(toyShelf(pal, p.rng))], mid);
  p.inRoom('Spielteppich', [free(roundRug(pal, 0.9)), free(roundRug(pal, 0.65))], near(k), true);
  if (p.area > 13) p.atWall('Spielzelt', [{ items: [it(playTent(pal, pal.accent), 0, 0.62)] }], (c) => k.corner(c) * 3, true);
  if (p.area > 16) p.atWall('Regal', [single(shelf(pal, 0.8, p.rng))], k.corner, true);
  addLight(k, undefined, 0.4, 0.55);
  decorate(k, 0, 2);
}

function esszimmer(k: Kit): void {
  const { p, pal } = k;
  const sets = [[3.0, 1.05], [2.4, 1.0], [2.0, 0.95], [1.6, 0.9], [1.2, 0.8]].map(([w, d]) => { const s = withAisle(diningSet(table(pal, w, d), () => chair(pal, pal.accent), w >= 2)); return { ...s, items: [...s.items, it(rug(pal, w + 1.3, d + 1.6), 0, 0, 0, true)] }; });
  const got = p.inRoom('Esstisch', sets, (c) => near(k)(c) * 1.5);
  p.atWall('Anrichte', [single(dresser(pal, 1.6)), single(dresser(pal, 1.2))], mid);
  if (p.area > 18) p.atWall('Kamin', [single(fireplace(pal))], mid, true);
  if (p.area > 14) p.atWall('Regal', [single(joinShelves(k, 2)), single(shelf(pal, 0.8, p.rng))], k.corner, true);
  addLight(k, got ? [{ ...got[0].anchor }] : undefined, 0.85, 0.6, 'Pendelleuchte');
  decorate(k, 2, 2);
}

function flur(k: Kit): void {
  const { p, pal } = k;
  const wide = Math.min(...p.walls.filter((w) => w.len > 1).map((w) => p.depthOf(w)).filter(Number.isFinite)) > 1.5;
  if (wide || p.area > 6) p.atWall('Garderobe', [1.6, 1.2, 0.9].map((w) => single(coatRack(pal, w))), (c) => mid(c) * 0.3 - Math.min(3, p.doorDistance([c.anchor.x, c.anchor.z])) * 0.2, !wide);
  p.atWall('Konsole', [single(consoleTable(pal, 1.1)), single(consoleTable(pal, 0.8))], mid, true);
  if (p.area > 7) p.atWall('Schuhschrank', [single(shoeCabinet(pal))], k.corner, true);
  if (p.area > 16) p.atWall('Bank', [single(luggageBench(pal, 1.4))], mid, true);
  if (p.area > 5) p.inRoom('Läufer', [2.6, 1.8].map((w) => free(rug(pal, w, 0.9))), near(k), true);
  addLight(k, undefined, 0.2, 0.4);
  decorate(k, p.area > 9 ? 1 : 0, p.area > 5 ? 3 : 1);
}

function ankleide(k: Kit): void {
  const { p, pal } = k;
  for (let i = 0; i < 3; i++) p.atWall('Kleiderschrank', [3.0, 2.4, 1.8, 1.2, 0.9].map((w) => single(clothesRail(pal, w, p.rng))), (c) => wallLen(c) * 0.4 + k.corner(c), i > 0);
  p.atWall('Spiegel', [{ items: [it(wallMirror(pal, 0.8), 0, 0.025)] }], mid, true);
  if (p.area > 9) p.inRoom('Hocker', [free(pouf(pal))], near(k), true);
  addLight(k, undefined, 0.2, 0.4);
}

function bibliothek(k: Kit): void {
  const { p, pal } = k;
  const walls = p.area > 20 ? 5 : p.area > 12 ? 4 : 2;
  // Erst der Leseplatz in der Ecke, dann alle übrigen Wände voller Bücher
  lounge(k, 'Leseplatz');
  for (let i = 0; i < walls; i++) p.atWall('Bücherregal', [4, 3, 2, 1].map((n) => single(joinShelves(k, n))), (c) => wallLen(c) * 0.3 + k.corner(c) * 0.5, i > 1);
  if (p.area > 14) p.inRoom('Lesetisch', [withAisle(diningSet(table(pal, 1.8, 0.95, 'Lesetisch'), () => chair(pal, pal.accent))), withAisle(diningSet(table(pal, 1.2, 0.8, 'Lesetisch'), () => chair(pal, pal.accent)))], near(k), true);
  if (p.area > 22) p.atWall('Kamin', [single(fireplace(pal))], mid, true);
  addLight(k, undefined, 0.45, 0.5);
  decorate(k, 1, 0);
}

function hauswirtschaft(k: Kit): void {
  const { p, pal } = k;
  p.atWall('Waschmaschine und Trockner', [{ items: [it(washer(pal), -0.32, 0.31), it(washer(pal, 'Trockner'), 0.32, 0.31)] }, single(washer(pal))], k.corner);
  p.atWall('Ausgussbecken', [single(utilitySink(pal))], k.corner);
  p.atWall('Wäscheregal', [single(laundryShelf(pal))], k.corner);
  p.atWall('Warmwasserspeicher', [single(boiler(pal))], (c) => k.corner(c) * 2, true);
  addLight(k, undefined, 0.15, 0.36);
}

function fitness(k: Kit): void {
  const { p, pal } = k;
  p.atWall('Laufband', [{ items: [it(treadmill(pal), 0, 0.95)] }], k.farFromDoor);
  p.atWall('Hantelregal', [single(dumbbells(pal))], mid);
  p.inRoom('Hantelbank', [free(weightBench(pal))], k.farFromDoor, p.area < 12);
  p.atWall('Spiegelwand', [2.4, 1.6, 1.0].map((w) => ({ items: [it(wallMirror(pal, w), 0, 0.025)] })), mid, true);
  for (let i = 0; i < (p.area > 16 ? 2 : 1); i++) p.inRoom('Yogamatte', [free(yogaMat(pal))], near(k), true);
  addLight(k, undefined, 0.2, 0.45);
  decorate(k, 1, 0);
}

function musikzimmer(k: Kit): void {
  const { p, pal } = k;
  p.inRoom('Flügel', [free(grandPiano(pal))], (c) => k.farFromDoor(c) - Math.hypot(c.anchor.x - p.center[0], c.anchor.z - p.center[1]) * 0.3);
  p.atWall('Lautsprecher', [{ items: [it(speaker(pal), -0.9, 0.15), it(dresser(pal, 1.2), 0, 0.225), it(speaker(pal), 0.9, 0.15)] }], mid);
  p.atWall('Sofa', [sofa(pal, 3), sofa(pal, 2)].map((s) => ({ items: [it(s, 0, s.d / 2), it(floorLamp(pal), s.w / 2 + 0.3, 0.25, 0, true)] })), mid);
  p.atWall('Regal', [single(shelf(pal, 0.9, p.rng))], k.corner, true);
  addLight(k, undefined, 0.4, 0.55);
  decorate(k, 1, 2);
}

function heimkino(k: Kit): void {
  const { p, pal } = k;
  const rows: Suite[] = [];
  for (const w of [3.0, 2.4, 1.8]) for (const [n, r] of [[4, 2], [3, 2], [4, 1], [3, 1], [2, 1]]) {
    const s = cinemaScreen(pal, w);
    if (s.y1 > p.room.height - 0.05) continue;
    rows.push({ items: [it(s, 0, 0.04), it(speaker(pal), -w / 2 - 0.3, 0.17, 0, true), it(speaker(pal), w / 2 + 0.3, 0.17, 0, true), ...range(r).flatMap((j) => range(n).map((i) => it(cinemaSeat(pal), (i - (n - 1) / 2) * 0.84, w * 0.95 + 0.6 + j * 1.35, 180)))] });
  }
  p.atWall('Leinwand mit Sesseln', rows, mid);
  p.atWall('Snackbar', [single(dresser(pal, 1.2))], k.corner, true);
  addLight(k, undefined, 0.2, 0.4);
}

function garage(k: Kit): void {
  const { p, pal } = k;
  const max = k.o.max ?? 2;
  for (let i = 0; i < Math.min(3, max); i++) p.inRoom('Auto', [free(car(pal, { color: CARS[Math.floor(p.rng() * CARS.length)] }))], (c) => near(k)(c) * 0.3 + k.farFromDoor(c) * 0.2, i > 0);
  p.atWall('Werkbank', [single(workbench(pal)), single(workbench(pal, 1.3))], k.farFromDoor, true);
  p.atWall('Fahrrad', [{ items: [it(bicycle(pal, pal.accent), 0, 0.32, 90)] }], k.corner, true);
  p.atWall('Reifenstapel', [{ items: [it(tyres(pal), 0, 0.36)] }], (c) => k.corner(c) * 2, true);
  addLight(k, undefined, 0.15, 0.4);
}

function terrasse(k: Kit): void {
  const { p, pal } = k;
  if (p.area > 14) {
    const s = outdoorSofa(pal, 3);
    p.atWall('Lounge', [{ items: [it(s, 0, s.d / 2), it(coffeeTable(pal, 1.1, 0.6), 0, 1.45), it(outdoorChair(pal), -0.95, 2.1, 150, true), it(outdoorChair(pal), 0.95, 2.1, -150, true)] }], mid, true);
  }
  const t = parasolTable(pal);
  const seats = (n: number): Suite => ({ items: [it(t, 0, 0), ...range(n).map((i) => { const a = (i / n) * 2 * Math.PI; return it(outdoorChair(pal), Math.sin(a) * 0.78, Math.cos(a) * 0.78, (a * 180) / Math.PI + 180); })] });
  if (p.area > 7) p.inRoom('Gartentisch', [seats(4), seats(2)], k.farFromDoor, true);
  else p.inRoom('Balkonstühle', [{ items: [it(outdoorChair(pal), -0.35, 0), it(outdoorChair(pal), 0.35, 0)] }, free(outdoorChair(pal))], near(k), true);
  if (p.area > 22) p.inRoom('Sonnenliegen', [{ items: [it(sunLounger(pal), -0.5, 0), it(sunLounger(pal), 0.5, 0)] }, free(sunLounger(pal))], k.farFromDoor, true);
  if (p.area > 12) p.atWall('Grill', [single(grill(pal))], k.corner, true);
  for (let i = 0; i < Math.min(4, Math.ceil(p.area / 8)); i++) p.atWall('Pflanzkasten', [1.4, 1.0, 0.7].map((w) => single(planter(pal, w, p.rng))), (c) => k.corner(c) + p.rng(), true);
}

export const HOME_TEMPLATES = { schlafzimmer, kinderzimmer, esszimmer, flur, ankleide, bibliothek, hauswirtschaft, fitness, musikzimmer, heimkino, garage, terrasse };
