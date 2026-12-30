import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it, vi } from 'vitest';
import { applyCuts } from '../../src/world/entities/freeformCuts';
import { meshDataToVertexData } from '../../src/world/entities/freeformMesh';
import { triangulateRings } from './extrude';
import { buildFreeformMesh, FREEFORM_LIMITS, meshBounds, sanitizeFreeformState, type CutOp, type ExtrudeParams, type MeshData, type PathPoint, type RboxParams, type Vec2 } from './index';

const pts = (...list: Array<[number, number, number?]>): PathPoint[] => list.map(([x, z, bulge]) => ({ p: [x, z], ...(bulge ? { bulge } : {}) }));
const rect = (x0: number, z0: number, x1: number, z1: number) => pts([x0, z0], [x1, z0], [x1, z1], [x0, z1]);
/** Kreis aus zwei Halbkreisen. */
const circle = (x: number, z: number, r: number) => pts([x - r, z, r], [x + r, z, r]);
const mesh = (s: unknown) => buildFreeformMesh(sanitizeFreeformState(s));
const extrude = (o: Partial<ExtrudeParams>) => mesh({ kind: 'extrude', height: 1, ...o });
const rbox = (o: Partial<RboxParams>) => mesh({ kind: 'rbox', size: [1, 1, 1], radius: 0.1, ...o });

function volume(m: MeshData): number {
  const P = m.positions;
  let v = 0;
  for (let t = 0; t < m.indices.length; t += 3) {
    const [a, b, c] = [m.indices[t] * 3, m.indices[t + 1] * 3, m.indices[t + 2] * 3];
    v += P[a] * (P[b + 1] * P[c + 2] - P[b + 2] * P[c + 1]) - P[a + 1] * (P[b] * P[c + 2] - P[b + 2] * P[c]) + P[a + 2] * (P[b] * P[c + 1] - P[b + 1] * P[c]);
  }
  return v / 6;
}

