/** Rechenteil des Grundriss-Overlays: Auswahl, Farben, Striche und Beschriftungsplätze (ohne Babylon). */
import { buildPolyline } from '../../../shared/freeform/path';
import { triangulateRings } from '../../../shared/freeform/extrude';
import type { Vec2 } from '../../../shared/freeform/types';
import { pointInPolygon, polygonArea, polygonBounds, type SiteLevel, type SiteOpening, type SiteSpec, type SiteZone } from '../../../shared/site';
import { ALL_LEVELS } from './state';

export type Rgb = [number, number, number];
/** Abstand der Anzeige über dem fertigen Fußboden. */
export const OVERLAY_LIFT = 0.02;
const BORDER = 0.06;
const LINE_WIDTH = 0.07;
const DASH = 0.3;
const FILL_ALPHA = 0.32;
const LINE_COLOR: Rgb = [1, 0.75, 0.15];
const OPENING_COLOR: Rgb = [1, 0.3, 0.25];
const DOOR_COLOR: Rgb = [1, 1, 1];
const WINDOW_COLOR: Rgb = [0.3, 0.85, 1];
/** Seitenverhältnis (Breite : Höhe) der Beschriftungen. */
export const LABEL_ASPECT = 3;

const PALETTE: Rgb[] = [
  [0.25, 0.6, 1],
  [0.3, 0.8, 0.4],
  [0.95, 0.55, 0.2],
  [0.75, 0.45, 0.95],
  [0.15, 0.8, 0.8],
  [0.95, 0.4, 0.6],
  [0.85, 0.8, 0.25],
  [0.6, 0.65, 0.75],
];

/** Gewählte Geschosse; eine unbekannte id zählt als „alle“. */
export function shownLevels(site: SiteSpec, choice: string): SiteLevel[] {
  const one = choice === ALL_LEVELS ? undefined : site.levels.find((l) => l.id === choice);
  return one ? [one] : site.levels;
}

/** Farbe je Zone: gleiche Nutzung = gleiche Farbe, ohne Nutzung jede Zone für sich. */
export function zoneColors(site: SiteSpec): Map<string, Rgb> {
  const index = new Map<string, number>();
  const colors = new Map<string, Rgb>();
  for (const z of site.zones) {
    const key = z.use ? `use:${z.use.toLowerCase()}` : `id:${z.id}`;
    if (!index.has(key)) index.set(key, index.size);
    colors.set(z.id, PALETTE[(index.get(key) as number) % PALETTE.length]);
  }
  return colors;
}

export const cssColor = (c: Rgb): string => `rgb(${c.map((v) => Math.round(v * 255)).join(', ')})`;
export const formatArea = (zone: Pick<SiteZone, 'polygon'>): string => `${Math.abs(polygonArea(zone.polygon)).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} m²`;

export type Segment = [Vec2, Vec2];
const lerp = (a: Vec2, b: Vec2, t: number): Vec2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
const dist = (a: Vec2, b: Vec2) => Math.hypot(b[0] - a[0], b[1] - a[1]);

/** Nächster Punkt auf der Strecke a–b als Anteil 0…1. */
function nearestT(p: Vec2, a: Vec2, b: Vec2): number {
  const len2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2;
  return len2 > 0 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / len2)) : 0;
}
const edgeDistance = (p: Vec2, a: Vec2, b: Vec2) => dist(p, lerp(a, b, nearestT(p, a, b)));

