import { describe, expect, it } from 'vitest';
import { isEmptySite, normalizeSite, pointInPolygon, polygonArea, zoneAt, zoneToWorld, type Vec2Like } from './site';

const raw = {
  levels: [{ id: 'OG', name: 'Oben', floorY: 3.2, height: 2.6 }, { id: 'EG', floorY: 0.2 }, { id: 'EG', floorY: 9 }, { id: 'kein floorY' }],
  zones: [
    { id: 'r1', name: 'Zimmer', level: 'EG', polygon: [[2, 1], [6, 1], [6, 4], [2, 4]], use: 'hotelzimmer', doors: [{ at: [4, 1] }] },
    { id: 'r2', level: 'gibtsnicht', polygon: [[0, 0], [1, 0], [1, 1]] },
    { id: 'r3', level: 'EG', polygon: [[0, 0], [1, 0], [2, 0]] },
  ],
  lines: [{ id: 'weg', path: [{ p: [0, 0], bulge: 1 }, { p: [5, 0] }] }, { id: 'kurz', path: [{ p: [0, 0] }] }],
  openings: [{ id: 'treppe', levels: ['OG', 'weg'], center: [3, 2], size: [2, 1] }],
};
describe('Bauplan', () => {
  it('bereinigt: sortiert Geschosse, verwirft Doppeltes und Unbrauchbares', () => {
    const s = normalizeSite(raw);
    expect(s.levels.map((l) => [l.id, l.height])).toEqual([['EG', 3], ['OG', 2.6]]);
    expect(s.zones.map((z) => z.id)).toEqual(['r1']);
    expect(s.zones[0].doors).toEqual([{ at: [4, 1], width: 1 }]);
    expect(s.lines.map((l) => l.id)).toEqual(['weg']);
    expect(s.openings[0]).toMatchObject({ levels: ['OG'], shape: 'rect' });
    expect(normalizeSite(s)).toEqual(s);
    expect(isEmptySite(normalizeSite('quatsch'))).toBe(true);
  });
  it('Polygon: Fläche, innen, Rand, L-Form', () => {
    const l: Vec2Like[] = [[0, 0], [4, 0], [4, 2], [2, 2], [2, 4], [0, 4]];
    expect(Math.abs(polygonArea(l))).toBe(12);
    expect(pointInPolygon([1, 3], l)).toBe(true);
    expect(pointInPolygon([3, 3], l)).toBe(false);
    expect(pointInPolygon([4, 1], l)).toBe(true);
  });
  it('Zone ↔ Welt', () => {
    const s = normalizeSite(raw);
    expect(zoneToWorld(s.zones[0], [1, 0.5])).toEqual([3, 1.5]);
    expect(zoneAt(s, [3, 0.7, 2])?.id).toBe('r1');
    expect(zoneAt(s, [3, 3.7, 2])).toBeUndefined();
  });
  it('dünne Decke: ein Punkt knapp unter dem oberen Boden gehört zum unteren Raum, reihenfolgeunabhängig', () => {
    const square = [[0, 0], [4, 0], [4, 4], [0, 4]];
    const s = normalizeSite({
      levels: [{ id: 'EG', floorY: 0, height: 2.9 }, { id: 'OG', floorY: 3, height: 2.5 }],
      zones: [{ id: 'oben', level: 'OG', polygon: square }, { id: 'unten', level: 'EG', polygon: square }],
    });
    expect(zoneAt(s, [2, 2.8, 2])?.id).toBe('unten');
    expect(zoneAt(s, [2, 2.95, 2])?.id).toBe('oben');
    expect(zoneAt(s, [2, 3.1, 2])?.id).toBe('oben');
  });
});
