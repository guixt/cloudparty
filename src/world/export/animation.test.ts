import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Quaternion } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import { MotionRecorder, buildAnimationGroup, cameraPath, keyFrames } from './animation';

describe('Bewegungen für Blender', () => {
  it('eine Gerade braucht zwei Schlüssel, ein Knick drei, eine Schwingung bleibt genau genug', () => {
    expect(keyFrames({ width: 1, data: [0, 1, 2, 3, 4] }, 0.01)).toEqual([0, 4]);
    expect(keyFrames({ width: 1, data: [0, 1, 2, 1, 0] }, 0.01)).toEqual([0, 2, 4]);
    const data = Array.from({ length: 121 }, (_, i) => Math.sin(i / 10));
    const keys = keyFrames({ width: 1, data }, 0.01);
    expect(keys.length).toBeLessThan(60);
    for (let k = 1; k < keys.length; k++) for (let i = keys[k - 1]; i <= keys[k]; i++) {
      const t = (i - keys[k - 1]) / (keys[k] - keys[k - 1]);
      expect(Math.abs(data[keys[k - 1]] * (1 - t) + data[keys[k]] * t - data[i])).toBeLessThanOrEqual(0.01);
    }
  });
  it('merkt sich nur, was sich ändert, und füllt den Anfang auf', () => {
    const scene = new Scene(new NullEngine());
    const [a, b] = [new TransformNode('a', scene), new TransformNode('b', scene)];
    b.rotationQuaternion = new Quaternion(0, 0.5123, 0, 0.8588); // gerundet, Länge nicht genau 1
    const nodes = new Map([['a', a], ['b', b]]);
    const rec = new MotionRecorder(nodes);
    for (let i = 0; i < 5; i++) {
      if (i >= 2) a.position.x = i;
      if (i === 4) a.rotationQuaternion = new Quaternion(0, 0, 0, -1);
      rec.sample();
    }
    expect([...rec.tracks.keys()]).toEqual(['a']);
    expect(rec.tracks.get('a')?.position?.data.filter((_, i) => i % 3 === 0)).toEqual([0, 0, 2, 3, 4]);
    expect(rec.tracks.get('a')?.rotation).toBeUndefined();
    const group = buildAnimationGroup(scene, rec.tracks, nodes, 30, () => undefined);
    expect(group.targetedAnimations.map((t) => t.animation.getKeys().map((k) => k.frame))).toEqual([[0, 1, 2, 4]]);
    expect(a.position.x).toBe(0);
  });
  it('Kamerafahrt in Blender-Koordinaten', () => {
    const c = cameraPath({ id: 'f', name: 'F', curve: 'soft', stops: [{ pos: [1, 2, 3], target: [0, 0, 0], fov: 50, seconds: 0, hold: 0 }, { pos: [5, 2, 3], target: [0, 0, 0], fov: 50, seconds: 2, hold: 0 }] } as never, 25)!;
    expect(c.frames).toHaveLength(51);
    expect(c.frames[0]).toEqual([-1, -3, 2, 0, 0, 0, 50]);
    expect(c.frames[50].slice(0, 3)).toEqual([-5, -3, 2]);
  });
});