/** Geschlossen und einheitlich gerichtet: jede gerichtete Kante genau einmal, ihre Gegenkante ebenso; Normalen passen zur Fläche. */
function checkSolid(m: MeshData): void {
  const vc = m.positions.length / 3;
  expect(vc).toBeLessThanOrEqual(FREEFORM_LIMITS.maxVertices);
  expect(m.normals.length).toBe(m.positions.length);
  expect(m.uvs.length).toBe(vc * 2);
  expect([...m.positions, ...m.normals, ...m.uvs].every(Number.isFinite)).toBe(true);
  const ids = new Map<string, number>();
  const weld: number[] = [];
  for (let i = 0; i < vc; i++) {
    const key = [0, 1, 2].map((k) => Math.round(m.positions[i * 3 + k] * 1e7) + 0).join();
    if (!ids.has(key)) ids.set(key, ids.size);
    weld.push(ids.get(key)!);
  }
  const edges = new Map<string, number>();
  let wrongNormal = 0;
  const P = m.positions;
  const N = m.normals;
  for (let t = 0; t < m.indices.length; t += 3) {
    const tri = [m.indices[t], m.indices[t + 1], m.indices[t + 2]];
    for (let k = 0; k < 3; k++) {
      const key = `${weld[tri[k]]}>${weld[tri[(k + 1) % 3]]}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
    const [a, b, c] = tri.map((i) => i * 3);
    const e = [0, 1, 2].map((k) => P[b + k] - P[a + k]);
    const f = [0, 1, 2].map((k) => P[c + k] - P[a + k]);
    const g = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    for (const q of [a, b, c]) if (g[0] * N[q] + g[1] * N[q + 1] + g[2] * N[q + 2] <= 0) wrongNormal++;
  }
  let open = 0;
  for (const [key, count] of edges) {
    const [a, b] = key.split('>');
    if (count !== 1 || edges.get(`${b}>${a}`) !== 1) open++;
  }
  expect(open).toBe(0);
  expect(wrongNormal).toBe(0);
  expect(volume(m)).toBeGreaterThan(0);
}

const L_FORM = pts([0, 0], [3, 0], [3, 1], [1, 1], [1, 2], [0, 2]);

describe('Extrusion', () => {
  it('Rechteck: Volumen, Hülle, harte Kanten, UV in Metern', () => {
    const m = extrude({ outline: rect(-1, -2, 1, 2), height: 0.5, y0: 0.25 });
    checkSolid(m);
    expect(volume(m)).toBeCloseTo(4, 9);
    expect(meshBounds(m)).toEqual({ min: [-1, 0.25, -2], max: [1, 0.75, 2] });
    for (let i = 0; i < m.normals.length; i += 3) expect(Math.max(...m.normals.slice(i, i + 3).map(Math.abs))).toBeCloseTo(1, 9);
    const us = m.uvs.filter((_, i) => i % 2 === 0);
    expect(Math.max(...us)).toBeCloseTo(12, 9); // Umfang
  });

  it('Umlaufrichtung ist beliebig', () => {
    for (const outline of [L_FORM, [...L_FORM].reverse()]) {
      for (const hole of [rect(0.2, 0.2, 0.8, 0.8), rect(0.2, 0.2, 0.8, 0.8).reverse()]) {
        const m = extrude({ outline, holes: [hole], bevel: 0.03 });
        checkSolid(m);
        expect(volume(m)).toBeGreaterThan(3.5);
        expect(volume(m)).toBeLessThan(3.64);
      }
    }
  });

  it('L-Form und Loch gegen Rechnung', () => {
    const l = extrude({ outline: L_FORM, height: 2 });
    checkSolid(l);
    expect(volume(l)).toBeCloseTo(8, 9);
    const holed = extrude({ outline: rect(0, 0, 4, 3), holes: [rect(1, 1, 2, 2), rect(2.5, 1, 3.5, 2), rect(1, 2.2, 3.5, 2.8)] });
    checkSolid(holed);
    expect(volume(holed)).toBeCloseTo(12 - 1 - 1 - 1.5, 9);
  });

  it('Bögen: Kreis mit Kreisloch, eingezogener Bogen', () => {
    const ring = extrude({ outline: circle(0, 0, 1), holes: [circle(0, 0, 0.5)], segments: 64 });
    checkSolid(ring);
    const n = 128;
    expect(volume(ring)).toBeCloseTo((n / 2) * Math.sin((2 * Math.PI) / n) * 0.75, 9);
    // Rechteck 4 × 2, unten ein Halbkreis (Radius 1) herausgenommen: in Laufrichtung +x nach links = nach innen.
    const bite = extrude({ outline: pts([-2, 0], [-1, 0, 1], [1, 0], [2, 0], [2, 2], [-2, 2]), segments: 128 });
    checkSolid(bite);
    expect(volume(bite)).toBeCloseTo(8 - Math.PI / 2, 3);
  });

  it('Rundung: Volumen eines Quaders mit gerundeter Ober- und Unterkante', () => {
    // Querschnitt in Höhe y ist (2 − 2s)² mit s = b(1 − cos θ).
    const b = 0.2;
    const m = extrude({ outline: rect(-1, -1, 1, 1), bevel: b, bevelSegments: 16 });
    checkSolid(m);
    let expected = 4 * (1 - 2 * b);
    const steps = 20000;
    for (let i = 0; i < steps; i++) {
      const y = (b * (i + 0.5)) / steps;
      expected += (2 * (2 - 2 * (b - Math.sqrt(b * b - y * y))) ** 2 * b) / steps;
    }
    expect(volume(m)).toBeCloseTo(expected, 2);
    const b1 = meshBounds(m);
    b1.min.concat(b1.max).forEach((v, i) => expect(v).toBeCloseTo([-1, 0, -1, 1, 1, 1][i], 9));
  });

  it('gerade Fase: genaues Volumen und ebene Normalen', () => {
    const m = extrude({ outline: rect(-1, -1, 1, 1), bevel: 0.25, bevelSegments: 1 });
    checkSolid(m);
    const frustum = (0.25 / 3) * (4 + 2.25 + Math.sqrt(4 * 2.25));
    expect(volume(m)).toBeCloseTo(4 * 0.5 + 2 * frustum, 9);
    for (let i = 1; i < m.normals.length; i += 3) expect([0, 1, Math.SQRT1_2].some((v) => Math.abs(Math.abs(m.normals[i]) - v) < 1e-9)).toBe(true);
  });

  it('zu große Rundung wird begrenzt (Höhe, schmale Stege, Löcher, kleine Bögen)', () => {
    const cases: Array<Partial<ExtrudeParams>> = [
      { outline: rect(0, 0, 4, 4), height: 0.1, bevel: 5 },
      { outline: L_FORM, bevel: 5, height: 9 },
      { outline: rect(0, 0, 4, 4), holes: [rect(0.1, 1, 3, 3)], bevel: 0.5, height: 3 },
      { outline: circle(0, 0, 1), holes: [circle(0.2, 0, 0.6), circle(-0.7, 0, 0.1)], bevel: 0.5, height: 3 },
      { outline: pts([0.1, 0], [2, 0], [2, 2], [0, 2], [0, 0.1, -0.0293]), bevel: 0.4 },
      // Sanduhr: zwei einspringende Ecken stehen sich mit 0,1 m Abstand gegenüber.
      { outline: pts([0, 0], [1, 0.95], [2, 0], [2, 2], [1, 1.05], [0, 2]), bevel: 0.4, height: 2 },
    ];
    for (const c of cases) for (const bevelSegments of [1, 2, 5]) checkSolid(extrude({ ...c, bevelSegments }));
  });

  it('Punkte auf geraden Kanten hinterlassen keine Risse', () => {
    const outline = pts([0, 0], [1, 0], [2, 0], [3, 0], [3, 1], [3, 2], [1.5, 2], [0, 2], [0, 1]);
    for (const bevel of [0, 0.1]) checkSolid(extrude({ outline, holes: [pts([1, 0.5], [1.5, 0.5], [2, 0.5], [2, 1.5], [1, 1.5], [1, 1])], bevel }));
  });

  it('zufällige Sternformen mit Löchern bleiben geschlossen und haben die richtige Fläche', () => {
    let seed = 7;
    const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const area = (o: PathPoint[]) => Math.abs(o.reduce((s, q, i) => s + q.p[0] * o[(i + 1) % o.length].p[1] - q.p[1] * o[(i + 1) % o.length].p[0], 0)) / 2;
    const star = (cx: number, cz: number, n: number, lo: number, hi: number) =>
      Array.from({ length: n }, (_, i): PathPoint => {
        const a = (2 * Math.PI * i) / n;
        const r = lo + (hi - lo) * rnd();
        return { p: [cx + r * Math.cos(a), cz + r * Math.sin(a)] };
      });
    for (let k = 0; k < 40; k++) {
      const outline = star(0, 0, 8 + Math.floor(rnd() * 60), 3, 7);
      const holes = [star(1.2, 0, 7, 0.3, 0.9), star(-1.2, 0.3, 5, 0.3, 0.9), star(0, 1.6, 6, 0.2, 0.6), star(0, -1.6, 12, 0.2, 0.6)];
      const m = extrude({ outline, holes, height: 1 });
      checkSolid(m);
      expect(volume(m)).toBeCloseTo(area(outline) - holes.reduce((s, h) => s + area(h), 0), 6);
      checkSolid(extrude({ outline, holes, height: 1, bevel: 0.2 }));
    }
  });

  it('verständliche Fehler bei unbrauchbaren Umrissen', () => {
    const bad = (o: Record<string, unknown>) => () => sanitizeFreeformState({ kind: 'extrude', height: 1, ...o });
    expect(bad({ outline: pts([0, 0], [2, 2], [2, 0], [0, 2]) })).toThrow(/Freiform: outline überschneidet/);
    expect(bad({ outline: rect(0, 0, 1, 1), holes: [rect(3, 3, 4, 4)] })).toThrow(/holes\[0\] liegt außerhalb/);
    expect(bad({ outline: rect(0, 0, 1, 1), holes: [rect(-1, -1, 4, 4)] })).toThrow(/außerhalb/);
    expect(bad({ outline: rect(0, 0, 2, 2), holes: [rect(1, 1, 3, 1.5)] })).toThrow(/schneidet oder berührt outline/);
    expect(bad({ outline: rect(0, 0, 2, 2), holes: [rect(0, 0.5, 1, 1)] })).toThrow(/berührt outline/);
    expect(bad({ outline: rect(0, 0, 9, 9), holes: [rect(1, 1, 5, 5), rect(2, 2, 3, 3)] })).toThrow(/ineinander/);
    expect(bad({ outline: pts([0, 0], [1, 0], [2, 0]) })).toThrow(/Freiform/);
    expect(bad({ outline: pts([0, 0], [1, 0]) })).toThrow(/mindestens 3/);
    expect(bad({ outline: pts([0, 0], [2, 0], [1, 0], [1, 1]) })).toThrow(/zurück|berührt/);
    expect(bad({ outline: rect(0, 0, 1, 1), height: 0 })).toThrow(/height/);
    expect(bad({ outline: rect(0, 0, 1, 1), height: undefined })).toThrow(/height fehlt/);
    expect(bad({ outline: Array.from({ length: 201 }, (_, i) => ({ p: [i, i * i] })) })).toThrow(/höchstens 200/);
    expect(bad({ outline: rect(0, 0, 90, 90), holes: Array.from({ length: 9 }, (_, i) => rect(i * 3 + 1, 1, i * 3 + 2, 2)) })).toThrow(/höchstens 8 Löcher/);
    expect(bad({ outline: [[0, 0], [1, 0], [1, 1]] })).toThrow(/outline\[0\]/);
  });

  it('bleibt mit größten Eingaben unter der Vertexgrenze', () => {
    const wavy = (x: number, z: number, r: number, n: number) =>
      Array.from({ length: n }, (_, i): PathPoint => ({ p: [x + r * Math.cos((2 * Math.PI * i) / n), z + r * Math.sin((2 * Math.PI * i) / n)], bulge: -r / n / 4 }));
    const s = sanitizeFreeformState({
      kind: 'extrude', height: 1, bevel: 0.05, bevelSegments: 99, segments: 999,
      outline: wavy(0, 0, 20, 200), holes: Array.from({ length: 8 }, (_, i) => wavy(12 * Math.cos((i * Math.PI) / 4), 12 * Math.sin((i * Math.PI) / 4), 3, 200)),
    });
    expect(sanitizeFreeformState(s)).toEqual(s);
    checkSolid(buildFreeformMesh(s));
  });

  it('Dreieckszerlegung liefert n + 2·Löcher − 2 Dreiecke', () => {
    const p: Vec2[] = [[0, 0], [4, 0], [4, 4], [0, 4], [1, 1], [1, 2], [2, 2], [2, 1]];
    expect(triangulateRings(p, [[0, 1, 2, 3], [4, 5, 6, 7]])).toHaveLength(8 * 3);
  });
});

describe('Runder Quader', () => {
  it('Volumen gegen Rechnung und Hülle', () => {
    const [w, h, d, r] = [1.2, 0.8, 0.6, 0.15];
    const m = rbox({ size: [w, h, d], radius: r, segments: 32 });
    checkSolid(m);
    const [a, b, c] = [w - 2 * r, h - 2 * r, d - 2 * r];
    const exact = a * b * c + 2 * r * (a * b + b * c + a * c) + Math.PI * r * r * (a + b + c) + (4 / 3) * Math.PI * r ** 3;
    expect(volume(m)).toBeCloseTo(exact, 3);
    const box = meshBounds(m);
    box.min.concat(box.max).forEach((v, i) => expect(v).toBeCloseTo([-w / 2, 0, -d / 2, w / 2, h, d / 2][i], 9));
  });

  it('Radius 0 = scharfer Quader, zu großer Radius = Kugel bzw. Kapsel', () => {
    const sharp = rbox({ size: [2, 1, 3], radius: 0 });
    checkSolid(sharp);
    expect(volume(sharp)).toBeCloseTo(6, 9);
    expect(sharp.indices).toHaveLength(36);
    const ball = rbox({ radius: 9, segments: 32 });
    checkSolid(ball);
    expect(volume(ball)).toBeCloseTo(Math.PI / 6, 2);
    for (const size of [[1, 1, 3], [3, 1, 1], [1, 3, 1], [2, 0.1, 2], [0.1, 2, 2], [0.02, 0.02, 200]] as const) for (const segments of [1, 2, 7]) checkSolid(rbox({ size: [...size], radius: 5, segments }));
  });

  it('Grenzen und Fehler', () => {
    const s = sanitizeFreeformState({ kind: 'rbox', size: [0, 999, 1], radius: -1, segments: 999 });
    expect(s).toEqual({ kind: 'rbox', size: [0.02, 200, 1], radius: 0, segments: 32 });
    expect(() => sanitizeFreeformState({ kind: 'rbox', size: [1, 1, 1] })).toThrow(/radius fehlt/);
    expect(() => sanitizeFreeformState({ kind: 'rbox', radius: 1 })).toThrow(/size/);
  });
});

describe('Schnitte (CSG)', () => {
  it('ein Quader-Schnitt entfernt genau sein Volumen', () => {
    const scene = new Scene(new NullEngine());
    const warn = vi.spyOn(console, 'warn');
    const cut: CutOp = { shape: 'box', pos: [0, 0.5, 0], size: [0.4, 2, 0.4] };
    const signed = (m: Mesh) => Math.abs(volume({ positions: Array.from(m.getVerticesData('position')!), normals: [], uvs: [], indices: Array.from(m.getIndices()!) }));
    for (const data of [
      extrude({ outline: rect(-1, -1, 1, 1), holes: [rect(0.5, -0.5, 0.8, 0.5)], bevel: 0.05 }),
      extrude({ outline: circle(0, 0, 1) }),
      rbox({ radius: 0.1 }),
    ]) {
      const m = new Mesh('f', scene);
      meshDataToVertexData(data).applyToMesh(m);
      const out = applyCuts(m, [cut], scene);
      expect(out).not.toBe(m);
      expect(signed(out)).toBeCloseTo(volume(data) - 0.16, 4);
    }
    expect(warn).not.toHaveBeenCalled();
    warn.mockRestore();
  });
});