/** Rand einer Zone mit Lücken an den Türen; `doors` sind die Lücken selbst (auf der nächstgelegenen Kante). */
export function zoneOutline(zone: Pick<SiteZone, 'polygon' | 'doors'>): { border: Segment[]; doors: Segment[] } {
  const edges = zone.polygon.map((a, i): Segment => [a, zone.polygon[(i + 1) % zone.polygon.length]]);
  const gaps = edges.map((): [number, number][] => []);
  for (const door of zone.doors ?? []) {
    let best = 0;
    edges.forEach((e, i) => {
      if (edgeDistance(door.at, ...e) < edgeDistance(door.at, ...edges[best])) best = i;
    });
    const [a, b] = edges[best];
    const len = dist(a, b);
    if (len === 0) continue;
    const t = nearestT(door.at, a, b);
    const half = door.width / 2 / len;
    gaps[best].push([Math.max(0, t - half), Math.min(1, t + half)]);
  }
  const border: Segment[] = [];
  const doors: Segment[] = [];
  edges.forEach(([a, b], i) => {
    let from = 0;
    for (const [t0, t1] of gaps[i].sort((p, q) => p[0] - q[0])) {
      doors.push([lerp(a, b, t0), lerp(a, b, t1)]);
      if (t0 > from) border.push([lerp(a, b, from), lerp(a, b, t0)]);
      from = Math.max(from, t1);
    }
    if (from < 1) border.push([lerp(a, b, from), b]);
  });
  return { border, doors };
}

/** Teilt einen Linienzug in Striche (Strich und Lücke gleich lang, über Ecken hinweg). */
export function dashes(pts: Vec2[], closed: boolean, length = DASH): Segment[] {
  const out: Segment[] = [];
  let run = 0;
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const len = dist(a, b);
    let at = 0;
    while (len - at > 1e-6) {
      const phase = run % (2 * length);
      const step = Math.min(len - at, phase < length ? length - phase : 2 * length - phase);
      if (step < 1e-6) {
        run += 1e-6; // Rundungsrest an der Strichgrenze überspringen
        continue;
      }
      if (phase < length) out.push([lerp(a, b, at / len), lerp(a, b, (at + step) / len)]);
      at += step;
      run += step;
    }
  }
  return out;
}

export function openingOutline(o: Pick<SiteOpening, 'center' | 'size' | 'shape'>): Vec2[] {
  const [cx, cz] = o.center;
  const [hx, hz] = [o.size[0] / 2, o.size[1] / 2];
  if (o.shape === 'rect') return [[cx - hx, cz - hz], [cx + hx, cz - hz], [cx + hx, cz + hz], [cx - hx, cz + hz]];
  return Array.from({ length: 40 }, (_, i): Vec2 => [cx + hx * Math.cos((i * Math.PI) / 20), cz + hz * Math.sin((i * Math.PI) / 20)]);
}

/** Freier Weg vom Punkt bis zum Rand in Richtung d (Länge 1). */
function reach(poly: readonly Vec2[], p: Vec2, d: Vec2): number {
  let best = Infinity;
  poly.forEach((a, i) => {
    const b = poly[(i + 1) % poly.length];
    const e: Vec2 = [b[0] - a[0], b[1] - a[1]];
    const det = e[0] * d[1] - e[1] * d[0];
    if (Math.abs(det) < 1e-9) return;
    const w: Vec2 = [a[0] - p[0], a[1] - p[1]];
    const t = (e[0] * w[1] - e[1] * w[0]) / det;
    const u = (d[0] * w[1] - d[1] * w[0]) / det;
    if (t >= 0 && u >= 0 && u <= 1) best = Math.min(best, t);
  });
  return Number.isFinite(best) ? best : 0;
}

/** Platz für die Beschriftung: Punkt im Inneren mit viel Abstand zum Rand (auch bei L-Räumen), dazu die freie halbe Breite in x und z. */
export function labelSpot(poly: readonly Vec2[]): { at: Vec2; half: Vec2 } {
  const { min, max } = polygonBounds(poly);
  const mid: Vec2 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2];
  const score = (p: Vec2) => Math.min(...poly.map((a, i) => edgeDistance(p, a, poly[(i + 1) % poly.length]))) - 0.05 * dist(p, mid);
  let at: Vec2 = mid;
  let best = pointInPolygon(mid, poly) ? score(mid) : -Infinity;
  const N = 16;
  for (let i = 1; i < N; i++)
    for (let j = 1; j < N; j++) {
      const p: Vec2 = [min[0] + ((max[0] - min[0]) * i) / N, min[1] + ((max[1] - min[1]) * j) / N];
      if (!pointInPolygon(p, poly)) continue;
      const s = score(p);
      if (s > best + 1e-9) [at, best] = [p, s];
    }
  const half = (d: Vec2) => Math.min(reach(poly, at, d), reach(poly, at, [-d[0], -d[1]]));
  return { at, half: [half([1, 0]), half([0, 1])] };
}

