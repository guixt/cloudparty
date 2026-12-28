import { describe, expect, it } from 'vitest';
import { luminance, neutralizeAmbient } from './ibl/logic';
import { shadowBiasFor } from './post/looks';

describe('Umgebungslicht und Schatten', () => {
  it('nimmt dem Himmelslicht die Farbe, nicht die Helligkeit; nachts bleibt es blauer', () => {
    const sky: [number, number, number] = [0.05, 0.28, 0.8];
    const day = neutralizeAmbient(sky, 0);
    const night = neutralizeAmbient(sky, 1);
    expect(luminance(day)).toBeCloseTo(luminance(sky), 5);
    expect(day[2] - day[0]).toBeLessThan((sky[2] - sky[0]) * 0.3);
    expect(night[2] - night[0]).toBeGreaterThan((sky[2] - sky[0]) * 0.7);
  });
  it('gröbere Schattenkarte bekommt mehr Versatz, in Grenzen', () => {
    expect(shadowBiasFor(2048)).toBeCloseTo(0.0012);
    expect(shadowBiasFor(1024)).toBeCloseTo(0.0024);
    expect(shadowBiasFor(4096)).toBe(0.0008);
    expect(shadowBiasFor(256)).toBe(0.0024);
  });
});
