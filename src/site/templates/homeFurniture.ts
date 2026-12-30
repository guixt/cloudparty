/**
 * Möbel für Wohnhäuser: Kinderzimmer, Flur, Ankleide, Bibliothek, Hauswirtschaft, Fitness, Musik, Kino, Garage, Terrasse.
 * Gleiches System wie furniture.ts: Rücken −z, Vorderseite +z, y ab Fußboden.
 */
import type { PathPoint, Vec2 } from '../../../shared/freeform/types';
import type { MaterialSpec } from '../../../shared/types';
import { CERAMIC, CHROME, GLASS, GLOW, LEAF, LEAF2, MIRROR, SCREEN, ball, bx, circle, cy, ex, frontClear, piece, rb, roundRect, side, uFrame, type Palette } from './furniture';
import type { Part, Piece } from './types';

const m = (color: string, roughness = 0.85): MaterialSpec => ({ color, roughness });
const TOYS = ['#e2604f', '#f0b840', '#4f9bc9', '#6fb27a', '#b57fc4'].map((c) => m(c, 0.6));
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
const vase = (x: number, y: number, z: number, mat: MaterialSpec): Part[] => [{ name: 'Vase', shape: { kind: 'lathe', profile: [[0, 0], [0.045, 0], [0.075, 0.08], [0.06, 0.16], [0.03, 0.21], [0.04, 0.24], [0.03, 0.24]] }, pos: [x, y, z], material: mat, soft: true }, ball('Blüten', [0.24, 0.2, 0.24], [x, y + 0.24, z], LEAF2)];

// ---------------------------------------------------------------- Kinder

export function kidsBed(p: Palette, color: MaterialSpec): Piece {
  return piece('Kinderbett', 1.0, 0.95, 2.06, [
    ...[-1, 1].map((s) => side('Bettseite', [[-0.98, 0.1], [0.98, 0.1], [0.98, 0.36], [-0.35, 0.36], [-0.55, 0.62], [-0.98, 0.62]], 0.03, [s * 0.485, 0, 0], p.wood)),
    rb('Kopfteil', [1.0, 0.95, 0.05], [0, 0, -1.0], 0.02, color), rb('Fußteil', [1.0, 0.5, 0.05], [0, 0, 1.0], 0.02, color),
    rb('Matratze', [0.92, 0.18, 1.92], [0, 0.2, 0], 0.06, p.linen), rb('Decke', [0.94, 0.1, 1.25], [0, 0.34, 0.32], 0.045, color, true),
    rb('Kissen', [0.6, 0.13, 0.36], [0, 0.37, -0.72], 0.06, p.linen, true),
    ball('Teddy', [0.17, 0.2, 0.15], [0.22, 0.44, -0.42], m('#a97a4f')), ball('Teddykopf', [0.13, 0.13, 0.13], [0.22, 0.6, -0.42], m('#b98a5e')),
  ], [{ x: 0.85, z: 0.2, w: 0.7, d: 1.3 }]);
}
/** Etagenbett mit Leiter vorn. */
export function bunkBed(p: Palette, color: MaterialSpec): Piece {
  const parts: Part[] = [];
  for (const x of [-0.98, 0.98]) for (const z of [-0.45, 0.45]) parts.push(bx('Pfosten', [0.07, 1.75, 0.07], [x, 0, z], p.wood));
  for (const y of [0.28, 1.2]) {
    parts.push(bx('Lattenrost', [1.96, 0.06, 0.92], [0, y, 0], p.wood), rb('Matratze', [1.9, 0.14, 0.86], [0, y + 0.06, 0], 0.05, p.linen), rb('Decke', [1.2, 0.08, 0.88], [0.3, y + 0.17, 0], 0.035, y < 1 ? color : TOYS[2], true), rb('Kissen', [0.34, 0.11, 0.56], [-0.72, y + 0.2, 0], 0.05, p.linen, true));
    if (y > 1) parts.push(bx('Absturzschutz', [1.4, 0.08, 0.025], [-0.28, y + 0.36, 0.45], p.wood, true), bx('Rückwand', [1.96, 0.08, 0.025], [0, y + 0.36, -0.45], p.wood, true));
  }
  for (const x of [0.5, 0.88]) parts.push(bx('Leiterholm', [0.04, 1.6, 0.04], [x, 0, 0.5], p.wood, true));
  for (const y of [0.3, 0.58, 0.86, 1.14, 1.42]) parts.push(bx('Sprosse', [0.4, 0.035, 0.035], [0.69, y, 0.5], p.wood, true));
  return piece('Etagenbett', 2.06, 1.75, 1.04, parts, [{ x: 0, z: 0.87, w: 1.9, d: 0.7 }]);
}
export function toyShelf(p: Palette, rng: () => number): Piece {
  const parts: Part[] = [rb('Korpus', [1.4, 0.72, 0.36], [0, 0, -0.01], 0.015, p.linen)];
  for (const r of range(2)) for (const c of range(4)) parts.push(rb('Kiste', [0.3, 0.27, 0.05], [(c - 1.5) * 0.34, 0.06 + r * 0.33, 0.16], 0.02, TOYS[Math.floor(rng() * TOYS.length)], true));
  parts.push(...range(3).map((i) => bx('Bauklotz', [0.09, 0.09, 0.09], [-0.5 + i * 0.1, 0.72, 0.02], TOYS[i], true)), bx('Bauklotz', [0.09, 0.09, 0.09], [-0.45, 0.81, 0.02], TOYS[4], true), ball('Ball', [0.2, 0.2, 0.2], [0.42, 0.72, 0], TOYS[0]));
  return piece('Spielzeugregal', 1.4, 0.95, 0.38, parts, [frontClear(1.4, 0.38, 0.6)]);
}
export function roundRug(p: Palette, r: number, color = p.accent): Piece {
  return { name: 'Runder Teppich', w: 2 * r, d: 2 * r, y0: 0, y1: 0.014, flat: true, parts: [{ name: 'Teppich', shape: { kind: 'cylinder', size: [2 * r, 0.008, 2 * r] }, pos: [0, 0, 0], material: color, soft: true }, { name: 'Teppichfeld', shape: { kind: 'cylinder', size: [1.5 * r, 0.013, 1.5 * r] }, pos: [0, 0, 0], material: p.linen, soft: true }] };
}
export function playTent(p: Palette, color: MaterialSpec): Piece {
  return piece('Spielzelt', 1.2, 1.62, 1.2, [{ name: 'Zelttuch', shape: { kind: 'lathe', profile: [[0.6, 0], [0.04, 1.45], [0.02, 1.45], [0.57, 0]] }, pos: [0, 0, 0], material: color }, cy('Spitze', 0.03, 0.24, [0, 1.38, 0], p.wood, true), rb('Eingang', [0.42, 0.7, 0.04], [0, 0.02, 0.46], 0.018, p.linen, true)], undefined, { airy: true });
}

