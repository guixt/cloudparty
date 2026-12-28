import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import { applyCuts } from '../../src/world/entities/freeformCuts';
import { buildFreeformMesh, meshBounds, sanitizeFreeformState } from './index';
import { FREEFORM_LIMITS as L, type LoftSection, type MeshData, type Vec2, type Vec3 } from './types';

const build = (raw: unknown): MeshData => buildFreeformMesh(sanitizeFreeformState(raw));
const at = (a: number[], i: number): Vec3 => [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a: Vec3, b: Vec3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** Fläche eines regelmäßigen n-Ecks im Kreis mit Radius r. */
const ngon = (n: number, r: number): number => (n / 2) * r * r * Math.sin((2 * Math.PI) / n);

/** Grundprüfung: Zahlen, Normalen, Umlaufsinn, geschlossen (jede verschweißte Kante genau einmal je Richtung); liefert das Volumen. */
function checkSolid(m: MeshData, closed = true): number {
  const vc = m.positions.length / 3;
  expect(vc).toBeGreaterThan(0);
  expect(vc).toBeLessThanOrEqual(L.maxVertices);
  expect(m.uvs.length).toBe(vc * 2);
  expect(m.normals.length).toBe(vc * 3);
  expect([...m.positions, ...m.normals, ...m.uvs].every(Number.isFinite)).toBe(true);
  const ids = new Map<string, number>();
  const weld = Array.from({ length: vc }, (_, i) => {
    const key = at(m.positions, i).map((v) => Math.round(v * 1e6)).join();
    if (!ids.has(key)) ids.set(key, ids.size);
    return ids.get(key)!;
  });
  const edges = new Map<string, number>();
  let volume = 0;
  let wrong = 0;
  for (let t = 0; t < m.indices.length; t += 3) {
    const v = [m.indices[t], m.indices[t + 1], m.indices[t + 2]];
    const [a, b, c] = v.map((i) => at(m.positions, i));
    volume += dot(a, cross(b, c)) / 6;
    const g = cross([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
    if (v.some((i) => dot(g, at(m.normals, i)) <= 0)) wrong++;
    for (let k = 0; k < 3; k++) {
      const key = `${weld[v[k]]}>${weld[v[(k + 1) % 3]]}`;
      edges.set(key, (edges.get(key) ?? 0) + 1);
    }
  }
  expect(wrong).toBe(0);
  let open = 0;
  for (const [key, n] of edges) {
    const [a, b] = key.split('>');
    if (n !== 1 || edges.get(`${b}>${a}`) !== 1) open++;
  }
  if (closed) expect(open).toBe(0);
  else expect(open).toBeGreaterThan(0);
  return volume;
}

function cutMesh(m: MeshData, pos: Vec3, size: Vec3): { before: number; after: number } {
  const scene = new Scene(new NullEngine());
  const mesh = new Mesh('t', scene);
  const vd = new VertexData();
  Object.assign(vd, m);
  vd.applyToMesh(mesh);
  const vol = (x: Mesh): number => {
    const p = Array.from(x.getVerticesData('position')!);
    const ix = x.getIndices()!;
    let v = 0;
    for (let t = 0; t < ix.length; t += 3) v += dot(at(p, ix[t]), cross(at(p, ix[t + 1]), at(p, ix[t + 2]))) / 6;
    return v;
  };
  const before = vol(mesh);
  return { before, after: vol(applyCuts(mesh, [{ shape: 'box', pos, size }], scene)) };
}

describe('Rohr', () => {
  it('gerades Rohr = Zylinder: Volumen, Hülle, UV in Metern', () => {
    const m = build({ kind: 'tube', path: [[0, 0, 0], [0, 2, 0]], radius: 0.5, sides: 32 });
    expect(checkSolid(m)).toBeCloseTo(ngon(32, 0.5) * 2, 9);
    const b = meshBounds(m);
    [-0.5, 0, -0.5].forEach((v, k) => expect(b.min[k]).toBeCloseTo(v, 9));
    [0.5, 2, 0.5].forEach((v, k) => expect(b.max[k]).toBeCloseTo(v, 9));
    const wall = 2 * 33;
    expect(Math.max(...m.uvs.slice(0, wall * 2).filter((_, i) => i % 2 === 0))).toBeCloseTo(Math.PI, 9);
    expect(Math.max(...m.uvs.slice(0, wall * 2).filter((_, i) => i % 2 === 1))).toBeCloseTo(2, 9);
  });

  it('Verjüngung = Kegelstumpf, radiusEnd 0 = Spitze', () => {
    const n = ngon(24, 1);
    const cone = (r0: number, r1: number, h: number): number => (n * h * (r0 * r0 + r0 * r1 + r1 * r1)) / 3;
    expect(checkSolid(build({ kind: 'tube', path: [[0, 0, 0], [3, 0, 0]], radius: 0.4, radiusEnd: 0.1, sides: 24 }))).toBeCloseTo(cone(0.4, 0.1, 3), 9);
    expect(checkSolid(build({ kind: 'tube', path: [[0, 0, 0], [0, 0, 1]], radius: 0.4, radiusEnd: 0, sides: 24 }))).toBeCloseTo(cone(0.4, 0, 1), 9);
  });

  it('Hohlrohr mit Stirnringen', () => {
    const m = build({ kind: 'tube', path: [[0, 0, 0], [0, 1, 0], [1, 1, 0]], radius: 0.1, inner: 0.08, sides: 20 });
    expect(checkSolid(m)).toBeCloseTo((ngon(20, 0.1) - ngon(20, 0.08)) * 2, 9);
  });

  it('Gehrung bei 90°: Radius bleibt, Volumen = Querschnitt × Mittellinie, Ecke hart', () => {
    const path: Vec3[] = [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 1, 1]];
    const m = build({ kind: 'tube', path, radius: 0.05, sides: 16 });
    expect(checkSolid(m)).toBeCloseTo(ngon(16, 0.05) * 3, 9);
    // Jeder Mantel-Vertex liegt im Abstand r von der Achse eines Teilstücks.
    for (let i = 0; i < 6 * 17; i++) {
      const p = at(m.positions, i);
      const d = [0, 1, 2].map((s) => Math.hypot(...[0, 1, 2].filter((k) => path[s][k] === path[s + 1][k]).map((k) => p[k] - path[s][k])));
      expect(Math.min(...d.map((v) => Math.abs(v - 0.05)))).toBeLessThan(1e-9);
    }
    expect(m.positions.length / 3).toBe(6 * 17 + 2 * 18); // Ecken doppelt
  });

  it('keine Verdrehung bei 90°-Bögen: jede Mantellinie behält ihre Lage zur Biegeebene', () => {
    const arc = Array.from({ length: 10 }, (_, i): Vec3 => [1 - Math.cos((i * Math.PI) / 18), Math.sin((i * Math.PI) / 18), 0]);
    for (const smooth of [false, true]) {
      const m = build({ kind: 'tube', path: smooth ? [arc[0], arc[3], arc[6], arc[9]] : arc, radius: 0.1, sides: 12, smooth });
      checkSolid(m);
      const rows = (m.positions.length / 3 - 2 * 14) / 13;
      for (let k = 0; k < 13; k++) for (let j = 1; j < rows; j++) expect(m.positions[(j * 13 + k) * 3 + 2]).toBeCloseTo(m.positions[k * 3 + 2], 9);
    }
  });

  it('geschlossener Ring (eben und im Raum) mit ausgeglichenem Restwinkel', () => {
    const n = 32;
    const flat = Array.from({ length: n }, (_, i): Vec3 => [Math.cos((2 * Math.PI * i) / n), 0.1, Math.sin((2 * Math.PI * i) / n)]);
    const m = build({ kind: 'tube', path: [...flat, flat[0]], closed: true, radius: 0.1 });
    expect(checkSolid(m)).toBeCloseTo(ngon(16, 0.1) * n * 2 * Math.sin(Math.PI / n), 6);
    const knot = Array.from({ length: 24 }, (_, i): Vec3 => {
      const a = (2 * Math.PI * i) / 24;
      return [Math.sin(a) + 2 * Math.sin(2 * a), Math.cos(a) - 2 * Math.cos(2 * a) + 3, -Math.sin(3 * a)];
    });
    const k = build({ kind: 'tube', path: knot, closed: true, smooth: true, radius: 0.15, inner: 0.1, sides: 10 });
    checkSolid(k);
    // Naht: letzter Ring des Mantels = erster Ring, auch mit gleichen Normalen.
    const last = 24 * 8 * 11;
    for (let i = 0; i < 11; i++) {
      for (let c = 0; c < 3; c++) {
        expect(k.positions[(last + i) * 3 + c]).toBeCloseTo(k.positions[i * 3 + c], 9);
        expect(k.normals[(last + i) * 3 + c]).toBeCloseTo(k.normals[i * 3 + c], 9);
      }
    }
  });

  it('smooth geht durch die Punkte', () => {
    const m = build({ kind: 'tube', path: [[-0.6, 0, 0], [-0.6, 1, 0], [0.6, 1, 0], [0.6, 0, 0]], radius: 0.03, smooth: true });
    expect(checkSolid(m)).toBeGreaterThan(0);
    const mid = [0, 1, 2].map((c) => Array.from({ length: 16 }, (_, k) => m.positions[(8 * 17 + k) * 3 + c]).reduce((a, b) => a + b, 0) / 16);
    [-0.6, 1, 0].forEach((v, c) => expect(mid[c]).toBeCloseTo(v, 9));
  });

  it('Grenzen und Fehler', () => {
    const line = [[0, 0, 0], [0, 1, 0]];
    expect(() => build({ kind: 'tube', path: [[0, 0, 0], [0, 0, 0]], radius: 0.1 })).toThrow(/verschiedene Punkte/);
    expect(() => build({ kind: 'tube', path: line, closed: true, radius: 0.1 })).toThrow(/mindestens 3/);
    expect(() => build({ kind: 'tube', path: line })).toThrow(/radius fehlt/);
    expect(() => build({ kind: 'tube', path: line, radius: 0.1, inner: 0.1 })).toThrow(/inner/);
    expect(() => build({ kind: 'tube', path: [...line, [0, 0.2, 0]], radius: 0.1 })).toThrow(/kehrt/);
    expect(() => build({ kind: 'tube', path: Array.from({ length: L.maxPoints + 1 }, (_, i) => [i, 0, 0]), radius: 0.1 })).toThrow(/höchstens/);
    const wild = Array.from({ length: L.maxPoints }, (_, i) => [i * 0.5, Math.sin(i), Math.cos(i * 1.7)]);
    checkVertices(build({ kind: 'tube', path: wild, radius: 0.05, inner: 0.03, sides: 999, segments: 999, smooth: true }));
    checkVertices(build({ kind: 'tube', path: wild, radius: 0.05, inner: 0.03, sides: 999 }));
  });

  it('Schnitt mit Quader', () => {
    const { before, after } = cutMesh(build({ kind: 'tube', path: [[0, 0, 0], [0, 2, 0]], radius: 0.5 }), [0, 2, 0], [2, 2, 2]);
    expect(after).toBeCloseTo(before / 2, 5);
  });
});

function checkVertices(m: MeshData): void {
  expect(m.positions.length / 3).toBeLessThanOrEqual(L.maxVertices);
  expect(m.positions.every(Number.isFinite)).toBe(true);
}

describe('Übergang', () => {
  const loft = (sections: LoftSection[], more: object = {}): MeshData => build({ kind: 'loft', sections, ...more });
  const rect = (y: number, w: number, d: number, more: Partial<LoftSection> = {}): LoftSection => ({ at: [0, y, 0], shape: 'rect', size: [w, d], ...more });
  const circle = (y: number, w: number, d = w): LoftSection => ({ at: [0, y, 0], shape: 'circle', size: [w, d] });
  const points = (y: number, pts: Vec2[], more: Partial<LoftSection> = {}): LoftSection => ({ at: [0, y, 0], shape: 'points', points: pts, ...more });

  it('Kegelstumpf aus Kreisen, in beiden Richtungen', () => {
    const want = (ngon(32, 1) * 2 * (0.25 + 0.1 + 0.04)) / 3;
    expect(checkSolid(loft([circle(0, 1), circle(2, 0.4)]))).toBeCloseTo(want, 9);
    expect(checkSolid(loft([circle(2, 0.4), circle(0, 1)]))).toBeCloseTo(want, 9);
  });

  it('Rechtecke: Ecke auf Ecke auch bei anderem Seitenverhältnis, harte Kanten, Hülle', () => {
    const m = loft([rect(0, 2, 1), rect(1, 1, 1)]);
    expect(checkSolid(m)).toBeCloseTo(1.5, 9);
    expect(m.positions.length / 3).toBe(16 + 2 * 5);
    expect(meshBounds(m)).toEqual({ min: [-1, 0, -0.5], max: [1, 1, 0.5] });
  });

  it('Walmdach: Rechteck auf First (Tiefe 0) und Pyramide', () => {
    expect(checkSolid(loft([rect(0, 4, 2), rect(1, 2, 0)]))).toBeCloseTo(10 / 3, 9);
    expect(checkSolid(loft([rect(0, 1, 1), rect(3, 0, 0)]))).toBeCloseTo(1, 9);
    expect(checkSolid(loft([circle(0, 1), circle(1, 0)]))).toBeCloseTo(ngon(32, 0.5) / 3, 9);
  });

  it('Quadrat auf Kreis: vier ebene Dreiecke und vier Eckfächer', () => {
    const v = checkSolid(loft([rect(0, 1, 1), circle(1, 1)], { sides: 48 }));
    expect(v).toBeGreaterThan(Math.PI / 4);
    expect(v).toBeLessThan(1);
    // Prismatoid-Formel mit dem mittleren Querschnitt (halbes Quadrat + Viertelbögen, halb so groß)
    const mid = 0.25 + 4 * 0.5 * 0.25 + ngon(48, 0.25);
    expect(v).toBeCloseTo((1 + 4 * mid + ngon(48, 0.5)) / 6, 9);
  });

  it('rotY verdreht nicht mehr als nötig', () => {
    expect(checkSolid(loft([rect(0, 1, 1), rect(1, 1, 1, { rotY: 90 })]))).toBeCloseTo(1, 9);
    expect(checkSolid(loft([rect(0, 2, 1), rect(1, 1, 2, { rotY: 90 })]))).toBeCloseTo(2, 9);
    const r = { corner: 0.1 };
    const same = checkSolid(loft([rect(0, 2, 1, r), rect(1, 2, 1, r)]));
    expect(checkSolid(loft([rect(0, 2, 1, r), rect(1, 1, 2, { ...r, rotY: -270 })]))).toBeCloseTo(same, 9);
    // Kreis übernimmt die Drehung seines Nachbarn
    const a = checkSolid(loft([circle(0, 1), rect(1, 1, 1)]));
    expect(checkSolid(loft([circle(0, 1), rect(1, 1, 1, { rotY: 30 })]))).toBeCloseTo(a, 9);
    // Positive Drehung wie bei Entities: +z wandert nach +x
    const b = meshBounds(loft([rect(0, 0.1, 4, { rotY: 30 }), rect(1, 0.1, 4, { rotY: 30 })]));
    expect(b.max[0]).toBeCloseTo(2 * Math.sin(Math.PI / 6) + 0.05 * Math.cos(Math.PI / 6), 9);
  });

  const lShape: Vec2[] = [[0, 0], [2, 0], [2, 1], [1, 1], [1, 2], [0, 2]];
  it('beliebige Umrisse: Umlaufrichtung und Anfang egal, nicht konvexe Deckel', () => {
    expect(checkSolid(loft([points(0, lShape), points(2, [...lShape].reverse())]))).toBeCloseTo(6, 9);
    const shifted = [...lShape.slice(2), ...lShape.slice(0, 2)];
    expect(checkSolid(loft([points(0, lShape), points(2, shifted)]))).toBeCloseTo(6, 9);
    expect(checkSolid(loft([points(0, lShape), points(1, lShape)], { smooth: true }))).toBeCloseTo(3, 9);
  });

  it('gemischte Umrisse: geschlossen, Ecken und Hülle bleiben', () => {
    const tri: Vec2[] = [[-1, -1], [1, -1], [0, 1]];
    for (const smooth of [false, true]) {
      for (const top of [circle(2, 1), rect(2, 1, 0.6, { corner: 0.1, rotY: 20 }), points(2, [[-1, -1], [1, -1], [1, 1], [0, 1.5], [-1, 1]]), circle(2, 0)]) {
        const m = loft([points(0, tri), top], { smooth });
        expect(checkSolid(m)).toBeGreaterThan(0);
        for (const [x, z] of tri) expect(Array.from({ length: m.positions.length / 3 }, (_, i) => at(m.positions, i)).some((q) => Math.hypot(q[0] - x, q[1], q[2] - z) < 1e-9)).toBe(true);
      }
      checkSolid(loft([points(0, lShape), { ...circle(1, 1), at: [0.7, 1, 0.7] }], { smooth }));
    }
  });

  it('smooth: geht durch die Querschnitte, Deckel eben, kein Überschwingen in der Höhe, kein Umstülpen', () => {
    const m = loft([rect(0, 0.3, 0.3, { corner: 0.04 }), circle(0.4, 0.45), circle(0.8, 0.2)], { smooth: true });
    expect(checkSolid(m)).toBeGreaterThan(0);
    const b = meshBounds(m);
    expect(b.min[1]).toBe(0);
    expect(b.max[1]).toBeCloseTo(0.8, 9);
    const ring = Array.from({ length: m.positions.length / 3 }, (_, i) => at(m.positions, i)).filter((q) => Math.abs(q[1] - 0.4) < 1e-9);
    expect(Math.max(...ring.map((q) => Math.hypot(q[0], q[2])))).toBeCloseTo(0.225, 9);
    const steps = loft([circle(0, 1), circle(0.01, 0.01), circle(1, 0.01), circle(1.02, 1)], { smooth: true });
    expect(checkSolid(steps)).toBeGreaterThan(0);
    expect(meshBounds(steps).max[1]).toBeCloseTo(1.02, 9);
  });

  it('Schale: außen hoch, innen herunter', () => {
    const v = checkSolid(loft([circle(0, 0.4), circle(0.3, 1), circle(0.3, 0.9), circle(0.05, 0.3)]));
    const f = (h: number, a: number, b: number): number => (ngon(32, 0.5) * h * (a * a + a * b + b * b)) / 3;
    expect(v).toBeCloseTo(f(0.3, 0.4, 1) - f(0.25, 0.9, 0.3), 9);
  });

  it('caps: false bleibt offen', () => {
    checkSolid(loft([circle(0, 1), circle(1, 0.5)], { caps: false }), false);
  });

  it('Grenzen und Fehler', () => {
    expect(() => loft([circle(0, 1)])).toThrow(/mindestens 2/);
    expect(() => loft([circle(0, 1), circle(0, 2)])).toThrow(/gleicher Höhe/);
    expect(() => loft([circle(0, 0), circle(1, 0)])).toThrow(/Fläche/);
    expect(() => loft([{ at: [0, 0, 0], shape: 'rect' }, circle(1, 1)])).toThrow(/size fehlt/);
    expect(() => loft([{ ...circle(0, 1), shape: 'stern' as 'circle' }, circle(1, 1)])).toThrow(/shape/);
    expect(() => loft([points(0, [[0, 0], [1, 1], [1, 0], [0, 1]]), circle(1, 1)])).toThrow(/keine Fläche|überschneidet/);
    expect(() => loft([points(0, [[0, 0], [2, 2], [2, 0], [0, 1]]), circle(1, 1)])).toThrow(/überschneidet/);
    expect(() => loft(Array.from({ length: L.maxSections + 1 }, (_, i) => circle(i, 1)))).toThrow(/höchstens/);
    const star = (n: number, s: number): Vec2[] => Array.from({ length: n }, (_, i): Vec2 => [Math.cos((i * 2 * Math.PI) / n) * (i % 2 ? 1 : s), Math.sin((i * 2 * Math.PI) / n) * (i % 2 ? 1 : s)]);
    const big = Array.from({ length: L.maxSections }, (_, i) => points(i, star(L.maxPoints - (i % 7) * 2, 0.8 + 0.01 * i)));
    const t0 = performance.now();
    const m = loft(big, { smooth: true, sides: 48 });
    expect(performance.now() - t0).toBeLessThan(5000);
    checkVertices(m);
  });

  it('Schnitt mit Quader', () => {
    const { before, after } = cutMesh(loft([rect(0, 1, 1), rect(2, 1, 1)]), [0, 2, 0], [2, 2, 2]);
    expect(after).toBeCloseTo(before / 2, 5);
    const l = cutMesh(loft([points(0, lShape), points(1, lShape)]), [0, 0.5, 0], [2, 2, 8]);
    expect(l.after).toBeCloseTo(1, 5);
  });
});
