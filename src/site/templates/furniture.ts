/**
 * Möbel aus Teilen (runde Quader, Extrusionen, Grundformen) mit üblichen Maßen. Reine Funktionen: Maße und Farben → `Piece`.
 * Lokales System: Rücken bei z = −d/2, Vorderseite bei z = +d/2, y ab Fußboden.
 */
import type { PathPoint, Vec2, Vec3 } from '../../../shared/freeform/types';
import type { MaterialSpec } from '../../../shared/types';
import type { LocalRect, Part, Piece } from './types';

export interface Palette {
  wood: MaterialSpec;
  dark: MaterialSpec;
  fabric: MaterialSpec;
  soft: MaterialSpec;
  accent: MaterialSpec;
  linen: MaterialSpec;
  metal: MaterialSpec;
  front: MaterialSpec;
  stone: MaterialSpec;
  rug: MaterialSpec;
}
export const CERAMIC: MaterialSpec = { color: '#dcdedd', roughness: 0.2, clearcoat: 0.4 };
export const CHROME: MaterialSpec = { color: '#b9bfc3', metallic: 0.45, roughness: 0.25 };
export const GLASS: MaterialSpec = { color: '#cfe4ea', alpha: 0.28, roughness: 0.06 };
export const MIRROR: MaterialSpec = { color: '#a9bcc4', metallic: 0.5, roughness: 0.08 };
export const SCREEN: MaterialSpec = { color: '#11151a', roughness: 0.22 };
export const LEAF: MaterialSpec = { color: '#4d7a4a', roughness: 0.8 };
export const LEAF2: MaterialSpec = { color: '#5f8f55', roughness: 0.8 };
export const GLOW: MaterialSpec = { color: '#fff3dc', emissive: '#ffdca6', emissiveIntensity: 0.9 };

export const rb = (name: string, size: Vec3, pos: Vec3, radius: number, material: MaterialSpec, soft = false): Part => ({ name, shape: { kind: 'rbox', size, radius }, pos, material, ...(soft ? { soft } : {}) });
export const bx = (name: string, size: Vec3, pos: Vec3, material: MaterialSpec, soft = false): Part => ({ name, shape: { kind: 'box', size }, pos, material, ...(soft ? { soft } : {}) });
export const cy = (name: string, dia: number, h: number, pos: Vec3, material: MaterialSpec, soft = false): Part => ({ name, shape: { kind: 'cylinder', size: [dia, h, dia] }, pos, material, ...(soft ? { soft } : {}) });
export const ball = (name: string, size: Vec3, pos: Vec3, material: MaterialSpec): Part => ({ name, shape: { kind: 'sphere', size }, pos, material, soft: true });
export const ex = (name: string, outline: PathPoint[], height: number, pos: Vec3, material: MaterialSpec, bevel = 0, holes?: PathPoint[][]): Part => ({ name, shape: { kind: 'extrude', outline, height, ...(bevel ? { bevel } : {}), ...(holes ? { holes } : {}) }, pos, material });
/** Hochkant stehendes Seitenteil: Umriss [z, y], `t` dick. */
export const side = (name: string, outline: Vec2[], t: number, pos: Vec3, material: MaterialSpec): Part => ({ name, shape: { kind: 'profile', outline, height: t }, pos, material });

/** Kreis um (0, 0). */
export const circle = (r: number): PathPoint[] => [{ p: [-r, 0], bulge: r }, { p: [r, 0], bulge: r }];
/** Rechteck mit runden Ecken um (0, 0). */
export function roundRect(w: number, d: number, r: number): PathPoint[] {
  const b = r * (1 - Math.SQRT1_2);
  const x = w / 2;
  const z = d / 2;
  return [{ p: [-x + r, z] }, { p: [x - r, z], bulge: b }, { p: [x, z - r] }, { p: [x, -z + r], bulge: b }, { p: [x - r, -z] }, { p: [-x + r, -z], bulge: b }, { p: [-x, -z + r] }, { p: [-x, z - r], bulge: b }];
}
/** U-förmiges Gestell als Seitenteil: zwei Beine und oberer Riegel. */
export const uFrame = (d: number, h: number, t = 0.05): Vec2[] => [[-d / 2, 0], [-d / 2 + t, 0], [-d / 2 + t, h - t], [d / 2 - t, h - t], [d / 2 - t, 0], [d / 2, 0], [d / 2, h], [-d / 2, h]];

export const piece = (name: string, w: number, h: number, d: number, parts: Part[], clear?: LocalRect[], extra: Partial<Piece> = {}): Piece => ({ name, w, d, y0: 0, y1: h, parts, ...(clear ? { clear } : {}), ...extra });
/** Bewegungsfläche vor der Vorderseite. */
export const frontClear = (w: number, d: number, depth: number): LocalRect => ({ x: 0, z: d / 2 + depth / 2, w, d: depth });

// ---------------------------------------------------------------- Schlafen