// ---------------------------------------------------------------- Flur und Ankleide

export function coatRack(p: Palette, w = 1.2): Piece {
  const n = Math.round(w / 0.24);
  return piece('Garderobe', w, 1.9, 0.38, [
    bx('Paneel', [w, 1.45, 0.03], [0, 0.45, -0.17], p.wood), bx('Hutablage', [w, 0.03, 0.28], [0, 1.78, -0.05], p.wood, true),
    rb('Sitzpolster', [w, 0.08, 0.36], [0, 0.42, 0], 0.03, p.accent), bx('Bank', [w, 0.05, 0.36], [0, 0.37, 0], p.wood), ...[-1, 1].map((s) => bx('Wange', [0.04, 0.37, 0.34], [s * (w / 2 - 0.03), 0, 0], p.wood)),
    ...range(n).map((i) => cy('Haken', 0.025, 0.05, [(i - (n - 1) / 2) * 0.22, 1.55, -0.12], p.metal, true)),
    rb('Mantel', [0.34, 0.85, 0.12], [-w * 0.28, 0.72, -0.07], 0.05, p.fabric, true), rb('Jacke', [0.32, 0.62, 0.11], [w * 0.1, 0.94, -0.075], 0.05, p.accent, true),
    ...[-0.18, 0.02, 0.2].flatMap((x, i) => [0, 1].map((k) => rb('Schuh', [0.09, 0.08, 0.25], [x + k * 0.1 - 0.1, 0, 0.02], 0.03, i % 2 ? p.dark : p.accent, true))),
  ], [frontClear(w, 0.38, 0.6)]);
}
export function consoleTable(p: Palette, w = 1.0): Piece {
  return piece('Konsole mit Spiegel', w, 1.95, 0.34, [
    ex('Platte', roundRect(w, 0.34, 0.03), 0.035, [0, 0.78, 0], p.wood, 0.008), ...[-1, 1].map((s) => side('Gestell', uFrame(0.28, 0.78, 0.03), 0.03, [s * (w / 2 - 0.07), 0, 0], p.metal)),
    { ...ex('Spiegelrahmen', roundRect(w * 0.7, 0.03, 0.01), 0.95, [0, 1.0, -0.15], p.wood), soft: true, notAtWindow: true }, { ...bx('Spiegel', [w * 0.7 - 0.08, 0.87, 0.012], [0, 1.04, -0.13], MIRROR, true), notAtWindow: true },
    ...vase(w * 0.3, 0.815, 0, p.accent), cy('Schale', 0.18, 0.05, [-w * 0.25, 0.815, 0.02], CERAMIC, true),
  ], [frontClear(w, 0.34, 0.6)]);
}
export function shoeCabinet(p: Palette): Piece {
  return piece('Schuhschrank', 0.9, 1.05, 0.28, [rb('Korpus', [0.9, 1.05, 0.26], [0, 0, -0.01], 0.012, p.wood), ...range(3).map((i) => bx('Klappe', [0.86, 0.31, 0.018], [0, 0.05 + i * 0.33, 0.126], p.front, true))], [frontClear(0.9, 0.28, 0.6)]);
}
export function clothesRail(p: Palette, w: number, rng: () => number): Piece {
  const colors = [p.accent, p.fabric, p.soft, p.linen, p.dark];
  const n = Math.floor((w - 0.3) / 0.11);
  return piece('Offener Kleiderschrank', w, 2.15, 0.6, [
    bx('Rückwand', [w, 2.15, 0.02], [0, 0, -0.29], p.wood), ...[-1, 1].map((s) => bx('Seite', [0.03, 2.15, 0.6], [s * (w / 2 - 0.015), 0, 0], p.wood)), bx('Bord', [w - 0.06, 0.03, 0.56], [0, 1.78, 0], p.wood), bx('Unterteil', [w - 0.06, 0.36, 0.56], [0, 0, 0], p.wood),
    ...range(Math.max(1, Math.round((w - 0.06) / 0.6))).map((i, _, a) => bx('Schublade', [(w - 0.1) / a.length - 0.02, 0.3, 0.02], [(i - (a.length - 1) / 2) * ((w - 0.1) / a.length), 0.03, 0.29], p.front, true)),
    bx('Kleiderstange', [w - 0.06, 0.025, 0.025], [0, 1.68, 0], p.metal, true), bx('Lichtleiste', [w - 0.1, 0.015, 0.02], [0, 1.765, 0.24], GLOW, true),
    ...range(n).map((i) => rb('Kleidung', [0.07, 0.75 + rng() * 0.35, 0.44], [-w / 2 + 0.2 + i * 0.11, 0.56 + rng() * 0.04, 0], 0.025, colors[Math.floor(rng() * colors.length)], true)),
    ...range(Math.floor(w / 0.5)).map((i) => rb('Schachtel', [0.34, 0.2, 0.36], [-w / 2 + 0.3 + i * 0.48, 1.81, 0], 0.01, i % 2 ? p.linen : p.accent, true)),
  ], [frontClear(w, 0.6, 0.8)]);
}
export function vanity(p: Palette): Piece {
  return piece('Schminktisch', 1.1, 1.5, 0.46, [
    ex('Platte', roundRect(1.1, 0.46, 0.04), 0.035, [0, 0.72, 0], p.wood, 0.008), ...[-1, 1].map((s) => side('Gestell', uFrame(0.38, 0.72, 0.035), 0.035, [s * 0.47, 0, 0], p.metal)), bx('Schublade', [0.7, 0.12, 0.38], [0, 0.6, -0.01], p.front, true),
    { ...rb('Spiegel', [0.6, 0.62, 0.025], [0, 0.85, -0.2], 0.012, MIRROR, true), notAtWindow: true },
    cy('Flakon', 0.05, 0.1, [0.32, 0.755, -0.05], p.accent, true), cy('Flakon', 0.04, 0.14, [0.4, 0.755, -0.1], GLASS, true),
  ], [frontClear(1.1, 0.46, 0.75)]);
}
export function pouf(p: Palette): Piece {
  return piece('Hocker', 0.44, 0.44, 0.44, [ex('Polsterhocker', circle(0.22), 0.4, [0, 0.03, 0], p.accent, 0.05)]);
}
export function dresser(p: Palette, w = 1.2): Piece {
  return piece('Kommode', w, 1.12, 0.45, [bx('Sockel', [w - 0.08, 0.08, 0.38], [0, 0, 0], p.dark, true), rb('Korpus', [w, 0.74, 0.43], [0, 0.08, -0.01], 0.015, p.wood), ...range(3).flatMap((r) => [-1, 1].map((s) => bx('Schublade', [w / 2 - 0.03, 0.215, 0.018], [(s * w) / 4, 0.105 + r * 0.235, 0.21], p.front, true))), ...vase(w * 0.32, 0.82, 0, p.stone), rb('Bücher', [0.24, 0.07, 0.17], [-w * 0.28, 0.82, 0], 0.008, p.accent, true)], [frontClear(w, 0.45, 0.7)]);
}

