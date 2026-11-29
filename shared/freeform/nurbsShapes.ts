/**
 * Exakte runde Grundformen als NURBS-Flächen (rationale B-Splines): Kugel, Kuppel, Zylinder, Kegel, Torus, Kapsel.
 * Kreise entstehen aus 9 Kontrollpunkten (Grad 2, Gewichte 1 und √2/2), sind also mathematisch exakt und lassen sich
 * mit denselben Daten in Blender oder anderen CAD-Programmen als NURBS nachbauen.
 * Ursprung: Mitte der Grundfläche (y = 0 ist die Unterkante). Spalten = u = Umfang, Zeilen = v = Höhe/Profil.
 */
import { buildPatch } from './patch';
import type { PatchParams, Vec2, Vec3 } from './types';

export const NURBS_SHAPES = ['kugel', 'kuppel', 'zylinder', 'kegel', 'torus', 'kapsel'] as const;
export type NurbsShape = (typeof NURBS_SHAPES)[number];

export interface NurbsShapeOptions {
  shape: NurbsShape;
  /** Radius (bei Torus: großer Radius bis zur Rohrmitte). */
  radius: number;
  /** Radius in z (oval), Standard = radius. */
  radiusZ?: number;
  /** Höhe (Zylinder, Kegel, Kapsel; Kugel/Kuppel: Höhe der Wölbung, Standard = radius bzw. 2 × radius). */
  height?: number;
  /** Rohrradius des Torus. */
  tube?: number;
  /** Oberer Radius des Kegels (0 = Spitze). */
  topRadius?: number;
  thickness?: number;
}

const S = Math.SQRT1_2;
/** Kreis aus 9 Punkten (Grad 2): Richtungen [cos, sin] je Kontrollpunkt (Ecken mit Länge √2) und Gewichte. */
const CIRCLE: Array<{ d: Vec2; w: number }> = [
  { d: [1, 0], w: 1 }, { d: [1, 1], w: S }, { d: [0, 1], w: 1 }, { d: [-1, 1], w: S },
  { d: [-1, 0], w: 1 }, { d: [-1, -1], w: S }, { d: [0, -1], w: 1 }, { d: [1, -1], w: S }, { d: [1, 0], w: 1 },
];
const CIRCLE_KNOTS = [0, 0, 0, 0.25, 0.25, 0.5, 0.5, 0.75, 0.75, 1, 1, 1];

/** Profil in der (r, y)-Ebene als rationale Kurve: Punkte [r, y], Gewichte, Grad, Knoten. */
interface Profile { pts: Vec2[]; w: number[]; degree: 1 | 2 | 3; knots: number[] }

/** Viertelbogen von (r0, y0) nach (r1, y1) mit Ecke (r1, y0) oder (r0, y1). */
function arcProfile(parts: Array<{ from: Vec2; corner: Vec2; to: Vec2 }>, extra: Vec2[] = []): Profile {
  // Aneinandergehängte Viertelbögen (Grad 2), dazwischen gerade Stücke als doppelte Knoten.
  const pts: Vec2[] = [];
  const w: number[] = [];
  parts.forEach((q, i) => {
    if (i === 0) { pts.push(q.from); w.push(1); }
    pts.push(q.corner, q.to);
    w.push(S, 1);
  });
  void extra;
  const segs = parts.length;
  const knots = [0, 0, 0];
  for (let k = 1; k < segs; k++) knots.push(k / segs, k / segs);
  knots.push(1, 1, 1);
  return { pts, w, degree: 2, knots };
}

function lineProfile(pts: Vec2[]): Profile {
  const n = pts.length;
  const knots: number[] = [0, 0];
  for (let i = 1; i < n - 1; i++) knots.push(i / (n - 1));
  knots.push(1, 1);
  return { pts, w: pts.map(() => 1), degree: 1, knots };
}