export interface OverlayLabel {
  title: string;
  sub?: string;
  at: [number, number, number];
  /** Halber freier Platz in x und z; begrenzt die Größe. */
  half: Vec2;
}
export interface OverlayGeometry {
  positions: number[];
  /** RGBA je Punkt. */
  colors: number[];
  indices: number[];
  labels: OverlayLabel[];
}

/** Flächen und Striche in Zeichenreihenfolge (untere Geschosse zuerst, Flächen vor Strichen) als ein Netz. */
export function buildOverlay(site: SiteSpec, choice: string): OverlayGeometry {
  const g: OverlayGeometry = { positions: [], colors: [], indices: [], labels: [] };
  const push = (pts: Vec2[], tris: number[], y: number, c: Rgb, alpha: number) => {
    const base = g.positions.length / 3;
    for (const p of pts) {
      g.positions.push(p[0], y, p[1]);
      g.colors.push(...c, alpha);
    }
    for (const t of tris) g.indices.push(base + t);
  };
  const strokes = (segments: Segment[], width: number, y: number, c: Rgb) => {
    for (const [a, b] of segments) {
      const len = dist(a, b);
      if (len < 1e-6) continue;
      // Enden um die halbe Breite verlängern, damit Ecken geschlossen sind.
      const d: Vec2 = [((b[0] - a[0]) / len) * (width / 2), ((b[1] - a[1]) / len) * (width / 2)];
      const n: Vec2 = [-d[1], d[0]];
      push([[a[0] - d[0] + n[0], a[1] - d[1] + n[1]], [a[0] - d[0] - n[0], a[1] - d[1] - n[1]], [b[0] + d[0] - n[0], b[1] + d[1] - n[1]], [b[0] + d[0] + n[0], b[1] + d[1] + n[1]]], [0, 1, 2, 0, 2, 3], y, c, 0.95);
    }
  };
  const drawLine = (line: SiteSpec['lines'][number], y: number) => {
    const { pts } = buildPolyline(line.path, { closed: line.closed, segments: 16 });
    if (pts.length < 2) return;
    strokes((line.closed ? pts : pts.slice(0, -1)).map((a, i): Segment => [a, pts[(i + 1) % pts.length]]), LINE_WIDTH, y, LINE_COLOR);
    const m = Math.floor((pts.length - 1) / 2);
    g.labels.push({ title: line.name, at: [(pts[m][0] + pts[m + 1][0]) / 2, y, (pts[m][1] + pts[m + 1][1]) / 2], half: [0.9, 0.9] });
  };

  const colors = zoneColors(site);
  const levels = shownLevels(site, choice);
  // Linien ohne Geschoss gelten überall: einmal auf dem untersten gezeigten Boden.
  const freeY = (levels[0]?.floorY ?? 0) + OVERLAY_LIFT;
  for (const line of site.lines) if (!line.level) drawLine(line, freeY);
  for (const level of levels) {
    const y = level.floorY + OVERLAY_LIFT;
    const zones = site.zones.filter((z) => z.level === level.id);
    for (const z of zones) {
      const ring = polygonArea(z.polygon) > 0 ? z.polygon : [...z.polygon].reverse();
      push(ring, triangulateRings(ring, [ring.map((_, i) => i)]), y, colors.get(z.id) as Rgb, FILL_ALPHA);
      g.labels.push({ title: z.name, sub: formatArea(z), ...place(labelSpot(z.polygon), y) });
    }
    for (const z of zones) {
      const { border, doors } = zoneOutline(z);
      strokes(border, BORDER, y, colors.get(z.id) as Rgb);
      for (const [a, b] of doors) {
        const len = dist(a, b);
        if (len < 1e-6) continue;
        // Tür: dünne weiße Schwelle mit Querstrichen an beiden Laibungen.
        const q: Vec2 = [(-(b[1] - a[1]) / len) * 0.14, ((b[0] - a[0]) / len) * 0.14];
        const jamb = (p: Vec2): Segment => [[p[0] - q[0], p[1] - q[1]], [p[0] + q[0], p[1] + q[1]]];
        strokes([[a, b]], BORDER / 3, y, DOOR_COLOR);
        strokes([jamb(a), jamb(b)], BORDER, y, DOOR_COLOR);
      }
    }
    // Fenster: hellblaue Doppellinie quer über den Rand.
    for (const z of zones) for (const [a, b] of zoneOutline({ polygon: z.polygon, doors: z.windows }).doors) {
      const len = dist(a, b);
      if (len < 1e-6) continue;
      const q: Vec2 = [(-(b[1] - a[1]) / len) * 0.07, ((b[0] - a[0]) / len) * 0.07];
      strokes([[[a[0] + q[0], a[1] + q[1]], [b[0] + q[0], b[1] + q[1]]], [[a[0] - q[0], a[1] - q[1]], [b[0] - q[0], b[1] - q[1]]]], BORDER * 0.7, y, WINDOW_COLOR);
    }
    for (const line of site.lines) if (line.level === level.id) drawLine(line, y);
    for (const o of site.openings) {
      if (!o.levels.includes(level.id)) continue;
      strokes(dashes(openingOutline(o), true, Math.min(DASH, Math.max(0.05, (o.size[0] + o.size[1]) / 12))), BORDER, y, OPENING_COLOR);
      g.labels.push({ title: o.name ?? 'Öffnung', at: [o.center[0], y, o.center[1]], half: [o.size[0] / 2, o.size[1] / 2] });
    }
  }
  return g;
}