// ---------------------------------------------------------------- Wohnen: Kamin, Klavier, Kino

export function fireplace(p: Palette): Piece {
  return piece('Kamin', 1.5, 1.28, 0.5, [
    rb('Kaminbank', [1.5, 0.22, 0.5], [0, 0, 0], 0.015, p.stone), bx('Rückwand', [1.5, 0.95, 0.06], [0, 0.22, -0.22], p.dark), ...[-1, 1].map((s) => bx('Pfeiler', [0.28, 0.75, 0.4], [s * 0.6, 0.22, -0.05], p.stone)), bx('Sturz', [1.48, 0.2, 0.4], [0, 0.97, -0.05], p.stone), rb('Sims', [1.56, 0.06, 0.48], [0, 1.17, -0.01], 0.015, p.wood),
    ...[-0.14, 0.02, 0.16].map((x, i) => ({ ...cy('Scheit', 0.09, 0.42, [x, 0.24, -0.08 + i * 0.03], m('#5a3b26'), true), yaw: i * 40 })), ball('Glut', [0.6, 0.16, 0.24], [0, 0.22, -0.06], { color: '#ff7a2c', emissive: '#ff5a10', emissiveIntensity: 1.6 }), ...[-0.13, 0.02, 0.15].map((x, i) => ball('Flamme', [0.12, 0.3 - i * 0.05, 0.1], [x, 0.3, -0.06], { color: '#ffc04a', emissive: '#ff9a2c', emissiveIntensity: 1.8 })),
    ...vase(0.55, 1.23, 0, p.accent), { name: 'Kaminlicht', shape: { kind: 'light', intensity: 0.4, range: 5 }, pos: [0, 0.6, 0.4], material: m('#ffb066'), soft: true },
  ], [frontClear(1.5, 0.5, 0.9)]);
}
export function grandPiano(p: Palette): Piece {
  const lack: MaterialSpec = { color: '#17161a', roughness: 0.12, clearcoat: 1, reflect: 0.5 };
  const body: PathPoint[] = [{ p: [-0.75, 0.55] }, { p: [0.75, 0.55] }, { p: [0.75, -0.05] }, { p: [0.55, -0.5], bulge: 0.12 }, { p: [0.2, -0.98], bulge: 0.2 }, { p: [-0.55, -1.0], bulge: 0.1 }, { p: [-0.75, -0.8] }];
  return piece('Flügel', 1.5, 1.35, 2.3, [
    ex('Korpus', body, 0.32, [0, 0.62, 0.35], lack, 0.015), bx('Klaviatur', [1.22, 0.03, 0.17], [0, 0.72, 0.99], m('#f5f2ea', 0.3), true), ...range(9).map((i) => bx('Schwarze Tasten', [0.035, 0.02, 0.1], [-0.54 + i * 0.135, 0.75, 0.96], lack, true)),
    bx('Klaviaturboden', [1.5, 0.08, 0.24], [0, 0.64, 0.98], lack), rb('Notenpult', [0.7, 0.24, 0.02], [0, 0.95, 0.68], 0.008, lack, true), ...([[-0.6, 0.75], [0.6, 0.75], [0, -0.42]] as Vec2[]).map(([x, z]) => cy('Bein', 0.09, 0.62, [x, 0, z], lack)),
    { ...ex('Klavierbank', roundRect(0.75, 0.32, 0.03), 0.09, [0, 0.4, 1.38], p.fabric, 0.02), soft: true }, ...[-1, 1].map((s) => bx('Bankbein', [0.05, 0.4, 0.26], [s * 0.3, 0, 1.38], lack, true)),
  ], [{ x: 0, z: 1.75, w: 1, d: 0.7 }]);
}
export function speaker(p: Palette): Piece {
  return piece('Standlautsprecher', 0.26, 1.05, 0.3, [rb('Gehäuse', [0.26, 1.05, 0.29], [0, 0, 0], 0.02, p.dark), ...[0.12, 0.38, 0.7].map((y) => ball('Membran', [0.19, 0.19, 0.05], [0, y, 0.135], p.metal))]);
}
export function cinemaScreen(p: Palette, w: number): Piece {
  const h = w * 0.5;
  return { name: 'Leinwand', w: w + 0.2, d: 0.08, y0: 0.7, y1: 0.7 + h + 0.12, parts: [bx('Rahmen', [w + 0.12, h + 0.12, 0.03], [0, 0.7, -0.02], p.dark, true), bx('Bild', [w, h, 0.012], [0, 0.76, 0.002], { color: '#7fa6c9', emissive: '#5f8fc0', emissiveIntensity: 0.7 }, true)] };
}
export function cinemaSeat(p: Palette): Piece {
  return piece('Kinosessel', 0.8, 1.02, 0.95, [rb('Unterbau', [0.76, 0.3, 0.8], [0, 0.04, 0.02], 0.05, p.accent), rb('Sitz', [0.52, 0.14, 0.62], [0, 0.32, 0.1], 0.06, p.accent), rb('Lehne', [0.56, 0.72, 0.2], [0, 0.3, -0.34], 0.08, p.accent), ...[-1, 1].map((s) => rb('Armlehne', [0.13, 0.32, 0.72], [s * 0.33, 0.28, 0.02], 0.05, p.accent)), cy('Becherhalter', 0.08, 0.02, [0.33, 0.6, 0.22], p.metal, true)]);
}

