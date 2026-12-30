import { describe, expect, it } from 'vitest';
import { TOUR_LIMITS, buildTrack, comfortableSeconds, distance, normalizeStop, normalizeTours, orbitStops, paceIssues, sampleTrack, type TourPose, type TourStop } from './tour';
import type { Vec3 } from './types';

const stop = (pos: Vec3, more: Partial<TourStop> = {}): TourStop => ({ pos, target: [pos[0], pos[1], pos[2] + 10], fov: 60, seconds: 2, hold: 0, ...more });
const at = (stops: TourStop[], t: number, curve: 'soft' | 'tight' = 'soft') => sampleTrack(buildTrack({ stops, curve }), t) as TourPose;

describe('Kamerafahrt', () => {
  it('trifft jede Station zur Ankunftszeit, Haltezeiten zählen mit', () => {
    const stops = [stop([0, 1, 0], { hold: 1 }), stop([4, 1, 0], { hold: 2 }), stop([4, 1, 6], { seconds: 3 })];
    const track = buildTrack({ stops, curve: 'soft' });
    expect(track.arrivals).toEqual([0, 3, 8]);
    expect(track.duration).toBe(8);
    stops.forEach((s, i) => expect(distance((sampleTrack(track, track.arrivals[i]) as TourPose).pos, s.pos)).toBeLessThan(1e-9));
    expect(at(stops, 4).pos).toEqual([4, 1, 0]);
  });

  it('springt bei einem Schnitt und zählt dafür keine Fahrzeit', () => {
    const stops = [stop([0, 1, 0]), stop([2, 1, 0]), stop([50, 1, 0], { cut: true }), stop([52, 1, 0])];
    expect(buildTrack({ stops, curve: 'soft' }).duration).toBe(4);
    expect(at(stops, 1.99).pos[0]).toBeLessThan(2.01);
    expect(at(stops, 2)).toMatchObject({ pos: [50, 1, 0], shot: 1, stop: 2 });
  });

  it('fährt ohne Ruck: Geschwindigkeit ist an Stationen stetig, an Anfang und Ende null', () => {
    const stops = [stop([0, 1, 0]), stop([4, 1, 2], { seconds: 1 }), stop([6, 1, 8], { seconds: 4 })];
    const e = 1e-4;
    const speed = (t: number) => at(stops, t + e).pos.map((v, i) => (v - at(stops, t).pos[i]) / e);
    speed(1 - e).forEach((v, i) => expect(v).toBeCloseTo(speed(1)[i], 1));
    expect(Math.hypot(...speed(0))).toBeLessThan(0.02);
    expect(Math.hypot(...speed(5 - e))).toBeLessThan(0.02);
  });

  it('tight verlässt den Kasten zwischen zwei Stationen nie, soft darf ausholen', () => {
    const stops = [stop([0, 1, 0]), stop([5, 1, 0]), stop([5, 1, 5]), stop([0, 1, 5])];
    const maxX = (curve: 'soft' | 'tight') => Math.max(...Array.from({ length: 121 }, (_, i) => at(stops, i / 20, curve).pos[0]));
    expect(maxX('tight')).toBeLessThanOrEqual(5 + 1e-9);
    expect(maxX('soft')).toBeGreaterThan(5.1);
  });

  it('Rundflug hält Abstand und Blick auf das Ziel und schließt den Kreis', () => {
    const stops = orbitStops({ center: [3, 2, 1], size: 5, radius: 12, height: 4, seconds: 20 });
    const track = buildTrack({ stops, curve: 'soft' });
    expect(track.duration).toBeCloseTo(20, 1);
    expect(distance(stops[0].pos, stops[stops.length - 1].pos)).toBeLessThan(0.01);
    for (let t = 0; t <= track.duration; t += 0.25) {
      const p = sampleTrack(track, t) as TourPose;
      expect(Math.abs(Math.hypot(p.pos[0] - 3, p.pos[2] - 1) - 12)).toBeLessThan(0.35);
      expect(distance(p.target, [3, 2, 1])).toBeLessThan(1e-6);
    }
    expect(paceIssues(track)).toEqual([]);
  });

  it('meldet zu schnelle Schwenks und Fahrten; berechnete Zeiten sind ruhig genug', () => {
    const a = stop([0, 1, 0]);
    const b = stop([30, 1, 0], { target: [30, 1, -10], seconds: 1 });
    expect(paceIssues(buildTrack({ stops: [a, b], curve: 'soft' })).map((i) => i.kind).sort()).toEqual(['speed', 'turn']);
    const seconds = comfortableSeconds(a, b, 4);
    expect(paceIssues(buildTrack({ stops: [a, { ...b, seconds }], curve: 'soft' })).filter((i) => i.kind === 'speed')).toEqual([]);
  });

  it('dreht gleichmäßig, wenn das Blickziel an der Kamera vorbeiwandert', () => {
    const stops = [stop([0, 1, 0], { target: [0, 1, -5] }), stop([0.4, 1, 0], { target: [0.2, 1, 6], seconds: 6 })];
    const track = buildTrack({ stops, curve: 'soft' });
    expect(paceIssues(track)).toEqual([]);
    expect(distance((sampleTrack(track, 6) as TourPose).target, [0.2, 1, 6])).toBeLessThan(1e-6);
  });

  it('bereinigt fremde Daten', () => {
    expect(normalizeStop({ pos: [0, 0, 0], target: [0, 0, 0] })).toBeNull();
    expect(normalizeStop({ pos: [0, NaN, 0], target: [1, 0, 0] })).toBeNull();
    expect(normalizeStop({ pos: [9999, 0, 0], target: [1, 0, 0], fov: 500, hold: -3 })).toMatchObject({ pos: [TOUR_LIMITS.maxCoordinate, 0, 0], fov: TOUR_LIMITS.fov.max, hold: 0 });
    expect(normalizeTours({ tours: [{ id: 'a', stops: [{}] }, { id: 'a' }, { id: 'nicht ok' }, null] })).toEqual([{ id: 'a', name: 'a', curve: 'soft', stops: [] }]);
    expect(normalizeTours('x')).toEqual([]);
  });
});