export function bed(p: Palette, w: number, sides: 'both' | 'left' | 'right' | 'none', name = w >= 1.4 ? 'Doppelbett' : 'Einzelbett'): Piece {
  const d = 2.12;
  const parts: Part[] = [
    rb('Kopfteil', [w + 0.06, 1.1, 0.1], [0, 0, -d / 2 + 0.05], 0.04, p.fabric),
    bx('Sockel', [w - 0.16, 0.1, 1.8], [0, 0, 0.05], p.dark, true),
    rb('Bettkasten', [w, 0.22, 2.02], [0, 0.1, 0.05], 0.03, p.fabric),
    rb('Matratze', [w - 0.04, 0.22, 1.98], [0, 0.3, 0.05], 0.07, p.linen),
    rb('Decke', [w + 0.02, 0.12, 1.32], [0, 0.44, 0.4], 0.055, p.linen, true),
    rb('Tagesdecke', [w + 0.05, 0.13, 0.55], [0, 0.445, 0.72], 0.06, p.accent, true),
  ];
  const n = w >= 1.4 ? 2 : 1;
  const pw = Math.min(0.72, (w - 0.16) / n - 0.04);
  for (let i = 0; i < n; i++) {
    const x = (i - (n - 1) / 2) * (w / n);
    parts.push(rb('Kissen', [pw, 0.16, 0.42], [x, 0.5, -0.68], 0.075, p.linen, true));
    parts.push(rb('Zierkissen', [0.42, 0.13, 0.26], [x, 0.53, -0.36], 0.06, p.accent, true));
  }
  const lane = 0.7;
  const clear: LocalRect[] = [];
  if (sides === 'both' || sides === 'left') clear.push({ x: -w / 2 - 0.03 - lane / 2, z: 0.35, w: lane, d: 1.3 });
  if (sides === 'both' || sides === 'right') clear.push({ x: w / 2 + 0.03 + lane / 2, z: 0.35, w: lane, d: 1.3 });
  if (sides === 'none') clear.push(frontClear(w, d, lane));
  return piece(name, w + 0.06, 1.1, d, parts, clear);
}
export function nightstand(p: Palette): Piece {
  return piece('Nachttisch mit Lampe', 0.46, 0.9, 0.4, [
    rb('Korpus', [0.46, 0.34, 0.4], [0, 0.14, 0], 0.02, p.wood),
    bx('Sockel', [0.36, 0.14, 0.3], [0, 0, 0], p.dark, true),
    bx('Schublade', [0.42, 0.13, 0.012], [0, 0.31, 0.2], p.front, true),
    cy('Lampenfuß', 0.05, 0.22, [0, 0.48, -0.03], p.metal, true),
    { name: 'Lampenschirm', shape: { kind: 'lathe', profile: [[0.13, 0], [0.09, 0.2], [0.085, 0.2], [0.125, 0]] }, pos: [0, 0.67, -0.03], material: GLOW, soft: true },
  ]);
}
export function wardrobe(p: Palette, w: number): Piece {
  const doors = Math.max(2, Math.round(w / 0.5));
  const dw = w / doors;
  const parts: Part[] = [bx('Sockel', [w - 0.06, 0.08, 0.52], [0, 0, -0.02], p.dark), rb('Korpus', [w, 2.02, 0.56], [0, 0.08, -0.02], 0.012, p.wood)];
  for (let i = 0; i < doors; i++) {
    const x = (i - (doors - 1) / 2) * dw;
    parts.push(bx('Tür', [dw - 0.012, 1.94, 0.02], [x, 0.12, 0.27], p.front, true));
    parts.push(bx('Griff', [0.016, 0.32, 0.03], [x + (i % 2 ? -1 : 1) * (dw / 2 - 0.05), 0.95, 0.29], p.metal, true));
  }
  return piece('Kleiderschrank', w, 2.1, 0.61, parts, [frontClear(w, 0.61, 0.7)]);
}
export function luggageBench(p: Palette, w = 1.1): Piece {
  return piece('Polsterbank', w, 0.46, 0.42, [rb('Polster', [w, 0.13, 0.42], [0, 0.33, 0], 0.05, p.accent), side('Gestell', uFrame(0.36, 0.34, 0.03), 0.03, [-w / 2 + 0.12, 0, 0], p.metal), side('Gestell', uFrame(0.36, 0.34, 0.03), 0.03, [w / 2 - 0.12, 0, 0], p.metal)]);
}

// ---------------------------------------------------------------- Sitzen und Tische

