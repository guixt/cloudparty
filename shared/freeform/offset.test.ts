import { describe, expect, it } from 'vitest';
import { arcBetween } from './path';
import { compactPath, offsetPath, OffsetError } from './offset';

describe('offsetPath', () => {
  it('verschiebt eine Gerade nach links (+z bei Richtung +x)', () => {
    const r = offsetPath([{ p: [0, 0] }, { p: [10, 0] }], 1.5);
    expect(r.map((q) => q.p)).toEqual([[0, 1.5], [10, 1.5]]);
    expect(offsetPath([{ p: [0, 0] }, { p: [10, 0] }], -2).map((q) => q.p)).toEqual([[0, -2], [10, -2]]);
  });

  it('versetzt Bögen konzentrisch (Radius ± Versatz, bulge passt sich an)', () => {
    // Halbkreis nach links: Mitte (3,0), Radius 3, Scheitel (3,3)
    const arc = [{ p: [0, 0] as [number, number], bulge: 3 }, { p: [6, 0] as [number, number] }];
    const outer = offsetPath(arc, 1);
    expect(outer[0].p[0]).toBeCloseTo(-1, 6);
    expect(outer[1].p[0]).toBeCloseTo(7, 6);
    expect(outer[0].bulge).toBeCloseTo(4, 6);
    const info = arcBetween(outer[0].p, outer[1].p, outer[0].bulge!);
    expect(info.radius).toBeCloseTo(4, 6);
    expect(info.center[0]).toBeCloseTo(3, 6);
    const inner = offsetPath(arc, -1);
    expect(inner[0].p[0]).toBeCloseTo(1, 6);
    expect(inner[0].bulge).toBeCloseTo(2, 6);
    expect(() => offsetPath(arc, -3.5)).toThrow(OffsetError);
  });

  it('setzt an Außenecken eine Gehrung und kürzt Innenecken', () => {
    // L-Form: nach +x, dann Linksknick nach +z
    const L = [{ p: [0, 0] as [number, number] }, { p: [10, 0] as [number, number] }, { p: [10, 10] as [number, number] }];
    const right = offsetPath(L, -1); // Außenseite
    expect(right.map((q) => q.p)).toEqual([[0, -1], [11, -1], [11, 10]]);
    const left = offsetPath(L, 1); // Innenseite
    expect(left.map((q) => q.p)).toEqual([[0, 1], [9, 1], [9, 10]]);
  });

  it('kürzt Bogen und Gerade an einer Innenecke auf ihren Schnittpunkt', () => {
    // Bogen (−4,4) → (4,4) nach links (Mitte (0,1), Radius 5), dann Gerade nach (6,8): Linksknick, links = innen
    const r = offsetPath([{ p: [-4, 4], bulge: 2 }, { p: [4, 4] }, { p: [6, 8] }], 2);
    expect(r).toHaveLength(3);
    const X = r[1].p;
    expect(Math.hypot(X[0], X[1] - 1)).toBeCloseTo(7, 6); // auf dem versetzten Kreis
    // auf der versetzten Geraden: Abstand 2 links von (4,4)→(6,8)
    const d = ((X[0] - 4) * -4 + (X[1] - 4) * 2) / Math.hypot(4, 2);
    expect(d).toBeCloseTo(2, 6);
    // gekürzter Bogen endet auf dem Kreis zwischen Anfang und Scheitel-Ende: bulge kleiner als 2,8
    expect(r[0].bulge!).toBeGreaterThan(0);
    expect(r[0].bulge!).toBeLessThan(2.8);
    const info = arcBetween(r[0].p, X, r[0].bulge!);
    expect(info.radius).toBeCloseTo(7, 5);
    expect(info.center[0]).toBeCloseTo(0, 5);
    expect(info.center[1]).toBeCloseTo(1, 5);
  });

  it('schneidet sehr spitze Ecken ab', () => {
    // Spitzkehre: fast zurück
    const r = offsetPath([{ p: [0, 0] }, { p: [10, 0] }, { p: [0, 1] }], -1);
    expect(r).toHaveLength(4); // Anfang, zwei Schnittpunkte der abgeschnittenen Spitze, Ende
    // nichts ragt weiter als Versatz + Gehrungsgrenze über die Spitze hinaus
    for (const q of r) expect(q.p[0]).toBeLessThan(12.1);
  });

  it('versetzt geschlossene Pfade (Quadrat außen größer)', () => {
    const sq = [{ p: [0, 0] }, { p: [4, 0] }, { p: [4, 4] }, { p: [0, 4] }] as Array<{ p: [number, number] }>;
    const out = offsetPath(sq, -1, true); // gegen den Uhrzeigersinn (links innen) → rechts = außen
    expect(compactPath(out)).toEqual([[-1, -1], [5, -1], [5, 5], [-1, 5]]);
    const inn = offsetPath(sq, 1, true);
    expect(compactPath(inn)).toEqual([[1, 1], [3, 1], [3, 3], [1, 3]]);
  });

  it('kompakte Ausgabe mit 2 Nachkommastellen', () => {
    expect(compactPath([{ p: [1.23456, -0.001], bulge: 0.5555 }, { p: [2, 3] }])).toEqual([{ p: [1.23, 0], bulge: 0.56 }, [2, 3]]);
  });
});
