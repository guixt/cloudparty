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
  const run = (source: string) => {
    const out = runProgram({ program: 'h', source, values: {}, seed: 1, pos: [0, 0, 0], rotY: 0 });
    if (!out.ok) throw new Error(out.error);
    return out.result;
  };
  const small = (extra: string, room = '') => `house({ name: 'Haus', ${extra} levels: [{ rooms: [{ name: 'Stube', use: 'wohnzimmer', rect: [-4, -3, 4, 3] ${room} }], doors: [['Stube', 'aussen']] }] });`;
  it('meldet unbekannte Angaben und Räume ohne Nutzung, statt still zu bleiben', () => {
    expect(run(small('chimneys: false,', ', window: 2')).warnings.join(' ')).toMatch(/„chimneys“ ist unbekannt.*chimney.*„window“ ist unbekannt/);
    expect(run("house({ levels: [{ rooms: [{ name: 'Turmzimmer', rect: [0, 0, 4, 4] }], doors: [['Turmzimmer', 'aussen']] }] });").warnings.join(' ')).toMatch(/Turmzimmer.*bleibt leer/);
    expect(run(small('')).warnings).toEqual([]);
  });
  it('kann jede Dachform, jeden Stil und jede Drehung', () => {
    for (const roof of ['sattel', 'walm', 'pult', 'flach']) for (const style of ['hell', 'natur', 'dunkel', 'farbig']) {
      const r = run(small(`roof: '${roof}', style: '${style}', rotY: 37, at: [12, -7],`));
      expect(r.entities.every((e) => [...e.transform.pos, ...e.transform.rot, ...e.transform.scale].every(Number.isFinite)), `${roof} ${style}`).toBe(true);
    }
  });
  it('verständliche Fehler: Überschneidung, Tür ohne gemeinsame Wand, Treppe ohne Platz', () => {
    const bad = (source: string) => { const o = runProgram({ program: 'h', source, values: {}, seed: 1, pos: [0, 0, 0], rotY: 0 }); return o.ok ? 'ok' : o.error; };
    expect(bad("house({ levels: [{ rooms: [{ name: 'A', use: 'flur', rect: [0, 0, 4, 4] }, { name: 'B', use: 'bad', rect: [3, 0, 6, 4] }] }] });")).toMatch(/überschneiden sich.*Zeile 1/);
    expect(bad("house({ levels: [{ rooms: [{ name: 'A', use: 'flur', rect: [0, 0, 4, 4] }, { name: 'B', use: 'bad', rect: [5, 0, 8, 4] }], doors: [['A', 'B']] }] });")).toMatch(/keine gemeinsame Wand/);
    expect(bad("house({ levels: [{ rooms: [{ name: 'A', use: 'flur', rect: [0, 0, 2, 2] }], stairs: { room: 'A' } }, { rooms: [{ name: 'B', use: 'flur', rect: [0, 0, 2, 2] }] }] });")).toMatch(/Treppe passt nicht/);
  });
});