function profileFor(o: NurbsShapeOptions): Profile {
  const r = o.radius;
  switch (o.shape) {
    case 'kugel': {
      const h = (o.height ?? 2 * r) / 2;
      return arcProfile([
        { from: [0, 0], corner: [r, 0], to: [r, h] },
        { from: [r, h], corner: [r, 2 * h], to: [0, 2 * h] },
      ]);
    }
    case 'kuppel': {
      const h = o.height ?? r;
      return arcProfile([{ from: [r, 0], corner: [r, h], to: [0, h] }]);
    }
    case 'zylinder': {
      // Mit Boden und Deckel (geschlossener Körper); die Radien sind gerade Strecken und bleiben exakt.
      const h = o.height ?? 2 * r;
      return lineProfile([[0, 0], [r, 0], [r, h], [0, h]]);
    }
    case 'kegel': {
      const h = o.height ?? 2 * r;
      const top = Math.max(0, o.topRadius ?? 0);
      return lineProfile(top > 0 ? [[0, 0], [r, 0], [top, h], [0, h]] : [[0, 0], [r, 0], [0, h]]);
    }
    case 'kapsel': {
      const h = Math.max(2 * r, o.height ?? 4 * r);
      return arcProfile([
        { from: [0, 0], corner: [r, 0], to: [r, r] },
        { from: [r, r], corner: [r, (r + (h - r)) / 2], to: [r, h - r] },
        { from: [r, h - r], corner: [r, h], to: [0, h] },
      ]);
    }
    case 'torus': {
      const t = o.tube ?? r / 4;
      const c = r;
      // Rohrquerschnitt als Vollkreis in der (r, y)-Ebene um (c, t).
      const pts: Vec2[] = CIRCLE.map(({ d }) => [c + d[0] * t, t + d[1] * t]);
      return { pts, w: CIRCLE.map((q) => q.w), degree: 2, knots: CIRCLE_KNOTS };
    }
  }
}

/** Gerade Stücke im Kapsel-Profil: die Mittelstütze liegt auf der Linie, Gewicht 1 macht es zur Strecke. */
function fixStraight(p: Profile, shape: NurbsShape): Profile {
  if (shape !== 'kapsel') return p;
  const w = [...p.w];
  w[3] = 1;
  return { ...p, w };
}

/** Erzeugt die NURBS-Parameter einer runden Grundform (Vorderseite zeigt nach außen). */
export function nurbsShape(o: NurbsShapeOptions): PatchParams {
  const prof = fixStraight(profileFor(o), o.shape);
  const rz = (o.radiusZ ?? o.radius) / o.radius;
  // Zeilen = Profilpunkte (v), Spalten = Kreis (u). Punkt = (r·cos, y, r·sin·rz).
  const grid: Vec3[][] = prof.pts.map(([pr, py]) => CIRCLE.map(({ d }) => [pr * d[0], py, pr * d[1] * rz] as Vec3));
  const weights = prof.w.map((wv) => CIRCLE.map((q) => wv * q.w));
  let params: PatchParams = {
    kind: 'patch',
    grid,
    weights,
    degree: 2,
    degreeV: prof.degree,
    knotsU: [...CIRCLE_KNOTS],
    knotsV: prof.knots,
    thickness: o.thickness ?? (o.shape === 'kuppel' ? 0.03 : 0),
    subdivisions: [32, prof.degree === 1 ? (prof.pts.length - 1) * 2 : 24],
  };
  // Ausrichtung prüfen: Normalen sollen im Mittel von der Achse (beim Torus von der Rohrmitte) weg zeigen; sonst u umkehren.
  const mesh = buildPatch({ ...params, thickness: 0, subdivisions: [8, 8] });
  const tube = o.tube ?? o.radius / 4;
  let outward = 0;
  for (let k = 0; k < mesh.positions.length; k += 3) {
    const [px, py, pz] = [mesh.positions[k], mesh.positions[k + 1], mesh.positions[k + 2]];
    const [nx, ny, nz] = [mesh.normals[k], mesh.normals[k + 1], mesh.normals[k + 2]];
    if (o.shape === 'torus') {
      const rr = Math.hypot(px, pz) || 1;
      outward += (px - (px / rr) * o.radius) * nx + (py - tube) * ny + (pz - (pz / rr) * o.radius) * nz;
    } else {
      outward += px * nx + pz * nz;
    }
  }
  const torusOut = outward;
  if (torusOut < 0) {
    params = { ...params, grid: params.grid.map((row) => [...row].reverse()), weights: params.weights!.map((row) => [...row].reverse()) };
  }
  return params;
}