// ---------------------------------------------------------------- Hauswirtschaft und Fitness

export function washer(p: Palette, name = 'Waschmaschine'): Piece {
  return piece(name, 0.6, 0.86, 0.62, [rb('Gehäuse', [0.6, 0.86, 0.58], [0, 0, -0.01], 0.02, CERAMIC), bx('Bedienfeld', [0.56, 0.1, 0.012], [0, 0.73, 0.285], p.dark, true), ball('Türring', [0.4, 0.4, 0.06], [0, 0.22, 0.27], CHROME), ball('Bullauge', [0.3, 0.3, 0.09], [0, 0.27, 0.27], SCREEN)], [frontClear(0.6, 0.62, 0.7)]);
}
export function laundryShelf(p: Palette): Piece {
  return piece('Wäscheregal', 1.0, 1.9, 0.4, [...[-1, 1].map((s) => bx('Seite', [0.03, 1.9, 0.38], [s * 0.485, 0, 0], p.wood)), ...[0.1, 0.55, 1.0, 1.45, 1.86].map((y) => bx('Boden', [0.94, 0.025, 0.38], [0, y, 0], p.wood)), ...[0.125, 0.575].flatMap((y) => [-0.24, 0.24].map((x) => rb('Wäschekorb', [0.4, 0.28, 0.32], [x, y, 0], 0.03, p.rug, true))), ...range(3).map((i) => rb('Handtücher', [0.24, 0.2 + i * 0.04, 0.28], [-0.3 + i * 0.3, 1.025, 0], 0.03, [p.linen, p.accent, p.soft][i], true)), ...range(4).map((i) => cy('Flasche', 0.09, 0.24, [-0.33 + i * 0.2, 1.475, 0], [p.accent, CERAMIC, p.fabric, p.linen][i], true))], [frontClear(1, 0.4, 0.6)]);
}
export function utilitySink(p: Palette): Piece {
  return piece('Ausgussbecken', 0.6, 1.2, 0.55, [bx('Unterschrank', [0.58, 0.62, 0.5], [0, 0, -0.02], p.front), ex('Becken', roundRect(0.6, 0.55, 0.05), 0.24, [0, 0.62, 0], CERAMIC, 0.015, [roundRect(0.5, 0.44, 0.05)]), bx('Beckenboden', [0.5, 0.02, 0.44], [0, 0.64, 0], CERAMIC, true), cy('Hahn', 0.03, 0.3, [0, 0.86, -0.24], CHROME, true), bx('Auslauf', [0.025, 0.025, 0.2], [0, 1.14, -0.15], CHROME, true)], [frontClear(0.6, 0.55, 0.7)]);
}
export function boiler(p: Palette): Piece {
  return piece('Warmwasserspeicher', 0.6, 1.7, 0.6, [ex('Speicher', circle(0.28), 1.55, [0, 0.08, 0], CERAMIC, 0.06), ...[-0.15, 0.15].map((x) => cy('Rohr', 0.035, 0.5, [x, 1.2, -0.28], p.metal, true)), bx('Anzeige', [0.16, 0.1, 0.03], [0, 1.1, 0.27], p.dark, true)]);
}
export function treadmill(p: Palette): Piece {
  return piece('Laufband', 0.85, 1.4, 1.8, [rb('Rahmen', [0.8, 0.16, 1.75], [0, 0.02, 0], 0.04, p.dark), bx('Lauffläche', [0.52, 0.02, 1.5], [0, 0.175, 0.1], SCREEN), ...[-1, 1].map((s) => side('Holm', [[-0.72, 0.15], [-0.62, 0.15], [-0.78, 1.15], [-0.35, 1.05], [-0.35, 1.1], [-0.88, 1.24]], 0.05, [s * 0.36, 0, 0], p.metal)), rb('Konsole', [0.8, 0.3, 0.06], [0, 1.1, -0.82], 0.02, p.dark, true)], [{ x: 0, z: 1.25, w: 0.8, d: 0.7 }]);
}
export function weightBench(p: Palette): Piece {
  const disc = (x: number): Part => ({ name: 'Hantelscheibe', shape: { kind: 'profile', outline: range(20).map((i): Vec2 => [Math.cos((i / 20) * Math.PI * 2) * 0.2, Math.sin((i / 20) * Math.PI * 2) * 0.2]), height: 0.05 }, pos: [x, 1.05, -0.42], material: p.dark, soft: true });
  return piece('Hantelbank', 1.6, 1.3, 1.5, [rb('Polster', [0.3, 0.1, 1.2], [0, 0.4, 0.1], 0.04, p.accent), ...[-0.35, 0.55].map((z) => bx('Fuß', [0.4, 0.4, 0.06], [0, 0, z], p.metal)), ...[-1, 1].map((s) => bx('Ständer', [0.05, 1.05, 0.06], [s * 0.45, 0, -0.45], p.metal)), bx('Stange', [1.5, 0.03, 0.03], [0, 1.04, -0.42], CHROME, true), ...[-0.68, -0.62, 0.62, 0.68].map(disc)], [{ x: 0, z: 1.05, w: 1, d: 0.6 }]);
}
export function dumbbells(p: Palette): Piece {
  return piece('Hantelregal', 1.2, 0.85, 0.42, [...[0.25, 0.65].map((y) => bx('Ablage', [1.2, 0.04, 0.34], [0, y, 0], p.metal)), ...[-1, 1].map((s) => bx('Wange', [0.05, 0.8, 0.4], [s * 0.57, 0, 0], p.dark)), ...[0.29, 0.69].flatMap((y) => range(4).flatMap((i) => [-1, 1].map((s) => rb('Hantel', [0.08, 0.14, 0.14], [-0.4 + i * 0.27 + s * 0.06, y, 0], 0.03, i % 2 ? p.accent : p.dark, true))))], [frontClear(1.2, 0.42, 0.7)]);
}
export function yogaMat(p: Palette): Piece {
  return { name: 'Yogamatte', w: 0.65, d: 1.8, y0: 0, y1: 0.012, flat: true, parts: [bx('Yogamatte', [0.65, 0.01, 1.8], [0, 0, 0], p.accent, true)] };
}
export function wallMirror(p: Palette, w: number): Piece {
  return { name: 'Spiegelwand', w, d: 0.05, y0: 0.31, y1: 2.1, parts: [bx('Rahmen', [w, 1.75, 0.02], [0, 0.32, -0.012], p.metal, true), bx('Spiegel', [w - 0.05, 1.7, 0.01], [0, 0.345, 0.004], MIRROR, true)] };
}

