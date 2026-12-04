import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it, vi } from 'vitest';
import { FREEFORM_REF } from '../../../shared/freeform';
import type { EntitySpec } from '../../../shared/types';
import type { GameContext } from '../../core/context';
import { disposeNode } from './index';
import { getPrefab } from './prefabs';

const entity = (state: unknown, extra: Partial<EntitySpec> = {}): EntitySpec => ({
  id: 'ff1', ref: FREEFORM_REF, name: 'Bogen', state: state as Record<string, unknown>,
  transform: { pos: [0, 0, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1] }, ...extra,
});
const sweep = (h = 2.4) => ({ kind: 'sweep', path: [{ p: [0, 0], bulge: 1 }, { p: [4, 0] }], height: h, thickness: 0.2 });

function setup() {
  const scene = new Scene(new NullEngine());
  const ctx = { scene } as unknown as GameContext;
  const build = (e: EntitySpec) => {
    const root = new TransformNode(`entity.${e.id}`, scene);
    getPrefab(FREEFORM_REF)!.build(ctx, e, root);
    return root;
  };
  return { scene, build };
}

describe('Freiform-Prefab', () => {
  it('ist registriert und baut ein Netz mit Material', () => {
    const def = getPrefab(FREEFORM_REF)!;
    expect(def.label).toBe('Freiform');
    expect(def.groundOffset).toBe(0);
    const { build } = setup();
    const root = build(entity(sweep(), { material: { color: '#ff0000', uvScale: 2 } }));
    const meshes = root.getChildMeshes(false);
    expect(meshes).toHaveLength(1);
    expect(meshes[0].getTotalVertices()).toBeGreaterThan(0);
    expect(meshes[0].material).toBeTruthy();
    expect(meshes[0].material!.backFaceCulling).toBe(false);
  });

  it('Standard-State des Prefabs ist baubar', () => {
    const { build } = setup();
    const root = build(entity(getPrefab(FREEFORM_REF)!.defaults.state));
    expect(root.getChildMeshes(false)[0].getTotalVertices()).toBeGreaterThan(0);
  });

  it('kaputter State ergibt Platzhalter ohne Wurf', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const { build } = setup();
    for (const bad of [undefined, null, 5, { kind: 'quark' }]) {
      const root = build(entity(bad));
      const meshes = root.getChildMeshes(false);
      expect(meshes).toHaveLength(1);
      expect(meshes[0].getTotalVertices()).toBeGreaterThan(0);
    }
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  it('wiederholter Neubau leckt keine Meshes oder Materialien', () => {
    const { scene, build } = setup();
    let root = build(entity(sweep(1)));
    const meshes = scene.meshes.length;
    const mats = scene.materials.length;
    for (let i = 0; i < 20; i++) {
      disposeNode(root);
      root = build(entity(sweep(1 + i * 0.1)));
      expect(scene.meshes.length).toBe(meshes);
      expect(scene.materials.length).toBe(mats);
    }
  });
});

describe('Freiform: Umlaufrichtung für Babylon (SSAO/beidseitige Beleuchtung)', () => {
  it('jedes Dreieck zeigt mit seinem Umlauf entgegen der Normale (Babylon-Vorderseite)', async () => {
    const { buildFreeformMesh, sanitizeFreeformState } = await import('../../../shared/freeform');
    const { meshDataToVertexData } = await import('./freeformMesh');
    const states = [
      sweep(),
      { kind: 'lathe', profile: [[0, 0], [1.6, 0], [1.5, 3], [0, 5]], segments: 32 },
      { kind: 'patch', grid: [[[-1, 0, 0], [0, 0, -1], [1, 0, 0]], [[-1, 2, 0], [0, 2, -1.5], [1, 2, 0]], [[-1, 4, 0], [0, 4, -1], [1, 4, 0]]], degree: 2, thickness: 0.1 },
    ];
    for (const raw of states) {
      const data = buildFreeformMesh(sanitizeFreeformState(raw));
      const vd = meshDataToVertexData(data);
      const p = vd.positions as number[];
      const n = vd.normals as number[];
      const ix = vd.indices as number[];
      let wrong = 0;
      for (let t = 0; t < ix.length; t += 3) {
        const [a, b, c] = [ix[t] * 3, ix[t + 1] * 3, ix[t + 2] * 3];
        const e1 = [p[b] - p[a], p[b + 1] - p[a + 1], p[b + 2] - p[a + 2]];
        const e2 = [p[c] - p[a], p[c + 1] - p[a + 1], p[c + 2] - p[a + 2]];
        const g = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
        const d = g[0] * (n[a] + n[b] + n[c]) + g[1] * (n[a + 1] + n[b + 1] + n[c + 1]) + g[2] * (n[a + 2] + n[b + 2] + n[c + 2]);
        if (d > 0) wrong++;
      }
      expect(wrong, String((raw as { kind: string }).kind)).toBe(0);
      expect(ix.length).toBe(data.indices.length);
    }
  });
});
