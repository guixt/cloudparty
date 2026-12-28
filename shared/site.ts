/**
 * Bauplan (Site Model): Geschosse, Räume/Zonen, Linien und Deckenöffnungen als Daten in der Welt
 * (`world.extensions['cloudparty.site']`). Bezugssystem für KI-Werkzeuge und das Grundriss-Overlay im Baumodus.
 * VERTRAG: nur der Koordinator ändert diese Datei. Meter, Weltkoordinaten; Grundriss = [x, z].
 */
import type { PathPoint, Vec2 } from './freeform/types';

/** Punkt im Grundriss [x, z]. */
export type Vec2Like = Vec2;
export const SITE_EXTENSION_KEY = 'cloudparty.site';
export const SITE_LIMITS = { levels: 20, zones: 200, lines: 60, openings: 60, polygon: 60, doors: 8, windows: 16, name: 60, use: 40, convention: 200, conventions: 20, maxCoordinate: 200 } as const;

export interface SiteLevel {
  id: string;
  name: string;
  /** Oberkante des fertigen Fußbodens (Welt-y). */
  floorY: number;
  /** Lichte Höhe bis zur Decke darüber. */
  height: number;
}
export interface SiteDoor {
  /** Mitte der Tür im Grundriss (Welt). */
  at: Vec2;
  width: number;
}
export interface SiteWindow {
  /** Mitte des Fensters im Grundriss (Welt). */
  at: Vec2;
  width: number;
  /** Höhe der Unterkante über dem Fußboden. */
  sill: number;
  height: number;
}
export interface SiteZone {
  id: string;
  name: string;
  level: string;
  /** Umriss innen (ohne Wände), mindestens 3 Punkte, ohne Wiederholung des ersten. */
  polygon: Vec2[];
  /** Nutzung, frei wählbar (z. B. hotelzimmer, bad, flur). */
  use?: string;
  /** Türen, die frei bleiben müssen. */
  doors?: SiteDoor[];
  /** Fenster, vor denen nichts Hohes stehen soll. Mit den Wandwerkzeugen gebaute kommen von selbst dazu (src/site/core/windows.ts). */
  windows?: SiteWindow[];
}
export interface SiteLine {
  id: string;
  name: string;
  level?: string;
  path: PathPoint[];
  closed?: boolean;
}
export interface SiteOpening {
  id: string;
  name?: string;
  /** Geschosse, deren BODEN hier offen ist. */
  levels: string[];
  center: Vec2;
  size: Vec2;
  shape: 'rect' | 'round';
}
export interface SiteSpec {
  version: 1;
  levels: SiteLevel[];
  zones: SiteZone[];
  lines: SiteLine[];
  openings: SiteOpening[];
  /** Freie Vereinbarungen, z. B. { "praefix": "HL_" }. */
  conventions?: Record<string, string>;
}

export const emptySite = (): SiteSpec => ({ version: 1, levels: [], zones: [], lines: [], openings: [] });

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const L = SITE_LIMITS;
const text = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max) : '');
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const coord = (n: number) => Math.round(Math.max(-L.maxCoordinate, Math.min(L.maxCoordinate, n)) * 1000) / 1000;
const vec2 = (v: unknown): Vec2 | null => (Array.isArray(v) && fin(v[0]) && fin(v[1]) ? [coord(v[0]), coord(v[1])] : null);
const idOk = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(v);
const list = (v: unknown, max: number): Record<string, unknown>[] => (Array.isArray(v) ? v.filter(isObj).slice(0, max) : []);
function unique<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((i) => !seen.has(i.id) && !!seen.add(i.id));
}

