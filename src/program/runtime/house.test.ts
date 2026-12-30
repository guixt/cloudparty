import { describe, expect, it } from 'vitest';
import { runProgram } from './run';

const VILLA = `
house({ name: 'Villa', at: [0, 0], roof: 'walm', levels: [
  { name: 'Erdgeschoss', height: 3, rooms: [
    { name: 'Wohnen', use: 'wohnzimmer', rect: [-8, -2, 0, 5] },
    { name: 'Küche', use: 'küche', rect: [-8, -6, 0, -2] },
    { name: 'Flur', use: 'flur', rect: [0, -6, 3, 5] },
    { name: 'Gast', use: 'schlafzimmer', rect: [3, 0, 8, 5] },
    { name: 'Bad', use: 'bad', rect: [3, -6, 8, 0] } ],
    doors: [['Flur', 'aussen', { kind: 'haustuer', side: 'vorn' }], ['Wohnen', 'Flur', { kind: 'offen' }], ['Küche', 'Wohnen', { kind: 'offen' }], ['Gast', 'Flur'], ['Bad', 'Flur']],
    stairs: { room: 'Flur', kind: 'gerade' } },
  { name: 'Obergeschoss', height: 2.8, rooms: [
    { name: 'Schlafen', use: 'schlafzimmer', rect: [-8, -6, 0, 5] },
    { name: 'Galerie', use: 'flur', rect: [0, -6, 3, 5] },
    { name: 'Kind', use: 'kinderzimmer', rect: [3, -6, 8, 5] } ],
    doors: [['Schlafen', 'Galerie'], ['Kind', 'Galerie']] } ] });
`;
describe('house', () => {
  it('baut zwei Geschosse mit Räumen, Türen, Treppe, Dach und Bauplan', () => {
    const out = runProgram({ program: 'villa', source: VILLA, values: {}, seed: 1, pos: [0, 0, 0], rotY: 0 });
    if (!out.ok) throw new Error(out.error);
    const r = out.result;
    expect(r.site.levels).toHaveLength(2);
    expect(r.site.zones).toHaveLength(8);
    expect(r.site.openings.length).toBeGreaterThanOrEqual(1);
    expect(r.entities.length).toBeGreaterThan(80);
    expect(new Set(r.keys).size).toBe(r.keys.length);
  });
});