const place = (spot: { at: Vec2; half: Vec2 }, y: number) => ({ at: [spot.at[0], y, spot.at[1]] as [number, number, number], half: spot.half });

/** Himmelsrichtungen, in die Beschriftungen „oben“ zeigen können (x, z). */
export const LABEL_UPS: readonly Vec2[] = [[0, 1], [1, 0], [0, -1], [-1, 0]];

/** Richtung, in der die Schrift vom Betrachter aus aufrecht steht; bleibt nahe der Diagonale beim alten Wert (kein Flackern). */
export function labelQuadrant(forward: Vec2, current: number): number {
  const len = Math.hypot(forward[0], forward[1]);
  if (len < 1e-4) return current;
  const dot = (i: number) => (LABEL_UPS[i][0] * forward[0] + LABEL_UPS[i][1] * forward[1]) / len;
  let best = current;
  for (let i = 0; i < 4; i++) if (dot(i) > dot(best)) best = i;
  return dot(best) > dot(current) + 0.15 ? best : current;
}

/** Halbe Höhe, mit der die Beschriftung in der Ausrichtung `up` in den freien Platz passt. */
function labelHeight(label: OverlayLabel, up: Vec2): number {
  const [along, across] = up[0] === 0 ? label.half : [label.half[1], label.half[0]];
  return Math.max(0.08, Math.min(0.6, (along * 0.92) / LABEL_ASPECT, across * 0.8));
}

/**
 * Vier Ecken einer Beschriftung (links unten, rechts unten, rechts oben, links oben) flach über dem Boden.
 * In schmalen Räumen (Flur) liegt sie längs, wenn sie dadurch deutlich größer wird.
 */
export function labelCorners(label: OverlayLabel, quadrant: number): number[] {
  const turned = LABEL_UPS[(quadrant + 3) % 4];
  const up = labelHeight(label, turned) > 1.5 * labelHeight(label, LABEL_UPS[quadrant]) ? turned : LABEL_UPS[quadrant];
  const right: Vec2 = [up[1], -up[0]];
  const h = labelHeight(label, up);
  const w = h * LABEL_ASPECT;
  const corner = (sx: number, sy: number) => [label.at[0] + right[0] * w * sx + up[0] * h * sy, label.at[1], label.at[2] + right[1] * w * sx + up[1] * h * sy];
  return [...corner(-1, -1), ...corner(1, -1), ...corner(1, 1), ...corner(-1, 1)];
}
