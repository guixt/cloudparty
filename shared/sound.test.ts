import { describe, expect, it } from 'vitest';
import { buildWalk, motionValue, normalizeMotion, normalizeSound, soundGain, soundPosition } from './sound';

describe('Klang', () => {
  it('begrenzt Werte und nimmt nur Tondateien oder Webadressen', () => {
    expect(normalizeSound(undefined)).toEqual({ url: '', volume: 0.8, range: 60, loop: true, playing: true, duration: 0 });
    expect(normalizeSound({ url: 'javascript:alert(1)', volume: 9, range: -1, loop: false, playing: false })).toMatchObject({ url: '', volume: 1, range: 1, loop: false, playing: false });
    expect(normalizeSound({ url: 'data:text/html,x' }).url).toBe('');
    expect(normalizeSound({ url: 'data:audio/mpeg;base64,AA' }).url).not.toBe('');
  });
  it('wird mit dem Abstand leiser und verstummt an der Reichweite', () => {
    expect([soundGain(0, 40), soundGain(10, 40), soundGain(40, 40)]).toEqual([1, 1, 0]);
    expect(soundGain(20, 40)).toBeGreaterThan(soundGain(30, 40));
  });
  it('läuft in Runden oder hört auf', () => {
    expect(soundPosition(25, 10, true)).toBe(5);
    expect(soundPosition(25, 10, false)).toBeNull();
    expect(soundPosition(-1, 10, true)).toBeNull();
    expect(soundPosition(25, 0, true)).toBe(25);
  });
});

describe('Bewegung im Takt', () => {
  it('verwirft Bewegungen ohne Wirkung und unbrauchbare Angaben', () => {
    for (const raw of [null, 5, {}, { axis: [0, 0, 0], angle: 20 }, { axis: [0, 1, 0] }, { slide: [0, 0, 0] }, { slide: [1, 'a', 0] }]) expect(normalizeMotion(raw)).toBeNull();
    expect(normalizeMotion({ slide: [0, 0.1, 0], period: 0, active: [[3, 1], [1, 2]] })).toMatchObject({ period: 0.05, active: [[1, 2]] });
  });
  it('schwingt nur in den Abschnitten und ohne Sprung an den Rändern', () => {
    const m = normalizeMotion({ slide: [0, 1, 0], period: 1, active: [[2, 6]] })!;
    expect([motionValue(m, 1), motionValue(m, 7), motionValue(m, null)]).toEqual([0, 0, 0]);
    expect(motionValue(m, 3.25)).toBeCloseTo(1);
    let last = 0;
    for (let t = 0; t < 8; t += 0.01) {
      const v = motionValue(m, t);
      expect(Math.abs(v - last)).toBeLessThan(0.1);
      last = v;
    }
  });
  it('schlägt genau zu den Zeitpunkten aus', () => {
    const m = normalizeMotion({ axis: [1, 0, 0], angle: 30, hits: [4, 2] })!;
    expect([motionValue(m, 2), motionValue(m, 4), motionValue(m, 3)]).toEqual([1, 1, 0]);
    expect(motionValue(m, 1.92)).toBeGreaterThan(0);
  });
});

describe('Rundweg', () => {
  it('läuft gleichmäßig, geschlossen und ohne Sprung in Ort und Richtung', () => {
    const path = Array.from({ length: 16 }, (_, i) => [10 * Math.sin((i * Math.PI) / 8), 0, 10 * Math.cos((i * Math.PI) / 8)] as [number, number, number]);
    const w = buildWalk(path);
    expect(w.length).toBeCloseTo(2 * Math.PI * 10, 0);
    expect(w.at(0).pos).toEqual(path[0]);
    expect(w.at(0).yaw).toBeCloseTo(90);
    for (let s = 0; s < 2 * w.length; s += 0.25) {
      const [a, b] = [w.at(s), w.at(s + 0.25)];
      expect(Math.hypot(b.pos[0] - a.pos[0], b.pos[2] - a.pos[2])).toBeCloseTo(0.25, 1);
      const turn = ((b.yaw - a.yaw + 540) % 360) - 180;
      expect(turn).toBeGreaterThan(0);
      expect(turn).toBeLessThan(4);
    }
  });
  it('nimmt Wege ab drei Punkten und Drehungen auch ohne Winkel', () => {
    expect(normalizeMotion({ path: [[0, 0, 0], [1, 0, 0]] })).toBeNull();
    expect(normalizeMotion({ path: [[0, 0, 0], [1, 0, 0], [0, 0, 1]], speed: 2 })).toMatchObject({ speed: 2 });
    expect(normalizeMotion({ axis: [0, 1, 0], spin: 30 })).toMatchObject({ spin: 30 });
  });
});
