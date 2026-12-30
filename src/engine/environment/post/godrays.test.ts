import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import '@babylonjs/core/Culling/ray';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import { ShaderStore } from '@babylonjs/core/Engines/shaderStore';
import { createGodRays } from './godrays';
import { FULL_TRANSIENT_CAMERA_PREFIX, TRANSIENT_CAMERA_PREFIX } from './transient';

const raysOf = (camera: Camera) => camera._postProcesses.filter((p) => p?.name === 'env.godrays').length;

function setup() {
  const scene = new Scene(new NullEngine());
  const sun = new Vector3(0, 0.5, 1).normalize();
  /** Kamera im Ursprung mit Blick zur Sonne (oder von ihr weg). */
  const cam = (name: string, away = false) => {
    const c = new ArcRotateCamera(name, 0, 1, 5, Vector3.Zero(), scene);
    c.setPosition(sun.scale(away ? 5 : -5));
    c.computeWorldMatrix();
    return c;
  };
  const rays = createGodRays(scene, () => [], () => {});
  rays.setSun(sun);
  rays.setEnabled(true);
  const draw = (c: Camera) => {
    scene.activeCamera = c;
    rays.update();
  };
  return { rays, cam, draw };
}

describe('Sonnenstrahlen in Aufnahmen', () => {
  it('die Aufhellung wächst mit der Stärke, statt beim Zuschalten zu springen', () => {
    const shader = ShaderStore.ShadersStore.volumetricLightScatteringPixelShader;
    expect(shader).not.toContain('1.5-0.4'); // schlägt an, wenn Babylon den Shader ändert
    expect(shader).toContain('realColor*(1.0+0.1*min(1.0,exposure/0.32))');
  });
  it('die Voll-Aufnahmekamera bekommt eine eigene Instanz, die der Spielkamera bleibt', () => {
    const t = setup();
    const main = t.cam('main');
    const look = t.cam(`${FULL_TRANSIENT_CAMERA_PREFIX}look`);
    const bare = t.cam(`${TRANSIENT_CAMERA_PREFIX}look`);
    t.draw(main);
    expect([raysOf(main), raysOf(look)]).toEqual([1, 0]);
    const own = main._postProcesses.find((p) => p?.name === 'env.godrays');
    t.draw(look);
    t.draw(bare);
    t.draw(main);
    expect([raysOf(main), raysOf(look), raysOf(bare)]).toEqual([1, 1, 0]);
    expect(main._postProcesses).toContain(own); // nicht umgehängt
    // Render-Ziel hängt an der Aufnahmekamera: im Spiel wird es nicht gezeichnet.
    expect(look.customRenderTargets).toHaveLength(1);
    // Umbau der Nachbearbeitung (restack): beide entstehen beim nächsten Bild neu.
    t.rays.setEnabled(false);
    expect([raysOf(main), raysOf(look)]).toEqual([0, 0]);
    expect(look.customRenderTargets).toHaveLength(0);
    t.rays.setEnabled(true);
    t.draw(look);
    t.draw(main);
    expect([raysOf(main), raysOf(look)]).toEqual([1, 1]);
    t.rays.dispose();
  });

  it('Aufnahme mit der Sonne im Rücken: keine Strahlen, die Spielkamera behält Effekt und Scheibe', () => {
    const t = setup();
    const main = t.cam('main');
    const look = t.cam(`${FULL_TRANSIENT_CAMERA_PREFIX}look`, true);
    t.draw(main);
    t.draw(look);
    expect(raysOf(look)).toBe(0);
    expect(t.rays.disc?.isEnabled()).toBe(false);
    t.draw(main);
    expect(raysOf(main)).toBe(1);
    expect(t.rays.disc?.isEnabled()).toBe(true);
  });
});
