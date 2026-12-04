import { describe, expect, it } from 'vitest';
import type { EntitySpec, Quat, Vec3 } from '../../../shared/types';
import { buildBlenderReturnScript } from './blenderScript';
import { babylonToBlenderPos, babylonToBlenderRot, blenderToBabylonPos, blenderToBabylonRot, diffBlenderReturn, parseBlenderReturn, swapScale } from './blenderImport';

const ent = (id: string, extra: Partial<EntitySpec> = {}): EntitySpec => ({ id, ref: 'EntitySpec.box', transform: { pos: [1, 2, 3], rot: [0, 0, 0, 1], scale: [1, 1, 1] }, ...extra });

/** Dreht einen Vektor mit Quaternion [x,y,z,w] (Standardformel). */
function rotate(q: Quat, v: Vec3): Vec3 {
  const [x, y, z, w] = q;
  const t = [2 * (y * v[2] - z * v[1]), 2 * (z * v[0] - x * v[2]), 2 * (x * v[1] - y * v[0])];
  return [v[0] + w * t[0]! + (y * t[2]! - z * t[1]!), v[1] + w * t[1]! + (z * t[0]! - x * t[2]!), v[2] + w * t[2]! + (x * t[1]! - y * t[0]!)];
}
/** Blender → Babylon für Vektoren. */
const M = (b: Vec3): Vec3 => [-b[0], b[2], -b[1]];

const quats: Quat[] = ([[0, 0, 0, 1], [0.5, 0.5, 0.5, 0.5], [0.1, 0.7, -0.3, 0.6], [0, 1, 0, 0]] as Quat[]).map((q) => {
  const l = Math.hypot(...q);
  return q.map((c) => c / l) as Quat;
});

describe('Rundlauf Babylon → Blender → Babylon', () => {
  it('Position, Rotation und Skalierung kommen unverändert zurück', () => {
    for (const q of quats) {
      const back = blenderToBabylonRot(babylonToBlenderRot(q));
      const dot = Math.abs(q[0] * back[0] + q[1] * back[1] + q[2] * back[2] + q[3] * back[3]);
      expect(dot).toBeCloseTo(1, 10);
    }
    expect(blenderToBabylonPos(babylonToBlenderPos([1, 2, 3]))).toEqual([1, 2, 3]);
    expect(swapScale(swapScale([1, 2, 3]))).toEqual([1, 2, 3]);
  });
  it('Die Blender-Rotation dreht Vektoren wie die Babylon-Rotation (Basiswechsel)', () => {
    const vBabylon: Vec3 = [0.3, -1.2, 2];
    const vBlender: Vec3 = [-vBabylon[0], -vBabylon[2], vBabylon[1]];
    for (const q of quats) {
      const qBlender = babylonToBlenderRot(q);
      const viaBlender = M(rotate([qBlender[1], qBlender[2], qBlender[3], qBlender[0]], vBlender));
      const direct = rotate(q, vBabylon);
      direct.forEach((c, i) => expect(viaBlender[i]!).toBeCloseTo(c, 9));
    }
  });
});

describe('Diff', () => {
  it('meldet nur Änderungen und unbekannte ids', () => {
    const entities = { a: ent('a'), b: ent('b', { material: { color: '#ff0000' } }) };
    const same = { pos: babylonToBlenderPos([1, 2, 3]), rot: [1, 0, 0, 0] as [number, number, number, number], scale: [1, 1, 1] as Vec3 };
    const items = [
      { cp_id: 'a', ...same },
      { cp_id: 'b', ...same, pos: babylonToBlenderPos([5, 2, 3]), color: '#00ff00' },
      { cp_id: 'zzz', ...same },
    ];
    const d = diffBlenderReturn(entities, items);
    expect(d.unchanged).toBe(1);
    expect(d.unknown).toEqual(['zzz']);
    expect(d.changes).toEqual([{ id: 'b', pos: [5, 2, 3], color: '#00ff00' }]);
  });
  it('lehnt fremdes JSON ab', () => {
    expect(() => parseBlenderReturn('{"x":1}')).toThrow();
    expect(() => parseBlenderReturn('kaputt')).toThrow();
    expect(parseBlenderReturn('{"cloudparty_return":1,"objects":[{"cp_id":"a","pos":[0,0,0],"rot":[1,0,0,0],"scale":[1,1,1]},{"bad":1}]}')).toHaveLength(1);
  });
});

describe('Rückgabe-Skript', () => {
  it('hat die erwartete Struktur', () => {
    const s = buildBlenderReturnScript({ jsonFile: 'welt-rueckgabe.json' });
    expect(s).toContain('"welt-rueckgabe.json"');
    expect(s).toContain('cp_id');
    expect(s).toContain('matrix_world.decompose()');
    expect(s).toContain('cloudparty_return');
    expect(s.trim().endsWith('main()')).toBe(true);
  });
});
