import { describe, expect, it } from 'vitest';
import { buildPatch } from './patch';
import { nurbsShape, NURBS_SHAPES } from './nurbsShapes';
import { sanitizeFreeformState } from './sanitize';

function verts(m: { positions: number[]; normals: number[] }) {
  const out: Array<{ p: number[]; n: number[] }> = [];
  for (let i = 0; i < m.positions.length; i += 3) out.push({ p: m.positions.slice(i, i + 3), n: m.normals.slice(i, i + 3) });
  return out;
}

describe('NURBS-Grundformen', () => {
  it('Kugel ist exakt rund (rationale Kreise) und Normalen zeigen nach außen', () => {
    const m = buildPatch(nurbsShape({ shape: 'kugel', radius: 2 }));
    for (const { p, n } of verts(m)) {
      const d = [p[0], p[1] - 2, p[2]];
      expect(Math.hypot(...d)).toBeCloseTo(2, 6);
      expect(d[0] * n[0] + d[1] * n[1] + d[2] * n[2]).toBeGreaterThan(0);
    }
  });
  it('Zylinder: Radius exakt, Höhe stimmt, ovaler Querschnitt', () => {
    const m = buildPatch(nurbsShape({ shape: 'zylinder', radius: 1, radiusZ: 0.5, height: 3 }));
    const v = verts(m);
    for (const { p } of v) if (p[1] > 1e-6 && p[1] < 3 - 1e-6) expect(Math.hypot(p[0], p[2] / 0.5)).toBeCloseTo(1, 6);
    for (const { p } of v) expect(Math.hypot(p[0], p[2] / 0.5)).toBeLessThanOrEqual(1 + 1e-6);
    expect(Math.max(...v.map((q) => q.p[1]))).toBeCloseTo(3, 6);
  });
  it('Torus liegt auf dem Rohr, Normalen nach außen', () => {
    const m = buildPatch(nurbsShape({ shape: 'torus', radius: 3, tube: 0.5 }));
    for (const { p, n } of verts(m)) {
      const rr = Math.hypot(p[0], p[2]);
      const c = [(p[0] / rr) * 3, 0.5, (p[2] / rr) * 3];
      const d = [p[0] - c[0], p[1] - c[1], p[2] - c[2]];
      expect(Math.hypot(...d)).toBeCloseTo(0.5, 6);
      expect(d[0] * n[0] + d[1] * n[1] + d[2] * n[2]).toBeGreaterThan(0);
    }
  });
  it('alle Formen überstehen die Prüfung (sanitize) und behalten Gewichte und Knoten', () => {
    for (const shape of NURBS_SHAPES) {
      const s = sanitizeFreeformState({ ...nurbsShape({ shape, radius: 1.5, height: 3, thickness: 0.05 }) });
      expect(s.kind).toBe('patch');
      if (s.kind !== 'patch') continue;
      expect(s.weights).toBeDefined();
      expect(s.knotsU).toHaveLength(12);
      expect(buildPatch(s).indices.length).toBeGreaterThan(0);
    }
  });
  it('Knoten und Gewichte werden geprüft', () => {
    const grid = [[[0, 0, 0], [1, 0, 0]], [[0, 0, 1], [1, 0, 1]]];
    expect(() => sanitizeFreeformState({ kind: 'patch', grid, degree: 1, knotsU: [0, 1] })).toThrow(/knotsU/);
    expect(() => sanitizeFreeformState({ kind: 'patch', grid, degree: 1, knotsU: [0, 1, 0.5, 1] })).toThrow(/fallen/);
    expect(() => sanitizeFreeformState({ kind: 'patch', grid, degree: 1, weights: [[1, 1]] })).toThrow(/weights/);
    const s = sanitizeFreeformState({ kind: 'patch', grid, degree: 1, weights: [[1, 1], [1, 0]] });
    expect(s.kind === 'patch' && s.weights?.[1][1]).toBeGreaterThan(0);
  });
});