/** Stuhl, 0,45 m breit, Sitzhöhe 0,46 m, blickt nach +z. */
export function chair(p: Palette, seat: MaterialSpec = p.fabric): Piece {
  const frame: Vec2[] = [[-0.23, 0], [-0.19, 0], [-0.19, 0.38], [0.17, 0.38], [0.17, 0], [0.21, 0], [0.21, 0.42], [-0.19, 0.42], [-0.21, 0.86], [-0.25, 0.86]];
  return piece('Stuhl', 0.45, 0.88, 0.5, [
    side('Seitenteil', frame, 0.03, [-0.2, 0, 0], p.wood),
    side('Seitenteil', frame, 0.03, [0.2, 0, 0], p.wood),
    rb('Sitz', [0.43, 0.06, 0.44], [0, 0.4, 0], 0.025, seat),
    rb('Lehne', [0.4, 0.3, 0.045], [0, 0.57, -0.215], 0.02, seat),
  ]);
}
export function officeChair(p: Palette): Piece {
  return piece('Bürostuhl', 0.6, 1.02, 0.6, [
    ex('Fußkreuz', star(0.29, 0.1), 0.05, [0, 0.03, 0], p.dark),
    cy('Säule', 0.06, 0.36, [0, 0.07, 0], p.metal, true),
    rb('Sitz', [0.5, 0.09, 0.48], [0, 0.42, 0.02], 0.04, p.fabric),
    rb('Lehne', [0.46, 0.52, 0.07], [0, 0.5, -0.24], 0.034, p.fabric),
    rb('Armlehne', [0.05, 0.22, 0.26], [-0.275, 0.45, 0], 0.02, p.dark, true),
    rb('Armlehne', [0.05, 0.22, 0.26], [0.275, 0.45, 0], 0.02, p.dark, true),
  ]);
}
/** Fünfstrahliger Stern (Fußkreuz). */
function star(r: number, inner: number): PathPoint[] {
  return Array.from({ length: 10 }, (_, i): PathPoint => {
    const a = (Math.PI / 5) * i + Math.PI / 2;
    const q = i % 2 === 0 ? r : inner * 0.6;
    return { p: [Math.cos(a) * q, Math.sin(a) * q] };
  });
}
export function table(p: Palette, w: number, d: number, name = 'Esstisch'): Piece {
  return piece(name, w, 0.75, d, [ex('Tischplatte', roundRect(w, d, 0.05), 0.04, [0, 0.71, 0], p.wood, 0.01), side('Gestell', uFrame(d - 0.16, 0.71), 0.05, [-w / 2 + 0.09, 0, 0], p.metal), side('Gestell', uFrame(d - 0.16, 0.71), 0.05, [w / 2 - 0.09, 0, 0], p.metal)]);
}
/** Runder oder eckiger Bistrotisch mit Mittelfuß und kleinem Gedeck. */
export function bistroTable(p: Palette, w: number, d: number, round: boolean, name = `Tisch für ${w >= 1.1 ? 4 : 2}`): Piece {
  const foot = Math.min(0.46, d * 0.65);
  const parts: Part[] = [ex('Tischplatte', round ? circle(w / 2) : roundRect(w, d, 0.05), 0.035, [0, 0.715, 0], p.wood, 0.01)];
  for (const x of w >= 1.1 ? [-w * 0.27, w * 0.27] : [0])
    parts.push({ name: 'Tischfuß', shape: { kind: 'lathe', profile: [[foot / 2, 0], [foot / 2, 0.015], [0.04, 0.05], [0.03, 0.12], [0.03, 0.66], [0.09, 0.715]] }, pos: [x, 0, 0], material: p.dark });
  parts.push(cy('Windlicht', 0.07, 0.09, [0, 0.75, 0], GLOW, true));
  return piece(name, w, 0.84, d, parts);
}
/** Sofa mit n Sitzplätzen (Sitzbreite 0,7 m). */
export function sofa(p: Palette, seats: number): Piece {
  const inner = seats * 0.7;
  const w = inner + 0.36;
  const d = 0.95;
  const parts: Part[] = [
    bx('Füße', [w - 0.2, 0.1, d - 0.2], [0, 0, 0], p.dark, true),
    rb('Unterbau', [w - 0.02, 0.2, d - 0.02], [0, 0.1, 0], 0.05, p.fabric),
    rb('Rücken', [w - 0.1, 0.6, 0.2], [0, 0.2, -d / 2 + 0.11], 0.08, p.fabric),
    rb('Armlehne', [0.18, 0.5, d - 0.03], [-w / 2 + 0.09, 0.12, 0], 0.07, p.fabric),
    rb('Armlehne', [0.18, 0.5, d - 0.03], [w / 2 - 0.09, 0.12, 0], 0.07, p.fabric),
  ];
  for (let i = 0; i < seats; i++) {
    const x = (i - (seats - 1) / 2) * 0.7;
    parts.push(rb('Sitzpolster', [0.69, 0.17, 0.72], [x, 0.27, 0.1], 0.06, p.soft));
    parts.push(rb('Rückenpolster', [0.67, 0.42, 0.18], [x, 0.42, -0.19], 0.08, p.soft));
  }
  parts.push(rb('Zierkissen', [0.42, 0.4, 0.13], [-inner / 2 + 0.24, 0.44, -0.04], 0.06, p.accent, true));
  if (seats > 1) parts.push(rb('Zierkissen', [0.36, 0.34, 0.12], [inner / 2 - 0.22, 0.44, -0.04], 0.055, p.wood.color ? { color: p.wood.color, roughness: 0.9 } : p.accent, true));
  return piece(`Sofa (${seats} Sitze)`, w, 0.86, d, parts);
}
export function armchair(p: Palette): Piece {
  return piece('Sessel', 0.82, 0.86, 0.84, [
    bx('Füße', [0.6, 0.12, 0.6], [0, 0, 0], p.dark, true),
    rb('Unterbau', [0.78, 0.2, 0.8], [0, 0.12, 0], 0.06, p.accent),
    rb('Rücken', [0.72, 0.62, 0.18], [0, 0.24, -0.32], 0.08, p.accent),
    rb('Armlehne', [0.14, 0.42, 0.72], [-0.34, 0.16, 0.03], 0.06, p.accent),
    rb('Armlehne', [0.14, 0.42, 0.72], [0.34, 0.16, 0.03], 0.06, p.accent),
    rb('Sitzpolster', [0.54, 0.16, 0.6], [0, 0.3, 0.1], 0.06, p.accent),
  ]);
}
export function coffeeTable(p: Palette, w = 1.1, d = 0.6): Piece {
  return piece('Couchtisch', w, 0.46, d, [
    ex('Platte', roundRect(w, d, d / 2 - 0.01), 0.035, [0, 0.36, 0], p.wood, 0.01),
    ex('Ablage', roundRect(w * 0.75, d * 0.68, d * 0.33), 0.02, [0, 0.14, 0], p.wood),
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => cy('Bein', 0.035, 0.36, [sx * w * 0.29, 0, sz * d * 0.22], p.metal, true))),
    rb('Bücher', [0.26, 0.05, 0.19], [-0.2, 0.395, 0.02], 0.006, p.accent, true),
    cy('Schale', 0.18, 0.05, [0.2, 0.395, -0.03], CERAMIC, true),
  ]);
}
export function sideTable(p: Palette): Piece {
  return piece('Beistelltisch', 0.42, 0.5, 0.42, [ex('Platte', circle(0.21), 0.025, [0, 0.475, 0], p.wood, 0.008), { name: 'Fuß', shape: { kind: 'lathe', profile: [[0.15, 0], [0.15, 0.015], [0.022, 0.03], [0.022, 0.475]] }, pos: [0, 0, 0], material: p.metal }]);
}
export function stool(p: Palette): Piece {
  return piece('Barhocker', 0.4, 0.68, 0.4, [ex('Sitz', circle(0.19), 0.06, [0, 0.62, 0], p.fabric, 0.025), { name: 'Fuß', shape: { kind: 'lathe', profile: [[0.2, 0], [0.2, 0.015], [0.03, 0.035], [0.025, 0.62]] }, pos: [0, 0, 0], material: p.metal }, { name: 'Fußring', shape: { kind: 'lathe', profile: [[0.13, 0], [0.15, 0], [0.15, 0.02], [0.13, 0.02]] }, pos: [0, 0.24, 0], material: p.metal, soft: true }]);
}

