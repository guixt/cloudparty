import { afterEach, describe, expect, it } from 'vitest';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { PointLight } from '@babylonjs/core/Lights/pointLight';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import type { GameContext } from '../../core/context';
import { MAX_LIGHTS_PER_MATERIAL, installPointLightSupport, lightLimitFor, stepWeights } from './pointLights';

describe('lightLimitFor', () => {
  it('lässt neben den Lichtern Platz für Szene, Mesh und Material', () => {
    expect(lightLimitFor(14)).toBe(10);
    expect(lightLimitFor(12)).toBe(8);
    expect(lightLimitFor(null)).toBe(8);
    expect(lightLimitFor(200)).toBe(MAX_LIGHTS_PER_MATERIAL);
  });
});

describe('stepWeights', () => {
  const at = (x: number, weights: number[]) => [0, 4, 10, 16, 22].map((l, i) => ({ distance: Math.abs(l - x), wanted: true, weight: weights[i] }));
  it('blendet beim Wechsel ohne Sprung über und hält die Höchstzahl ein', () => {
    let w = stepWeights(at(0, [0, 0, 0, 0, 0]), 2, Infinity);
    expect(w).toEqual([1, 1, 0, 0, 0]);
    for (let x = 0; x <= 22; x += 0.05) {
      const next = stepWeights(at(x, w), 2, 0.1);
      expect(next.filter((v) => v > 0).length).toBeLessThanOrEqual(2);
      expect(Math.max(...next.map((v, i) => Math.abs(v - w[i])))).toBeLessThanOrEqual(0.1 + 1e-9);
      w = next;
    }
    expect(w).toEqual([0, 0, 0, 1, 1]);
  });
  it('lässt gleich weit entfernte Lichter ruhig leuchten und Ausgeschaltetes sofort dunkel', () => {
    const same = [1, 0, 1].map((weight) => ({ distance: 5, wanted: true, weight }));
    expect(stepWeights(same, 2, 0.1)).toEqual([1, 0, 1]);
    expect(stepWeights([{ distance: 1, wanted: false, weight: 1 }], 2, 0.1)).toEqual([0]);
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
    expect(lights[20].getScaledIntensity()).toBe(1);
    off();
  });
  it('kennt die Lage ausgeschalteter Lichter an einem Elternknoten', () => {
    engine = new NullEngine();
    const scene = new Scene(engine);
    const camera = new FreeCamera('spiel', new Vector3(0, 0, 0), scene);
    scene.activeCamera = camera;
    const ctx = { scene, store: { getState: () => ({ entities: {} }) }, quality: { features: () => ({ maxPointLights: 1 }) } } as unknown as GameContext;
    const off = installPointLightSupport(ctx);
    const lights = [30, 20, 2].map((x) => {
      const node = new TransformNode('n', scene);
      node.position.x = x;
      const l = new PointLight(`l${x}`, new Vector3(0, 0, 0), scene);
      l.parent = node;
      l.metadata = { cpMainLight: true };
      return l;
    });
    scene.render();
    scene.render();
    expect(lights.map((l) => l.isEnabled())).toEqual([false, false, true]);
    camera.position.x = 31;
    scene.render();
    scene.render();
    expect(lights.map((l) => l.isEnabled())).toEqual([true, false, false]);
    off();
  });
});
