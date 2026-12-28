/** Fertige Fahrten: Bogen um ein Motiv (shared/tour.ts) und Rundgang durch die Räume des Bauplans. */
import { normalizeStop, type TourStop } from '../../shared/tour';
import { pointInPolygon, polygonArea, type SiteSpec, type SiteZone } from '../../shared/site';
import type { Vec3 } from '../../shared/types';
import type { Probe } from './probe';

const EYE = 1.6;
const SECONDS = 5;

function centroid(zone: SiteZone): [number, number] {
  const n = zone.polygon.length;
  return [zone.polygon.reduce((a, p) => a + p[0], 0) / n, zone.polygon.reduce((a, p) => a + p[1], 0) / n];
}

/** Eine Einstellung je Raum: aus der besten freien Ecke, mit langsamer Seitwärtsfahrt. null = kein freier Standpunkt. */
export function roomShot(zone: SiteZone, floorY: number, height: number, probe: Probe): TourStop[] | null {
  const [cx, cz] = centroid(zone);
  const y = floorY + Math.min(EYE, height * 0.62);
  const n = zone.polygon.length;
  const spots: [number, number][] = [];
  zone.polygon.forEach(([x, z], i) => {
    const [bx, bz] = zone.polygon[(i + 1) % n];
    for (const [px, pz] of [[x, z], [(x + bx) / 2, (z + bz) / 2]]) {
      const d = Math.hypot(cx - px, cz - pz);
      for (const inset of [0.6, 1.1]) if (d > inset) spots.push([px + ((cx - px) * inset) / d, pz + ((cz - pz) * inset) / d]);
    }
  });
  const free = (x: number, z: number) => pointInPolygon([x, z], zone.polygon) && !probe.clearance([x, y, z], 0.3);
  let best: { x: number; z: number; score: number } | null = null;
  for (const [x, z] of spots) {
    if (!free(x, z)) continue;
    const yaw = Math.atan2(cx - x, cz - z);
    // Freie Sicht in einem Fächer leicht nach unten; kurze Strahlen (Schrank direkt davor) wiegen schwer.
    let score = 0;
    for (const a of [-0.6, -0.3, 0, 0.3, 0.6]) {
      const dir: Vec3 = [Math.sin(yaw + a) * 0.99, -0.12, Math.cos(yaw + a) * 0.99];
      score += Math.sqrt(probe.cast([x, y, z], dir, 10)?.distance ?? 10);
    }
    if (!best || score > best.score) best = { x, z, score };
  }
  if (!best) return null;
  const { x, z } = best;
  const d = Math.hypot(cx - x, cz - z) || 1;
  const side: [number, number] = [(cz - z) / d, -(cx - x) / d];
  let end: [number, number] = [x, z];
  for (const len of [1.4, 1, 0.6, 0.3]) {
    const options = [1, -1].map((s): [number, number] => [x + side[0] * len * s, z + side[1] * len * s]).filter((p) => free(...p) && free((p[0] + x) / 2, (p[1] + z) / 2));
    if (options.length > 0) {
      end = options[0];
      break;
    }
  }
  const target: Vec3 = [cx, floorY + Math.min(1, height * 0.4), cz];
  const fov = Math.abs(polygonArea(zone.polygon)) < 9 ? 85 : 72;
  const make = (p: [number, number], cut: boolean) => normalizeStop({ name: zone.name, pos: [p[0], y, p[1]], target, fov, seconds: SECONDS, hold: 0, cut });
  const stops = [make([x, z], true), make(end, false)];
  return stops[0] && stops[1] ? (stops as TourStop[]) : null;
}

/** Rundgang: je Zone eine Einstellung mit Schnitt dazwischen, geschossweise von unten nach oben. */
export function roomStops(site: SiteSpec, probe: Probe, zoneIds?: readonly string[]): { stops: TourStop[]; skipped: string[] } {
  const stops: TourStop[] = [];
  const skipped: string[] = [];
  const zones = zoneIds ? zoneIds.flatMap((id) => site.zones.find((z) => z.id === id) ?? []) : site.levels.flatMap((l) => site.zones.filter((z) => z.level === l.id));
  for (const zone of zones) {
    const level = site.levels.find((l) => l.id === zone.level);
    const shot = level ? roomShot(zone, level.floorY, level.height, probe) : null;
    if (shot) stops.push(...shot);
    else skipped.push(zone.name);
  }
  if (stops[0]) delete stops[0].cut;
  return { stops, skipped };
}