// ---------------------------------------------------------------- Wohnen und Arbeiten

export function tvBoard(p: Palette, w = 1.8): Piece {
  const tv = Math.min(1.45, w - 0.2);
  const n = Math.round(w / 0.6);
  return piece('TV-Board mit Fernseher', w, 1.42, 0.42, [
    bx('Sockel', [w - 0.2, 0.1, 0.3], [0, 0, 0], p.dark, true),
    rb('Korpus', [w, 0.4, 0.4], [0, 0.1, -0.01], 0.015, p.wood),
    ...Array.from({ length: n }, (_, i) => bx('Front', [w / n - 0.014, 0.34, 0.018], [(i - (n - 1) / 2) * (w / n), 0.13, 0.194], p.front, true)),
    bx('Standfuß', [0.4, 0.03, 0.2], [0, 0.5, -0.03], p.dark, true),
    bx('Hals', [0.08, 0.1, 0.04], [0, 0.52, -0.05], p.dark, true),
    rb('Bildschirm', [tv, tv * 0.565, 0.045], [0, 0.59, -0.04], 0.012, SCREEN),
  ]);
}
export function shelf(p: Palette, w = 0.9, rng: () => number = () => 0.5): Piece {
  const h = 1.95;
  const d = 0.32;
  const parts: Part[] = [bx('Rückwand', [w - 0.02, h - 0.02, 0.015], [0, 0.01, -d / 2 + 0.01], p.wood, true), bx('Seite', [0.03, h, d], [-w / 2 + 0.015, 0, 0], p.wood), bx('Seite', [0.03, h, d], [w / 2 - 0.015, 0, 0], p.wood)];
  const books = [p.accent, p.fabric, p.dark, p.linen];
  for (let i = 0; i < 6; i++) {
    const y = 0.06 + i * 0.37;
    if (y > h - 0.03) break;
    parts.push(bx('Boden', [w - 0.06, 0.025, d - 0.02], [0, Math.min(y, h - 0.025), 0.005], p.wood));
    if (i === 5) continue;
    const bw = (w - 0.12) * (0.3 + rng() * 0.45);
    parts.push(bx('Bücher', [bw, 0.2 + rng() * 0.07, 0.2], [(rng() < 0.5 ? -1 : 1) * ((w - 0.08 - bw) / 2), y + 0.025, -0.01], books[Math.floor(rng() * books.length)], true));
  }
  return piece('Regal', w, h, d, parts, [frontClear(w, d, 0.6)]);
}
export function floorLamp(p: Palette): Piece {
  return piece('Stehlampe', 0.42, 1.6, 0.42, [cy('Fuß', 0.3, 0.025, [0, 0, 0], p.metal), cy('Stange', 0.025, 1.36, [0, 0.02, 0], p.metal, true), { name: 'Schirm', shape: { kind: 'lathe', profile: [[0.21, 0], [0.15, 0.27], [0.145, 0.27], [0.205, 0]] }, pos: [0, 1.32, 0], material: GLOW, soft: true }], undefined, { airy: true });
}
export function plant(p: Palette, rng: () => number): Piece {
  const parts: Part[] = [{ name: 'Topf', shape: { kind: 'lathe', profile: [[0.12, 0], [0.17, 0.32], [0.15, 0.32], [0.14, 0.28], [0, 0.28]] }, pos: [0, 0, 0], material: rng() < 0.5 ? p.linen : p.stone }, cy('Stamm', 0.035, 0.55, [0, 0.26, 0], p.dark, true)];
  for (let i = 0; i < 5; i++) {
    const a = i * 2.4 + rng();
    const s = 0.22 + rng() * 0.08;
    const r = i === 4 ? 0 : 0.1;
    parts.push(ball('Laub', [s, s * 1.25, s], [Math.cos(a) * r, 0.58 + i * 0.13, Math.sin(a) * r], i % 2 ? LEAF : LEAF2));
  }
  return piece('Zimmerpflanze', 0.46, 1.45, 0.46, parts, undefined, { airy: true });
}
/** Flach (Quader, 1 cm), damit Möbel darauf stehen können. */
export function rug(p: Palette, w: number, d: number): Piece {
  return { name: 'Teppich', w, d, y0: 0, y1: 0.012, flat: true, parts: [bx('Teppich', [w, 0.008, d], [0, 0, 0], p.fabric, true), bx('Teppichfeld', [w - 0.2, 0.012, d - 0.2], [0, 0, 0], p.rug, true)] };
}
export function picture(p: Palette, w: number, h: number, y: number, name = 'Wandbild'): Piece {
  return { name, w, d: 0.05, y0: y, y1: y + h, parts: [bx('Rahmen', [w, h, 0.03], [0, y, -0.01], p.dark, true), bx('Passepartout', [w - 0.05, h - 0.05, 0.01], [0, y + 0.025, 0.008], p.linen, true), bx('Bild', [w * 0.62, h * 0.62, 0.01], [0, y + h * 0.19, 0.012], p.accent, true)] };
}
export function wallTv(): Piece {
  return { name: 'Fernseher', w: 1.0, d: 0.06, y0: 1.3, y1: 1.88, parts: [bx('Halterung', [0.3, 0.3, 0.02], [0, 1.44, -0.02], SCREEN, true), rb('Bildschirm', [1.0, 0.58, 0.035], [0, 1.3, 0.008], 0.01, SCREEN, true)] };
}
export function whiteboard(p: Palette): Piece {
  return { name: 'Whiteboard', w: 1.8, d: 0.06, y0: 0.95, y1: 2.0, parts: [bx('Rahmen', [1.8, 1.05, 0.025], [0, 0.95, -0.015], p.metal, true), bx('Tafel', [1.75, 1.0, 0.01], [0, 0.975, 0], CERAMIC, true), bx('Ablage', [0.9, 0.02, 0.03], [0, 0.955, 0.012], p.metal, true)] };
}
export function desk(p: Palette, w = 1.6, d = 0.8, screen = true): Piece {
  const parts: Part[] = [ex('Tischplatte', roundRect(w, d, 0.03), 0.03, [0, 0.72, 0], p.wood, 0.008), side('Gestell', uFrame(d - 0.12, 0.72), 0.05, [-w / 2 + 0.08, 0, 0], p.metal), side('Gestell', uFrame(d - 0.12, 0.72), 0.05, [w / 2 - 0.08, 0, 0], p.metal)];
  if (screen) {
    parts.push(rb('Bildschirm', [0.62, 0.37, 0.03], [0, 0.88, -d / 2 + 0.17], 0.01, SCREEN, true), bx('Ständer', [0.05, 0.16, 0.04], [0, 0.75, -d / 2 + 0.14], p.dark, true), bx('Standfuß', [0.24, 0.012, 0.18], [0, 0.75, -d / 2 + 0.16], p.dark, true), rb('Tastatur', [0.43, 0.02, 0.13], [0, 0.75, 0.12], 0.008, p.front, true));
  } else {
    parts.push(rb('Mappe', [0.32, 0.02, 0.24], [-w / 4, 0.75, 0], 0.006, p.accent, true), cy('Lampenfuß', 0.03, 0.3, [w / 2 - 0.18, 0.75, -d / 2 + 0.16], p.metal, true), ball('Leuchte', [0.16, 0.14, 0.16], [w / 2 - 0.18, 1.02, -d / 2 + 0.16], GLOW));
  }
  return piece('Schreibtisch', w, screen ? 1.26 : 1.17, d, parts);
}
export function cabinet(p: Palette, w = 1.2, h = 1.2, name = 'Aktenschrank'): Piece {
  const n = Math.max(2, Math.round(w / 0.45));
  return piece(name, w, h, 0.45, [bx('Sockel', [w - 0.04, 0.06, 0.4], [0, 0, 0], p.dark, true), rb('Korpus', [w, h - 0.06, 0.42], [0, 0.06, -0.01], 0.012, p.wood), ...Array.from({ length: n }, (_, i) => bx('Front', [w / n - 0.012, h - 0.12, 0.018], [(i - (n - 1) / 2) * (w / n), 0.09, 0.208], p.front, true))], [frontClear(w, 0.45, 0.7)]);
}
/** Deckenlampe; `h` = Raumhöhe. */
export function ceilingLamp(p: Palette, h: number, drop: number, dia: number, light: { intensity: number; range: number } | null, name = 'Deckenlampe'): Piece {
  const y = h - 0.03 - drop;
  const parts: Part[] = [cy('Baldachin', 0.12, 0.03, [0, h - 0.05, 0], p.metal, true), cy('Kabel', 0.012, Math.max(0.02, drop - 0.2), [0, y + 0.18, 0], p.dark, true), { name: 'Schirm', shape: { kind: 'lathe', profile: [[dia / 2, 0], [dia * 0.34, 0.16], [0.03, 0.2], [0, 0.2]] }, pos: [0, y, 0], material: p.accent, soft: true }, ball('Leuchtmittel', [dia * 0.4, 0.12, dia * 0.4], [0, y + 0.02, 0], GLOW)];
  if (light) parts.push({ name: 'Licht', shape: { kind: 'light', ...light }, pos: [0, Math.max(0.5, y - 0.1), 0], material: { color: '#ffe9c8' }, soft: true });
  return { name, w: dia, d: dia, y0: y, y1: h - 0.02, parts };
}

