import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import type { Camera } from '@babylonjs/core/Cameras/camera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import { createPostProcessing } from '../post';
import { createCustomEffects } from './customEffects';
import { NEUTRAL_LOOK } from './looks';
import { TRANSIENT_CAMERA_PREFIX, isTransientCamera } from './transient';

const names = (camera: Camera) => camera._postProcesses.filter((p) => !!p).map((p) => p!.name);
const makeCam = (scene: Scene, name: string) => new ArcRotateCamera(name, 0, 1, 5, Vector3.Zero(), scene);

describe('kurzlebige Kameras (KI-Screenshot)', () => {
  it('werden am Namen erkannt', () => {
    const scene = new Scene(new NullEngine());
    expect(isTransientCamera(makeCam(scene, `${TRANSIENT_CAMERA_PREFIX}look`))).toBe(true);
    expect(isTransientCamera(makeCam(scene, 'avatar.camera'))).toBe(false);
  });

  it('Look-Effekte hängen nicht an kurzlebigen Kameras', () => {
    const scene = new Scene(new NullEngine());
    const main = makeCam(scene, 'main');
    const custom = createCustomEffects(scene, () => false);
    custom.set('retro', 0.8);
    expect(names(main)).toContain('env.retro');
    const look = makeCam(scene, `${TRANSIENT_CAMERA_PREFIX}look`);
    expect(names(look)).not.toContain('env.retro');
    custom.rebuild();
    expect(names(look)).not.toContain('env.retro');
    expect(names(main)).toContain('env.retro');
  });

  it('nach einem Screenshot steht der Look-Effekt der Spielkamera wieder am Ende der Kette', () => {
    const scene = new Scene(new NullEngine());
    const main = makeCam(scene, 'main');
    scene.activeCamera = main;
    const post = createPostProcessing(scene);
    post.setLook({ ...NEUTRAL_LOOK, shader: 'retro', shaderAmount: 0.8 }, true);
    const before = names(main);
    expect(before.at(-1)).toBe('env.retro');
    // Screenshot: Kamera anlegen und wieder entsorgen (wie capture.ts)
    const look = makeCam(scene, `${TRANSIENT_CAMERA_PREFIX}look`);
    expect(names(main).at(-1)).toBe('env.retro');
    look.dispose();
    expect(names(main).at(-1)).toBe('env.retro');
    expect(names(main).filter((n) => n === 'env.retro')).toHaveLength(1);
    post.dispose();
  });
});