/** Liest beliebige Daten (Weltdatei, Extension) als gültigen Bauplan; Unbrauchbares fällt still weg. */
export function normalizeSite(raw: unknown): SiteSpec {
  if (!isObj(raw)) return emptySite();
  const levels = unique(list(raw.levels, L.levels).flatMap((l): SiteLevel[] => (idOk(l.id) && fin(l.floorY) ? [{ id: l.id, name: text(l.name, L.name) || l.id, floorY: coord(l.floorY), height: fin(l.height) && l.height > 0 ? Math.min(60, l.height) : 3 }] : []))).sort((a, b) => a.floorY - b.floorY);
  const has = new Set(levels.map((l) => l.id));
  const zones = unique(list(raw.zones, L.zones).flatMap((z): SiteZone[] => {
    const polygon = (Array.isArray(z.polygon) ? z.polygon : []).map(vec2).filter((p): p is Vec2 => !!p).slice(0, L.polygon);
    if (!idOk(z.id) || typeof z.level !== 'string' || !has.has(z.level) || polygon.length < 3 || Math.abs(polygonArea(polygon)) < 1e-3) return [];
    const doors = list(z.doors, L.doors).flatMap((d): SiteDoor[] => {
      const at = vec2(d.at);
      return at ? [{ at, width: fin(d.width) && d.width > 0 ? Math.min(20, d.width) : 1 }] : [];
    });
    const windows = list(z.windows, L.windows).flatMap((w): SiteWindow[] => {
      const at = vec2(w.at);
      const size = (v: unknown, std: number) => (fin(v) && v > 0 ? Math.min(20, v) : std);
      return at ? [{ at, width: size(w.width, 1.2), sill: fin(w.sill) ? Math.max(0, Math.min(20, w.sill)) : 0.9, height: size(w.height, 1.3) }] : [];
    });
    const use = text(z.use, L.use);
    return [{ id: z.id, name: text(z.name, L.name) || z.id, level: z.level, polygon, ...(use ? { use } : {}), ...(doors.length > 0 ? { doors } : {}), ...(windows.length > 0 ? { windows } : {}) }];
  }));
  const lines = unique(list(raw.lines, L.lines).flatMap((l): SiteLine[] => {
    const path = list(l.path, L.polygon).flatMap((q): PathPoint[] => {
      const p = vec2(q.p);
      return p ? [{ p, ...(fin(q.bulge) && q.bulge !== 0 ? { bulge: coord(q.bulge) } : {}) }] : [];
    });
    if (!idOk(l.id) || path.length < 2) return [];
    return [{ id: l.id, name: text(l.name, L.name) || l.id, ...(typeof l.level === 'string' && has.has(l.level) ? { level: l.level } : {}), path, ...(l.closed === true && path.length > 2 ? { closed: true } : {}) }];
  }));
  const openings = unique(list(raw.openings, L.openings).flatMap((o): SiteOpening[] => {
    const center = vec2(o.center);
    const size = vec2(o.size);
    const lv = (Array.isArray(o.levels) ? o.levels : []).filter((x): x is string => typeof x === 'string' && has.has(x));
    if (!idOk(o.id) || !center || !size || size[0] <= 0 || size[1] <= 0 || lv.length === 0) return [];
    const name = text(o.name, L.name);
    return [{ id: o.id, ...(name ? { name } : {}), levels: [...new Set(lv)], center, size, shape: o.shape === 'round' ? 'round' : 'rect' }];
  }));
  const conv = isObj(raw.conventions) ? Object.entries(raw.conventions).flatMap(([k, v]) => (text(k, L.name) && text(v, L.convention) ? [[text(k, L.name), text(v, L.convention)] as const] : [])).slice(0, L.conventions) : [];
  return { version: 1, levels, zones, lines, openings, ...(conv.length > 0 ? { conventions: Object.fromEntries(conv) } : {}) };
}

export const isEmptySite = (s: SiteSpec): boolean => s.levels.length + s.zones.length + s.lines.length + s.openings.length === 0 && !s.conventions;

/** Vorzeichenbehaftete Fläche (m²). */
export function polygonArea(poly: readonly Vec2[]): number {
  let a = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, z1] = poly[i];
    const [x2, z2] = poly[(i + 1) % poly.length];
    a += x1 * z2 - x2 * z1;
  }
  return a / 2;
}
export function polygonBounds(poly: readonly Vec2[]): { min: Vec2; max: Vec2 } {
  const xs = poly.map((p) => p[0]);
  const zs = poly.map((p) => p[1]);
  return { min: [Math.min(...xs), Math.min(...zs)], max: [Math.max(...xs), Math.max(...zs)] };
}
/** Punkt im Polygon (Rand zählt mit, Toleranz 1 mm). */
export function pointInPolygon(p: Vec2, poly: readonly Vec2[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    const len2 = (xj - xi) ** 2 + (zj - zi) ** 2;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((p[0] - xi) * (xj - xi) + (p[1] - zi) * (zj - zi)) / len2)) : 0;
    if (Math.hypot(p[0] - (xi + t * (xj - xi)), p[1] - (zi + t * (zj - zi))) < 1e-3) return true;
    if (zi > p[1] !== zj > p[1] && p[0] < ((xj - xi) * (p[1] - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}
/** Punkt [u, v] in Metern ab der Ecke mit kleinstem x und z der Zone → Welt [x, z]. */
export function zoneToWorld(zone: Pick<SiteZone, 'polygon'>, at: Vec2): Vec2 {
  const { min } = polygonBounds(zone.polygon);
  return [min[0] + at[0], min[1] + at[1]];
}
/**
 * Zone, in der ein Weltpunkt liegt, sonst undefined. Bis 0,3 m unter dem Fußboden zählt noch dazu (Bodenplatten),
 * aber nur, wenn der Punkt nicht im Luftraum einer Zone des Geschosses darunter liegt (dünne Decken).
 */
export function zoneAt(site: SiteSpec, pos: readonly [number, number, number]): SiteZone | undefined {
  const find = (below: number) =>
    site.zones.find((z) => {
      const l = site.levels.find((q) => q.id === z.level);
      return !!l && pos[1] >= l.floorY - below && pos[1] < l.floorY + l.height && pointInPolygon([pos[0], pos[2]], z.polygon);
    });
  return find(0) ?? find(0.3);
}