// ---------------------------------------------------------------- Bad

export function toilet(): Piece {
  const bowl: PathPoint[] = [{ p: [-0.18, 0.1], bulge: 0.2 }, { p: [0.18, 0.1] }, { p: [0.16, -0.18] }, { p: [-0.16, -0.18] }];
  const seat: PathPoint[] = [{ p: [-0.19, 0.1], bulge: 0.205 }, { p: [0.19, 0.1] }, { p: [0.17, -0.17] }, { p: [-0.17, -0.17] }];
  return piece('WC', 0.42, 1.0, 0.62, [
    bx('Vorwand', [0.42, 0.98, 0.14], [0, 0, -0.24], CERAMIC),
    bx('Abdeckung', [0.42, 0.02, 0.14], [0, 0.98, -0.24], CHROME, true),
    bx('Drückerplatte', [0.24, 0.16, 0.01], [0, 0.78, -0.168], CHROME, true),
    ex('Becken', bowl, 0.38, [0, 0.03, 0.0], CERAMIC, 0.03),
    { ...ex('Sitz', seat, 0.04, [0, 0.41, 0.0], CERAMIC, 0.015), soft: true },
  ], [{ x: 0, z: 0.31 + 0.3, w: 0.6, d: 0.6 }]);
}
export function washstand(p: Palette, w: number): Piece {
  const top = roundRect(0.5, 0.36, 0.12);
  return piece('Waschtisch mit Spiegel', w, 1.95, 0.5, [
    rb('Unterschrank', [w, 0.46, 0.48], [0, 0.34, -0.01], 0.012, p.wood),
    bx('Fuge', [w - 0.02, 0.012, 0.012], [0, 0.57, 0.226], p.dark, true),
    bx('Platte', [w, 0.04, 0.5], [0, 0.8, 0], p.stone),
    { ...ex('Becken', top, 0.11, [0, 0.84, 0.02], CERAMIC, 0.012, [roundRect(0.45, 0.31, 0.1)]) },
    bx('Beckenboden', [0.42, 0.01, 0.28], [0, 0.845, 0.02], CERAMIC, true),
    cy('Armatur', 0.03, 0.26, [0, 0.84, -0.2], CHROME, true),
    bx('Auslauf', [0.03, 0.025, 0.15], [0, 1.08, -0.14], CHROME, true),
    { ...bx('Spiegelleuchte', [w - 0.1, 0.8, 0.02], [0, 1.15, -0.24], GLOW, true), notAtWindow: true },
    { ...bx('Spiegel', [w - 0.14, 0.76, 0.015], [0, 1.17, -0.225], MIRROR, true), notAtWindow: true },
  ], [frontClear(Math.max(0.6, w), 0.5, 0.7)]);
}
/** Kleines Handwaschbecken mit Spiegel für enge Bäder. */
export function handBasin(): Piece {
  return piece('Handwaschbecken', 0.45, 1.85, 0.34, [
    ex('Becken', roundRect(0.45, 0.34, 0.08), 0.14, [0, 0.72, 0], CERAMIC, 0.02, [roundRect(0.37, 0.24, 0.06)]),
    bx('Beckenboden', [0.38, 0.02, 0.26], [0, 0.73, 0], CERAMIC, true),
    cy('Armatur', 0.025, 0.14, [0, 0.86, -0.145], CHROME, true),
    bx('Auslauf', [0.022, 0.02, 0.1], [0, 0.98, -0.1], CHROME, true),
    cy('Siphon', 0.05, 0.22, [0, 0.5, -0.06], CHROME, true),
    { ...bx('Spiegel', [0.42, 0.7, 0.015], [0, 1.15, -0.155], MIRROR, true), notAtWindow: true },
  ], [{ x: 0, z: 0.17 + 0.3, w: 0.6, d: 0.6 }]);
}
/** Dusche für eine Ecke; `glass` = Seite der Glaswand (die Seite ohne Raumwand). */
export function shower(p: Palette, w: number, d: number, glass: 'left' | 'right'): Piece {
  const s = glass === 'left' ? -1 : 1;
  return piece('Dusche', w, 2.1, d, [
    ex('Duschwanne', roundRect(w, d, 0.03), 0.035, [0, 0, 0], CERAMIC, 0.01),
    { ...cy('Ablauf', 0.11, 0.006, [0, 0.035, 0], CHROME, true) },
    bx('Glaswand', [0.012, 2.0, d - 0.04], [s * (w / 2 - 0.02), 0.035, 0], GLASS),
    bx('Glasstück vorn', [w * 0.35, 2.0, 0.012], [s * w * 0.31, 0.035, d / 2 - 0.02], GLASS),
    bx('Profil', [0.02, 2.0, 0.02], [s * (w / 2 - 0.02), 0.035, d / 2 - 0.02], CHROME, true),
    cy('Duschstange', 0.025, 1.25, [0, 0.85, -d / 2 + 0.05], CHROME, true),
    bx('Brausearm', [0.02, 0.02, 0.34], [0, 2.07, -d / 2 + 0.21], CHROME, true),
    cy('Kopfbrause', 0.24, 0.02, [0, 2.045, -d / 2 + 0.36], CHROME, true),
    bx('Mischbatterie', [0.26, 0.04, 0.05], [0, 1.08, -d / 2 + 0.04], CHROME, true),
    bx('Duschablage', [0.22, 0.02, 0.09], [-s * (w / 2 - 0.16), 1.15, -d / 2 + 0.05], p.stone, true),
  ], [{ x: -s * w * 0.12, z: d / 2 + 0.3, w: 0.6, d: 0.6 }]);
}
export function tub(w = 1.7, d = 0.75): Piece {
  return piece('Badewanne', w, 0.86, d, [
    ex('Wanne', roundRect(w, d, 0.12), 0.56, [0, 0, 0], CERAMIC, 0.02, [roundRect(w - 0.14, d - 0.14, 0.16)]),
    ex('Wannenboden', roundRect(w - 0.13, d - 0.13, 0.15), 0.12, [0, 0.01, 0], CERAMIC),
    { ...ex('Wasser', roundRect(w - 0.135, d - 0.135, 0.15), 0.01, [0, 0.4, 0], { color: '#a9d6dc', alpha: 0.55, roughness: 0.05 }), soft: true },
    cy('Armatur', 0.035, 0.28, [w / 2 - 0.035, 0.56, 0], CHROME, true),
    bx('Auslauf', [0.18, 0.03, 0.035], [w / 2 - 0.11, 0.81, 0], CHROME, true),
  ], [{ x: 0, z: d / 2 + 0.3, w: 1.0, d: 0.6 }]);
}
export function towelRail(p: Palette): Piece {
  return { name: 'Handtuchheizkörper', w: 0.5, d: 0.11, y0: 0.6, y1: 1.6, parts: [cy('Rohr', 0.03, 1.0, [-0.22, 0.6, 0], CHROME, true), cy('Rohr', 0.03, 1.0, [0.22, 0.6, 0], CHROME, true), ...[0.66, 0.84, 1.02, 1.2, 1.38, 1.54].map((y) => bx('Sprosse', [0.46, 0.02, 0.02], [0, y, 0], CHROME, true)), rb('Handtuch', [0.36, 0.42, 0.045], [0, 0.98, 0.03], 0.018, p.accent, true)] };
}

