import { describe, expect, it } from 'vitest';
import { emptySite, normalizeSite, type SiteSpec } from '../../../shared/site';
import { coveredShare, withBuiltWindows } from './windows';

const poly = (x: number, z: number, w: number, d: number): [number, number][] => [[x, z], [x + w, z], [x + w, z + d], [x, z + d]];
const site: SiteSpec = { ...emptySite(), levels: [{ id: 'eg', name: 'EG', floorY: 1, height: 2.8 }, { id: 'og', name: 'OG', floorY: 4, height: 2.8 }], zones: [{ id: 'a', name: 'A', level: 'eg', polygon: poly(0, 0, 4, 5) }, { id: 'b', name: 'B', level: 'eg', polygon: poly(4.2, 0, 4, 5) }, { id: 'o', name: 'O', level: 'og', polygon: poly(0, 0, 4, 5) }] };
const built = (center: [number, number, number], width: number, u: [number, number], kind = 'Fenster', height = 1.4) => ({ name: 'x', kind, center, width, height, thickness: 0.25, u, normal: [-u[1], u[0]] });
const windows = (openings: unknown, alive = () => true, s = site) => Object.fromEntries(withBuiltWindows(s, openings, alive).zones.map((z) => [z.id, z.windows]));

describe('gebaute Fenster', () => {
  it('ordnet Fenster dem richtigen Raum und Geschoss zu, Türen nicht', () => {
    const w = windows({ g: [built([2, 2.6, -0.125], 1.6, [1, 0]), built([1, 2.1, 5.1], 1, [1, 0], 'Tür')] });
    expect(w.a).toEqual([{ at: [2, 0], width: 1.6, sill: 0.9, height: 1.4 }]);
    expect([w.b, w.o]).toEqual([undefined, undefined]);
  });
  it('teilt ein Fensterband auf die Räume dahinter auf und kappt an Boden und Decke', () => {
    const w = windows({ g: [built([4.1, 2.4, -0.1], 4.2, [-1, 0], 'Fenster', 6)] });
    expect(w.a).toEqual([{ at: [3, 0], width: 2, sill: 0, height: 2.8 }]);
    expect(w.b?.[0]).toMatchObject({ at: [5.2, 0], width: 2 });
    expect(w.o?.[0]).toMatchObject({ sill: 0, height: 1.4 });
  });
  it('lässt gelöschte Wände und Unsinn weg, Eingetragenes gilt vor', () => {
    const g = { g: [built([2, 2.6, -0.125], 1.6, [1, 0])] };
    expect(windows(g, () => false).a).toBeUndefined();
    expect(windows({ g: [null, { kind: 'Fenster' }, 3], h: 'x' }).a).toBeUndefined();
    const own = { ...site, zones: [{ ...site.zones[0], windows: [{ at: [2.2, 0] as [number, number], width: 1, sill: 1, height: 1 }] }] };
    expect(windows(g, undefined, own).a).toEqual(own.zones[0].windows);
  });
  it('bereinigt Eingetragenes', () => {
    const z = normalizeSite({ ...site, zones: [{ ...site.zones[0], windows: [{ at: [1, 0] }, { at: 'x' }, { at: [2, 0], width: -1, sill: -5, height: 99 }] }] }).zones[0];
    expect(z.windows).toEqual([{ at: [1, 0], width: 1.2, sill: 0.9, height: 1.3 }, { at: [2, 0], width: 1.2, sill: 0, height: 20 }]);
  });
});

describe('coveredShare', () => {
  const zone = site.zones[0];
  const win = { at: [2, 0] as [number, number], width: 2, sill: 0.8, height: 1.4 };
  const box = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number) => ({ points: [[x0, z0], [x1, z0], [x1, z1], [x0, z1]] as [number, number][], y0, y1 });
  it('Schrank und Bild verdecken, Sofa, Vase, Abgerücktes und Nachbarn nicht', () => {
    expect(coveredShare(zone, win, [box(1, 2, 0, 0.6, 0, 2.2)])).toBeCloseTo(0.5);
    expect(coveredShare(zone, win, [box(1.6, 2.4, 0.01, 0.05, 1.2, 2)])).toBeGreaterThan(0.2);
    for (const b of [box(1, 3, 0, 0.9, 0, 1), box(1.9, 2, 0.1, 0.2, 0.8, 1.25), box(1, 3, 0.5, 1, 0, 2.2), box(3, 4, 0, 0.6, 0, 2.2), box(1, 3, -0.25, 0, 0, 2.8)]) expect(coveredShare(zone, win, [b])).toBe(0);
  });
});
