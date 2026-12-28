import { describe, expect, it } from 'vitest';
import type { ExtrudeParams, LoftSection, PathPoint } from '../../../shared/freeform';
import { buildPolyline } from '../../../shared/freeform/path';
import { convertSection, newHole, nextLoftSection, nextTubePoint, splitClosingSegment } from './edits.logic';

const area = (pts: PathPoint[]) => {
  const q = buildPolyline(pts, { closed: true, segments: 64 }).pts;
  return Math.abs(q.reduce((sum, a, i) => sum + a[0] * q[(i + 1) % q.length][1] - a[1] * q[(i + 1) % q.length][0], 0) / 2);
};
const rect: PathPoint[] = [{ p: [0, 0] }, { p: [4, 0] }, { p: [4, 2] }, { p: [0, 2] }];

describe('Umriss-Punkte', () => {
  it('gerades Schlusssegment wird halbiert', () => {
    expect(splitClosingSegment(rect).at(-1)).toEqual({ p: [0, 1] });
  });
  it.each([-0.5, 0.5, -1.5])('Bogen %s behält seine Form', (bulge) => {
    const pts = [...rect.slice(0, 3), { p: [0, 2] as [number, number], bulge }];
    const out = splitClosingSegment(pts);
    expect(out).toHaveLength(5);
    expect(out[4].p[0]).toBeCloseTo(bulge); // Lauf in −z: links ist +x
    expect(area(out)).toBeCloseTo(area(pts), 2);
  });
});

describe('Löcher', () => {
  it('passen achtmal ohne Überdeckung in den Umriss', () => {
    const state: ExtrudeParams = { kind: 'extrude', outline: rect, height: 0.1, bevel: 0.01, holes: [] };
    for (let i = 0; i < 8; i++) state.holes!.push(newHole(state));
    const boxes = state.holes!.map((h) => [h[0].p, h[2].p]);
    boxes.forEach(([a, b], i) => {
      expect(a[0] > 0 && a[1] > 0 && b[0] < 4 && b[1] < 2).toBe(true);
      for (const [c, d] of boxes.slice(i + 1)) expect(b[0] < c[0] || d[0] < a[0] || b[1] < c[1] || d[1] < a[1]).toBe(true);
    });
  });
  it('liegen bei einer L-Form nicht in der Aussparung; ohne Platz gibt es eine Meldung', () => {
    const l: PathPoint[] = [[0, 0], [4, 0], [4, 1], [1, 1], [1, 4], [0, 4]].map((p) => ({ p: p as [number, number] }));
    const hole = newHole({ kind: 'extrude', outline: l, height: 1 });
    for (const { p } of hole) expect(p[0] < 1 || p[1] < 1).toBe(true);
    expect(() => newHole({ kind: 'extrude', outline: rect, height: 5, bevel: 2 })).toThrow('Kein freier Platz');
  });
});

it('Loch liegt bei einer U-Form im Material, nicht im Spalt', () => {
  const u = [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [0.1, 0.5], [0.1, -0.3], [-0.1, -0.3], [-0.1, 0.5], [-0.5, 0.5]].map((p) => ({ p: p as [number, number] }));
  const xs = newHole({ kind: 'extrude', outline: u, height: 1 }).map((q) => q.p[0]);
  expect(Math.min(...xs) > 0.1 || Math.max(...xs) < -0.1).toBe(true);
});

describe('Rohr und Übergang', () => {
  it('nächster Pfadpunkt', () => {
    expect(nextTubePoint([[0, 0, 0], [0, 1, 0]], false)).toEqual([0, 2, 0]);
    expect(nextTubePoint([[0, 0, 0], [0, 1, 0], [2, 0, 0]], true)).toEqual([1, 0, 0]);
  });
  it('nächster Querschnitt und Formwechsel', () => {
    const a: LoftSection = { at: [0, 0, 0], shape: 'rect', size: [1, 2], corner: 0.1 };
    const b: LoftSection = { at: [0, 0.5, 0], shape: 'circle', size: [1, 1] };
    expect(nextLoftSection([a, b]).at).toEqual([0, 1, 0]);
    expect(convertSection(a, 'circle')).toEqual({ at: [0, 0, 0], shape: 'circle', size: [1, 2] });
    const pts = convertSection(a, 'points');
    expect(pts.points).toHaveLength(4);
    expect(pts.size).toBeUndefined();
    expect(convertSection(pts, 'rect')).toEqual({ at: [0, 0, 0], shape: 'rect', size: [1, 2] });
  });
});