// ---------------------------------------------------------------- Garage und Terrasse

/** Auto, 4,3 m lang, Front bei +z. */
export function car(p: Palette, color: MaterialSpec): Piece {
  const lack: MaterialSpec = { ...color, roughness: 0.25, clearcoat: 1, reflect: 0.45 };
  const wheel = (x: number, z: number): Part[] => [[0.34, p.dark, 0.22], [0.2, CHROME, 0.235]].map(([r, mat, t]) => ({ name: r === 0.34 ? 'Reifen' : 'Felge', shape: { kind: 'profile', outline: range(20).map((i): Vec2 => [Math.cos((i / 20) * Math.PI * 2) * (r as number), Math.sin((i / 20) * Math.PI * 2) * (r as number)]), height: t as number }, pos: [x, 0.34, z], material: mat as MaterialSpec, soft: true }));
  const low: Vec2[] = [[-2.12, 0.3], [2.08, 0.28], [2.16, 0.5], [2.1, 0.72], [1.95, 0.8], [1.0, 0.92], [-1.6, 0.96], [-2.08, 0.92], [-2.17, 0.7]];
  const cabin: Vec2[] = [[1.02, 0.9], [0.35, 1.38], [0.1, 1.45], [-0.95, 1.45], [-1.25, 1.36], [-1.75, 0.93]];
  return piece('Auto', 1.86, 1.48, 4.34, [
    side('Karosserie', low, 1.78, [0, 0, 0], lack), side('Kabine', cabin, 1.5, [0, 0, 0], { color: '#1c2630', roughness: 0.08, reflect: 0.6, clearcoat: 1 }), side('Dach', [[0.2, 1.42], [-1.0, 1.42], [-1.28, 1.36], [-1.1, 1.47], [-0.9, 1.49], [0.06, 1.49], [0.3, 1.42]], 1.4, [0, 0, 0], lack),
    ...[-1, 1].flatMap((s) => [...wheel(s * 0.8, 1.32), ...wheel(s * 0.8, -1.32), rb('Scheinwerfer', [0.34, 0.13, 0.06], [s * 0.64, 0.6, 2.1], 0.03, GLOW, true), rb('Rücklicht', [0.36, 0.1, 0.05], [s * 0.64, 0.74, -2.12], 0.02, { color: '#c8281e', emissive: '#a01810', emissiveIntensity: 0.6 }, true), rb('Außenspiegel', [0.16, 0.12, 0.1], [s * 0.93, 0.95, 0.72], 0.03, lack, true)]),
    bx('Kennzeichen', [0.5, 0.11, 0.02], [0, 0.42, 2.14], CERAMIC, true),
  ], [{ x: 1.3, z: 0, w: 0.7, d: 1.6 }]);
}
export function workbench(p: Palette, w = 1.8): Piece {
  return piece('Werkbank', w, 1.9, 0.62, [bx('Arbeitsplatte', [w, 0.06, 0.6], [0, 0.84, 0], p.wood), ...[-1, 1].map((s) => rb('Unterschrank', [0.5, 0.84, 0.56], [s * (w / 2 - 0.27), 0, 0], 0.01, p.accent)), { ...bx('Lochwand', [w, 0.9, 0.02], [0, 0.98, -0.29], p.linen, true), notAtWindow: true }, ...range(5).map((i) => ({ ...rb('Werkzeug', [0.05 + (i % 2) * 0.05, 0.3 - (i % 3) * 0.05, 0.03], [(i - 2) * 0.3, 1.25, -0.265], 0.01, i % 2 ? p.dark : p.metal, true), notAtWindow: true })), rb('Werkzeugkasten', [0.42, 0.2, 0.22], [w * 0.22, 0.9, 0.02], 0.02, m('#b8402e', 0.5), true)], [frontClear(w, 0.62, 0.8)]);
}
export function tyres(p: Palette): Piece {
  return piece('Reifenstapel', 0.68, 0.9, 0.68, range(4).map((i) => ({ name: 'Reifen', shape: { kind: 'lathe', profile: [[0.2, 0], [0.32, 0], [0.34, 0.03], [0.34, 0.18], [0.32, 0.21], [0.2, 0.21], [0.2, 0]] }, pos: [0, i * 0.22, 0], material: p.dark })));
}
export function bicycle(p: Palette, color: MaterialSpec): Piece {
  // Reifen als fast geschlossener Ring (ein Umriss darf sich nicht berühren)
  const arc = (r: number, dir: 1 | -1): Vec2[] => range(25).map((i): Vec2 => { const a = ((dir > 0 ? i : 24 - i) / 24) * Math.PI * 1.996; return [Math.cos(a) * r, Math.sin(a) * r]; });
  const ring = (z: number): Part => ({ name: 'Rad', shape: { kind: 'profile', outline: [...arc(0.33, 1), ...arc(0.29, -1)], height: 0.035 }, pos: [0, 0.33, z], material: p.dark, soft: true });
  const bar = (a: Vec2, b: Vec2, t = 0.035): Part => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); const n: Vec2 = [(-(b[1] - a[1]) / l) * (t / 2), ((b[0] - a[0]) / l) * (t / 2)]; return { ...side('Rahmen', [[a[0] + n[0], a[1] + n[1]], [b[0] + n[0], b[1] + n[1]], [b[0] - n[0], b[1] - n[1]], [a[0] - n[0], a[1] - n[1]]], t, [0, 0, 0], color), soft: true }; };
  return piece('Fahrrad', 0.55, 1.05, 1.75, [ring(-0.52), ring(0.52), bar([-0.52, 0.33], [-0.05, 0.3]), bar([-0.05, 0.3], [-0.2, 0.82]), bar([-0.2, 0.76], [0.36, 0.76]), bar([-0.05, 0.3], [0.36, 0.72]), bar([0.33, 0.95], [0.52, 0.33]), bar([-0.52, 0.33], [-0.19, 0.74], 0.025), rb('Sattel', [0.14, 0.06, 0.26], [0, 0.86, -0.22], 0.025, p.dark, true), bx('Lenker', [0.5, 0.03, 0.03], [0, 0.97, 0.33], CHROME, true)]);
}
export function sunLounger(p: Palette): Piece {
  return piece('Sonnenliege', 0.72, 0.85, 1.95, [side('Gestell', [[-0.95, 0.22], [0.95, 0.22], [0.95, 0.28], [-0.95, 0.28]], 0.68, [0, 0, 0], p.wood), ...[-0.75, 0.75].map((z) => bx('Fuß', [0.6, 0.22, 0.06], [0, 0, z], p.wood)), rb('Auflage', [0.62, 0.1, 1.25], [0, 0.28, 0.33], 0.045, p.linen), { ...side('Rückenteil', [[-0.9, 0.72], [-0.82, 0.8], [-0.24, 0.38], [-0.3, 0.28]], 0.62, [0, 0, 0], p.linen) }, rb('Nackenrolle', [0.5, 0.11, 0.16], [0, 0.72, -0.78], 0.05, p.accent, true)]);
}
export function parasolTable(p: Palette): Piece {
  return piece('Tisch mit Sonnenschirm', 1.2, 2.6, 1.2, [ex('Tischplatte', circle(0.6), 0.035, [0, 0.71, 0], p.wood, 0.01), { name: 'Tischfuß', shape: { kind: 'lathe', profile: [[0.3, 0], [0.3, 0.05], [0.05, 0.09], [0.05, 0.71]] }, pos: [0, 0, 0], material: p.dark }, cy('Schirmstange', 0.045, 2.45, [0, 0.05, 0], p.wood, true), { name: 'Schirm', shape: { kind: 'lathe', profile: [[1.35, 0], [0.7, 0.28], [0.05, 0.42], [0, 0.42]] }, pos: [0, 2.14, 0], material: p.accent, soft: true }], undefined, { airy: true });
}
export function outdoorChair(p: Palette): Piece {
  return piece('Gartenstuhl', 0.56, 0.84, 0.58, [...[-1, 1].map((s) => side('Seitenteil', [[-0.27, 0], [-0.23, 0], [-0.2, 0.36], [0.2, 0.36], [0.23, 0], [0.27, 0], [0.25, 0.62], [-0.25, 0.66], [-0.28, 0.84], [-0.31, 0.84]], 0.035, [s * 0.255, 0, 0], p.wood)), rb('Sitzkissen', [0.48, 0.09, 0.5], [0, 0.36, 0], 0.035, p.linen), rb('Rückenkissen', [0.48, 0.38, 0.09], [0, 0.45, -0.23], 0.04, p.linen)]);
}
export function outdoorSofa(p: Palette, seats = 3): Piece {
  const w = seats * 0.72 + 0.16;
  return piece('Loungesofa', w, 0.78, 0.85, [rb('Korpus', [w, 0.28, 0.85], [0, 0, 0], 0.03, p.rug), rb('Rücken', [w, 0.42, 0.14], [0, 0.26, -0.35], 0.03, p.rug), ...[-1, 1].map((s) => rb('Armlehne', [0.12, 0.3, 0.8], [s * (w / 2 - 0.06), 0.26, 0], 0.03, p.rug)), ...range(seats).flatMap((i) => [rb('Sitzkissen', [0.7, 0.15, 0.66], [(i - (seats - 1) / 2) * 0.7, 0.28, 0.06], 0.05, p.linen), rb('Kissen', [0.6, 0.36, 0.15], [(i - (seats - 1) / 2) * 0.7, 0.42, -0.2], 0.06, i % 2 ? p.accent : p.linen, true)])]);
}
export function planter(p: Palette, w = 1.2, rng: () => number = () => 0.5): Piece {
  const n = Math.max(2, Math.round(w / 0.32));
  return piece('Pflanzkasten', w, 0.95, 0.42, [rb('Kasten', [w, 0.45, 0.42], [0, 0, 0], 0.02, p.stone), bx('Erde', [w - 0.06, 0.02, 0.36], [0, 0.44, 0], m('#4a3728', 1), true), ...range(n).map((i) => { const s = 0.34 + rng() * 0.12; return ball(i % 3 === 1 ? 'Blüten' : 'Grün', [s, s * 1.1, s], [(i - (n - 1) / 2) * ((w - 0.3) / Math.max(1, n - 1)), 0.4, (rng() - 0.5) * 0.06], i % 3 === 1 ? { ...p.accent } : i % 2 ? LEAF : LEAF2); })], undefined, { airy: true });
}
export function grill(p: Palette): Piece {
  return piece('Grill', 1.1, 1.15, 0.55, [bx('Unterschrank', [0.62, 0.72, 0.48], [0, 0.08, 0], p.dark), side('Haube', [[-0.24, 0.8], [0.24, 0.8], [0.22, 0.98], [0.08, 1.12], [-0.12, 1.12], [-0.23, 1.0]], 0.62, [0, 0, 0], p.metal), ...[-1, 1].map((s) => bx('Ablage', [0.24, 0.03, 0.42], [s * 0.43, 0.8, 0], p.metal, true)), bx('Griff', [0.44, 0.025, 0.03], [0, 0.92, 0.27], CHROME, true)], [frontClear(1.1, 0.55, 0.8)]);
}
