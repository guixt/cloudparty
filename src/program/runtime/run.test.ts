import { describe, expect, it } from 'vitest';
import { runProgram, syntaxError } from './run';
import type { ProgramResult } from './builder';
import { TREE_KINDS } from './parts';
import { FURNITURE_NAMES } from './pieces';

const run = (source: string, o: Partial<Parameters<typeof runProgram>[0]> = {}): ProgramResult => {
  const r = runProgram({ program: 'test', source, values: {}, seed: 1, pos: [0, 0, 0], rotY: 0, ...o });
  if (!r.ok) throw new Error(r.error);
  return r.result;
};
const error = (source: string): string => { const r = runProgram({ program: 'test', source, values: {}, seed: 1, pos: [0, 0, 0], rotY: 0 }); return r.ok ? '' : r.error; };

describe('Bauprogramm: Lauf', () => {
  it('setzt Grundformen mit der Mitte der Unterseite', () => {
    const [e] = run('box("A", [1, 2], [2, 4, 2], "#ff0000")').entities;
    expect([e.ref, e.name, e.transform.pos, e.transform.scale]).toEqual(['EntitySpec.box', 'A', [1, 2, 2], [2, 4, 2]]);
  });
  it('verschachtelt Gruppen, Ort, Drehung und Maßstab', () => {
    const [e] = run('group("G", {at: [10, 0], rotY: 90, scale: 2}, () => box("A", [0, 1], [1, 1, 1], "#ffffff"))').entities;
    expect(e.transform.pos).toEqual([12, 1, 0]);
    expect(e.transform.scale).toEqual([2, 2, 2]);
    expect(e.groupName).toBe('G');
  });
  it('gleicher Start ergibt dasselbe; ids bleiben bei Änderungen an anderer Stelle gleich', () => {
    const src = 'param("n", 2); tree("laub", [5, 5]); times(param("m", 3), (i) => box("B", [i, 0], [1, 1, 1], "#ffffff"))';
    expect(run(src)).toEqual(run(src));
    const more = run(src, { values: { m: 5 } });
    expect(more.entities.slice(0, run(src).entities.length)).toEqual(run(src).entities);
  });
  it('nennt Stellschrauben mit Grenzen', () => {
    const r = run('const n = param("n", 2, {min: 1, max: 4, label: "Anzahl"}); times(n, (i) => box("B", [i, 0], [1, 1, 1], "#ffffff"))', { values: { n: 99 } });
    expect(r.entities).toHaveLength(4);
    expect(r.params).toEqual([{ name: 'n', label: 'Anzahl', type: 'number', default: 2, min: 1, max: 4 }]);
  });
  it('meldet Fehler mit Zeile', () => {
    expect(error('const a = 1;\nbox("A", [0, 0], [1, 1], "#ffffff")')).toMatch(/Größe.*\(Zeile 2\)/);
    expect(error('\n\nfoo()')).toMatch(/foo is not defined.*\(Zeile 3\)/);
    expect(error('box("A", [0, 0], [1, 1, 1], "rot")')).toMatch(/Material „rot“/);
    expect(syntaxError('box(')).toMatch(/Schreibfehler/);
    expect(error('while (true) box("A", [0, 0], [1, 1, 1], "#ffffff")')).toMatch(/Mehr als 12000 Objekte/);
  });
  it('kommt nicht an Netz, Speicher und DOM', () => {
    for (const n of ['fetch', 'globalThis', 'window', 'document', 'localStorage', 'process', 'Function']) expect(error(`if (typeof ${n} !== "undefined") throw new Error("offen")`), n).toBe('');
    expect(error('import("x")')).toMatch(/nicht erlaubt/);
  });
  it('erlaubt eigene Namen wie die der Funktionen', () => {
    expect(run('const path = 3; const box2 = path; box("A", [0, 0], [path, 1, 1], "#ffffff")').entities[0].transform.scale[0]).toBe(3);
  });
  it('Bewegung bezieht sich auf das Bezugssystem', () => {
    const r = run('group("G", {at: [5, 0], rotY: 90}, () => move({axis: [1, 0, 0], angle: 20, pivot: [0, 2, 0], period: 3}, () => box("A", [0, 0], [1, 1, 1], "#ffffff")))');
    const m = r.entities[0].state?.motion as { axis: number[]; pivot: number[] };
    expect(m.axis.map((n) => Math.round(n * 1e4) / 1e4 + 0)).toEqual([1, 0, 0]);
    expect(m.pivot[1]).toBeCloseTo(1.5);
  });
  it('scatter meidet Belegtes und hält Abstand', () => {
    const r = run('reserve({circle: [0, 0, 5]}); scatter(30, 1, {circle: [0, 0, 20]}, () => cyl("P", [0, 0], 0.2, 1, "#ffffff"))');
    const p = r.entities.map((e) => e.transform.pos);
    expect(p).toHaveLength(30);
    for (const [i, a] of p.entries()) { expect(Math.hypot(a[0], a[2])).toBeGreaterThan(5.9); for (const b of p.slice(i + 1)) expect(Math.hypot(a[0] - b[0], a[2] - b[2])).toBeGreaterThan(1.9); }
  });
});

describe('Bauprogramm: Bauteile', () => {
  const calls: Record<string, string> = {
    baeume: TREE_KINDS.map((k, i) => `tree("${k}", [${i * 9}, 0])`).join(';'),
    pflanzen: 'bush([0, 0], {flowers: "#ff88aa"}); hedge([[0, 0], [5, 0], [5, 5]]); flowerbed(circle(2)); rock([3, 3], 1.2)',
    menschen: '["steht", "geht", "sitzt", "winkt", "tanzt"].forEach((p, i) => person([i, 0], 0, {pose: p})); child([9, 0]); walkers(4, circle(12, 24))',
    wege: 'path([[0, 0], [5, 3], [10, 0]], 2); plaza(4, [20, 0]); pond([30, 0], 8); fountain([40, 0]); bridge([0, 10], [8, 10])',
    ausstattung: 'lamp(); lamp([2, 0], {style: "klassisch"}); bench([4, 0], 0, {people: 2}); bin([6, 0]); fence([[0, 5], [8, 5]]); parasol([12, 0], {people: 2})',
    spielplatz: 'swing(); slide([8, 0]); seesaw([16, 0]); sandbox([24, 0]); carousel([34, 0]); ferrisWheel([60, 0])',
    fahrzeuge: 'car(); boat([5, 0]); balloon([20, 12, 0]); birds(3, [0, 15, 0], 10)',
    bauten: 'cottage(); tower([30, 0]); tower([60, 0], 0, {round: true}); pavilion([90, 0])',
  };
  it.each(Object.entries(calls))('%s bauen gültige Objekte', (_n, src) => {
    const r = run(src);
    expect(r.warnings).toEqual([]);
    expect(r.entities.length).toBeGreaterThan(3);
    expect(new Set(r.entities.map((e) => e.id)).size).toBe(r.entities.length);
    for (const e of r.entities) {
      expect([...e.transform.pos, ...e.transform.rot, ...e.transform.scale].every(Number.isFinite), e.name).toBe(true);
      expect(Math.hypot(...e.transform.rot)).toBeCloseTo(1, 3);
    }
  });
  it('baut jedes Möbelstück', () => {
    const r = run(FURNITURE_NAMES.map((n, i) => `furniture("${n}", [${i * 4}, 0])`).join(';'));
    expect(new Set(r.entities.map((e) => e.group)).size).toBeGreaterThanOrEqual(FURNITURE_NAMES.length);
    expect(error('furniture("raumschiff", [0, 0])')).toMatch(/gibt es nicht/);
  });
});