// ---------------------------------------------------------------- Küche und Gastronomie

/** Küchenzeile aus 0,6-m-Modulen: Kühlschrank, Spüle, Kochfeld mit Backofen; Arbeitsplatte 0,9 m, Oberschränke ab 1,45 m. `low`: Kühlschrank unter der Platte, passt unter Fenster. */
export function kitchenRun(p: Palette, modules: number, uppers: boolean, flip: boolean, low = false): Piece {
  const M = 0.6;
  const w = modules * M;
  const s = flip ? -1 : 1;
  const mx = (i: number) => s * (-w / 2 + M * (i + 0.5));
  const run = low ? w : w - M; // ohne hohen Kühlschrank
  const rx = low ? 0 : s * (M / 2);
  const parts: Part[] = [
    ...(low
      ? [bx('Kühlschrank', [0.588, 0.7, 0.02], [mx(0), 0.12, 0.27], p.metal, true), bx('Kühlschrankgriff', [0.46, 0.02, 0.03], [mx(0), 0.76, 0.29], p.dark, true)]
      : [
          rb('Kühlschrank', [M - 0.01, 1.95, 0.62], [mx(0), 0.02, 0], 0.02, p.metal),
          bx('Kühlschrankfuge', [M - 0.03, 0.012, 0.006], [mx(0), 0.72, 0.309], p.dark, true),
          bx('Kühlschrankgriff', [0.02, 0.5, 0.03], [mx(0) + s * 0.24, 0.85, 0.32], p.dark, true),
        ]),
    bx('Sockel', [run, 0.1, 0.52], [rx, 0, -0.04], p.dark, true),
    bx('Unterschränke', [run, 0.76, 0.58], [rx, 0.1, -0.03], p.wood),
    bx('Arbeitsplatte', [run, 0.04, 0.63], [rx, 0.86, -0.01], p.stone),
    { ...bx('Rückwand', [run, 0.55, 0.015], [rx, 0.9, -0.31], p.stone, true), notAtWindow: true },
  ];
  const sink = modules >= 5 ? 2 : 1;
  const stove = modules - (modules >= 5 ? 2 : 1);
  for (let i = 1; i < modules; i++) {
    const x = mx(i);
    if (i === stove) parts.push(bx('Backofen', [0.58, 0.58, 0.02], [x, 0.26, 0.27], SCREEN, true), bx('Ofengriff', [0.46, 0.02, 0.03], [x, 0.76, 0.29], CHROME, true), bx('Kochfeld', [0.56, 0.01, 0.5], [x, 0.9, -0.02], SCREEN, true));
    else parts.push(bx('Front', [0.588, 0.7, 0.02], [x, 0.12, 0.27], p.front, true));
    if (i === sink) parts.push(ex('Spülbecken', roundRect(0.48, 0.4, 0.04), 0.012, [x, 0.9, 0], CHROME, 0, [roundRect(0.44, 0.36, 0.03)]), bx('Beckenboden', [0.44, 0.004, 0.36], [x, 0.9, 0], p.metal, true), cy('Hahn', 0.028, 0.32, [x, 0.9, -0.24], CHROME, true), bx('Auslauf', [0.025, 0.025, 0.2], [x, 1.2, -0.15], CHROME, true));
    if (uppers) {
      if (i === stove) parts.push(bx('Dunstabzug', [0.58, 0.16, 0.42], [x, 1.55, -0.1], CHROME), bx('Abzugskamin', [0.26, 0.44, 0.24], [x, 1.71, -0.19], CHROME, true));
      else parts.push(rb('Oberschrank', [0.59, 0.7, 0.33], [x, 1.45, -0.145], 0.008, p.front));
    }
  }
  return piece('Küchenzeile', w, low ? 0.98 : uppers ? 2.15 : 1.97, 0.65, parts, [frontClear(w, 0.65, 0.9)]);
}
export function island(p: Palette, w: number): Piece {
  const d = 0.9;
  const n = Math.round(w / 0.6);
  return piece('Kücheninsel', w, 0.92, d, [
    bx('Sockel', [w - 0.1, 0.1, 0.55], [0, 0, -0.1], p.dark, true),
    bx('Korpus', [w - 0.04, 0.76, 0.6], [0, 0.1, -0.1], p.wood),
    ex('Platte', roundRect(w, d, 0.02), 0.04, [0, 0.86, 0], p.stone, 0.006),
    ...Array.from({ length: n }, (_, i) => bx('Front', [(w - 0.04) / n - 0.012, 0.7, 0.018], [(i - (n - 1) / 2) * ((w - 0.04) / n), 0.12, -0.409], p.front, true)),
  ], [{ x: 0, z: -d / 2 - 0.36, w, d: 0.7 }]);
}
/** Theke mit Rückregal; der Wirt steht dazwischen. */
export function bar(p: Palette, w: number): Piece[] {
  const back = piece('Rückregal', w, 1.9, 0.4, [
    rb('Unterschrank', [w, 0.9, 0.4], [0, 0, 0], 0.012, p.wood),
    bx('Rückwand', [w, 1.0, 0.03], [0, 0.9, -0.18], p.dark, true),
    ...[1.2, 1.55].map((y) => bx('Bord', [w - 0.1, 0.03, 0.24], [0, y, -0.06], p.wood, true)),
    ...[1.23, 1.58].flatMap((y, r) => Array.from({ length: Math.floor(w / 0.42) }, (_, i) => cy('Flasche', 0.075, 0.22 + ((i + r) % 3) * 0.03, [-w / 2 + 0.25 + i * 0.42, y, -0.06], [p.accent, GLASS, LEAF, p.fabric][(i + r) % 4], true))),
  ]);
  const front = piece('Theke', w, 1.1, 0.6, [
    rb('Korpus', [w, 1.04, 0.5], [0, 0.02, 0], 0.03, p.accent),
    ex('Thekenplatte', roundRect(w, 0.6, 0.05), 0.045, [0, 1.055, 0], p.stone, 0.012),
    bx('Lichtleiste', [w - 0.1, 0.02, 0.012], [0, 0.98, 0.252], GLOW, true),
    ...Array.from({ length: Math.floor(w / 0.3) }, (_, i) => bx('Lamelle', [0.04, 0.88, 0.02], [-w / 2 + 0.15 + i * 0.3, 0.06, 0.258], p.wood, true)),
  ], [{ x: 0, z: -0.3 - 0.45, w: w - 0.1, d: 0.88 }]);
  return [back, front];
}
