/**
 * Fenster der Räume: eingetragene (`SiteZone.windows`) und solche, die mit add_wall, add_curved_wall oder fill_bricks gebaut wurden.
 * Gebaute werden bei jedem Lesen erkannt und nie gespeichert, damit sie nicht veralten.
 */
import { SITE_LIMITS, type SiteSpec, type SiteWindow, type SiteZone } from '../../../shared/site';
import type { WorldStore } from '../../core/store';
import { WINDOW_DEPTH, wallsOf, windowArea } from '../templates/geometry';
import { getSite } from './api';

/** Ablage der gebauten Öffnungen (geschrieben von src/ai/core/anchors.ts). */
export const OPENINGS_KEY = 'cloudparty.ai.openings';
interface Built {
  center: [number, number, number];
  width: number;
  height: number;
  thickness: number;
  u: [number, number];
}
const nums = (v: unknown, n: number): boolean => Array.isArray(v) && v.length === n && v.every((x) => typeof x === 'number' && Number.isFinite(x));
const isWindow = (v: unknown): v is Built => {
  const o = v as (Built & { kind?: string }) | null;
  return !!o && typeof o === 'object' && o.kind === 'Fenster' && nums(o.center, 3) && nums(o.u, 2) && nums([o.width, o.height, o.thickness], 3);
};
const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** Teile gebauter Fenster, die auf den Rand dieser Zone fallen. */
function builtWindows(zone: SiteZone, floorY: number, height: number, built: readonly Built[]): SiteWindow[] {
  const out: SiteWindow[] = [];
  for (const o of built) {
    const sill = Math.max(0, o.center[1] - o.height / 2 - floorY);
    const top = Math.min(height, o.center[1] + o.height / 2 - floorY);
    if (top - sill < 0.2) continue;
    for (const w of wallsOf(zone.polygon)) {
      if (Math.abs(o.u[0] * w.u[0] + o.u[1] * w.u[1]) < 0.94) continue;
      const d: [number, number] = [o.center[0] - w.a[0], o.center[2] - w.a[1]];
      if (Math.abs(d[0] * w.n[0] + d[1] * w.n[1]) > o.thickness / 2 + 0.25) continue;
      const t = d[0] * w.u[0] + d[1] * w.u[1];
      const lo = Math.max(0, t - o.width / 2);
      const hi = Math.min(w.len, t + o.width / 2);
      if (hi - lo < 0.2) continue;
      const m = (lo + hi) / 2;
      out.push({ at: [r3(w.a[0] + w.u[0] * m), r3(w.a[1] + w.u[1] * m)], width: r3(hi - lo), sill: r3(sill), height: r3(top - sill) });
    }
  }
  return out;
}

/** Bauplan mit den gebauten Fenstern; was die KI an derselben Stelle selbst eingetragen hat, gilt vor. */
export function withBuiltWindows(site: SiteSpec, openings: unknown, alive: (group: string) => boolean): SiteSpec {
  const built = openings && typeof openings === 'object' ? Object.entries(openings).flatMap(([group, list]) => (Array.isArray(list) && alive(group) ? list.filter(isWindow) : [])) : [];
  if (built.length === 0) return site;
  return {
    ...site,
    zones: site.zones.map((zone) => {
      const level = site.levels.find((l) => l.id === zone.level);
      if (!level) return zone;
      const own = zone.windows ?? [];
      const found = builtWindows(zone, level.floorY, level.height, built).filter((b) => !own.some((o) => Math.hypot(o.at[0] - b.at[0], o.at[1] - b.at[1]) < (o.width + b.width) / 2 && o.sill < b.sill + b.height && b.sill < o.sill + o.height));
      const windows = [...own, ...found].slice(0, SITE_LIMITS.windows);
      return windows.length > 0 ? { ...zone, windows } : zone;
    }),
  };
}

/** Der Bauplan, wie Werkzeuge und Anzeige ihn sehen. Zum Speichern immer `getSite` nehmen. */
export function siteWithWindows(ctx: { store: WorldStore }): SiteSpec {
  const { world, entities } = ctx.store.getState();
  const groups = new Set(Object.values(entities).map((e) => e.group));
  return withBuiltWindows(getSite(ctx), world.extensions?.[OPENINGS_KEY], (g) => groups.has(g));
}

/** Höhe über dem Fußboden, bis zu der Möbel vor einem Fenster üblich sind (Sofa, Bett, Schreibtisch). */
export const LOW_FURNITURE = 1.2;

/** Etwas im Raum: Eckpunkte des Grundrisses und Höhenbereich über dem Fußboden. */
export interface Standing {
  points: readonly (readonly [number, number])[];
  y0: number;
  y1: number;
}
/** Anteil des Fensters (0…1), den die Teile zusammen verdecken; Niedriges und bloß Kleines zählt nicht. */
export function coveredShare(zone: Pick<SiteZone, 'polygon'>, win: SiteWindow, parts: readonly Standing[]): number {
  const a = windowArea(win, wallsOf(zone.polygon));
  if (!a) return 0;
  let [t0, t1, y0, y1] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const p of parts) {
    const near = p.points.map((q) => (q[0] - a.at[0]) * a.n[0] + (q[1] - a.at[1]) * a.n[1]);
    if (Math.min(...near) > WINDOW_DEPTH || Math.max(...near) < 0.005) continue;
    const along = p.points.map((q) => (q[0] - a.at[0]) * a.u[0] + (q[1] - a.at[1]) * a.u[1]);
    const lo = Math.max(-win.width / 2, Math.min(...along));
    const hi = Math.min(win.width / 2, Math.max(...along));
    if (hi <= lo || p.y1 <= win.sill || p.y0 >= win.sill + win.height) continue;
    [t0, t1, y0, y1] = [Math.min(t0, lo), Math.max(t1, hi), Math.min(y0, p.y0), Math.max(y1, p.y1)];
  }
  if (t1 <= t0 || y1 <= LOW_FURNITURE) return 0;
  const area = (t1 - t0) * (Math.min(y1, win.sill + win.height) - Math.max(y0, win.sill));
  const share = area / (win.width * win.height);
  return share >= 0.1 || area >= 0.3 ? Math.min(1, share) : 0;
}
