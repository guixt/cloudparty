import { afterEach, describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import type { GameContext } from '../../core/context';
import { MAX_LIGHTS_PER_MATERIAL, installPointLightSupport, lightLimitFor } from './pointLights';

describe('lightLimitFor', () => {
  it('lässt neben den Lichtern Platz für Szene, Mesh und Material', () => {
    expect(lightLimitFor(14)).toBe(10);
    expect(lightLimitFor(12)).toBe(8);
    expect(lightLimitFor(null)).toBe(8);
    expect(lightLimitFor(200)).toBe(MAX_LIGHTS_PER_MATERIAL);
  });
});

describe('installPointLightSupport', () => {
  let engine: NullEngine;
  afterEach(() => engine.dispose());

  it('begrenzt neue Lichter schon im ersten Bild und wählt je Kamera die nächsten', async () => {
    engine = new NullEngine();
    const scene = new Scene(engine);
    const game = new FreeCamera('spiel', new Vector3(0, 0, 0), scene);
    const far = new FreeCamera('aufnahme', new Vector3(100, 0, 0), scene);
    scene.activeCamera = game;
    const ctx = { scene, store: { getState: () => ({ entities: {} }) }, quality: { features: () => ({ maxPointLights: 16 }) } } as unknown as GameContext;
    const off = installPointLightSupport(ctx);
    const mat = new PBRMaterial('m', scene);
    await new Promise((r) => setTimeout(r, 20)); // Babylon meldet neue Materialien über einen Zeitgeber
    expect(mat.maxSimultaneousLights).toBe(8);
    const lights = Array.from({ length: 21 }, (_, i) => {
      const l = new PointLight(`l${i}`, new Vector3(i * 5, 0, 0), scene);
      l.metadata = { cpMainLight: true };
      return l;
    });
    const on = () => lights.flatMap((l, i) => (l.isEnabled() ? [i] : []));
    scene.render();
    expect(on()).toEqual([0, 1, 2, 3, 4, 5]);
    scene.activeCamera = far;
    scene.render();
    expect(on()).toEqual([15, 16, 17, 18, 19, 20]);
    off();
  });
});
