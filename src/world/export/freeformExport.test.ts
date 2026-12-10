import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { describe, expect, it } from 'vitest';
import type { EntitySpec } from '../../../shared/types';
import { tagEntityNode } from '../../core/context';
import { getPrefab } from '../entities/prefabs';
import { exportGlb } from './gltf';

describe('Freiform im Export', () => {
  it('Netz landet in der .glb, Knotenname = Entity-Name', async () => {
    const scene = new Scene(new NullEngine());
    const e: EntitySpec = {
      id: 'ff1', ref: 'EntitySpec.freeform', name: 'Bogenwand',
      state: { kind: 'sweep', path: [{ p: [0, 0], bulge: 1 }, { p: [4, 0] }], height: 2.4, thickness: 0.2 },
      material: { preset: 'holz' },
      transform: { pos: [0, 0, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1] },
    };
    const root = new TransformNode('entity.ff1', scene);
    getPrefab('EntitySpec.freeform')!.build({ scene } as never, e, root);
    tagEntityNode(root, 'ff1');
    const ctx = {
      scene,
      entityNodes: new Map([['ff1', root]]),
      store: { getState: () => ({ order: ['ff1'], entities: { ff1: e }, world: { metadata: { name: 'Test' } } }) },
    };
    const res = await exportGlb(ctx as never);
    expect(res.entities).toBe(1);
    const buf = new Uint8Array(await res.blob.arrayBuffer());
    const jsonLen = new DataView(buf.buffer, buf.byteOffset).getUint32(12, true);
    const json = JSON.parse(new TextDecoder().decode(buf.slice(20, 20 + jsonLen)));
    expect(json.meshes.length).toBeGreaterThan(0);
    expect(json.nodes.some((n: { name?: string }) => n.name === 'Bogenwand')).toBe(true);
  });
});

describe('Freiform-Parameter in den Extras', () => {
  it('cp_freeform enthält den state als JSON', async () => {
    const { entityExtras } = await import('./gltf');
    const state = { kind: 'patch', grid: [[[0, 0, 0], [1, 0, 0]], [[0, 0, 1], [1, 0, 1]]], weights: [[1, 0.7], [1, 1]] };
    const x = entityExtras({ id: 'a', ref: 'EntitySpec.freeform', state, transform: { pos: [0, 0, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1] } } as EntitySpec);
    expect(JSON.parse(String(x.cp_freeform))).toEqual(state);
  });
});

describe('Gruppen-Eltern im Export', () => {
  it('liegen in der Mitte ihrer Gruppe, nicht im Ursprung; Lage der Objekte bleibt unverändert', async () => {
    const scene = new Scene(new NullEngine());
    const mk = (id: string, x: number, z: number): EntitySpec => ({
      id, ref: 'EntitySpec.freeform', name: id, group: 'g1', groupName: 'Turm',
      state: { kind: 'sweep', path: [{ p: [0, 0] }, { p: [1, 0] }], height: 1, thickness: 0.2 },
      transform: { pos: [x, 0, z], rot: [0, 0, 0, 1], scale: [1, 1, 1] },
    });
    const ents = [mk('a', 10, 20), mk('b', 14, 20)];
    const nodes = new Map<string, TransformNode>();
    for (const e of ents) {
      const root = new TransformNode(`entity.${e.id}`, scene);
      root.position.set(...e.transform.pos);
      getPrefab('EntitySpec.freeform')!.build({ scene } as never, e, root);
      tagEntityNode(root, e.id);
      nodes.set(e.id, root);
    }
    const ctx = { scene, entityNodes: nodes, store: { getState: () => ({ order: ['a', 'b'], entities: { a: ents[0], b: ents[1] }, world: { metadata: { name: 'T' } } }) } };
    const res = await exportGlb(ctx as never);
    const buf = new Uint8Array(await res.blob.arrayBuffer());
    const len = new DataView(buf.buffer, buf.byteOffset).getUint32(12, true);
    const json = JSON.parse(new TextDecoder().decode(buf.slice(20, 20 + len)));
    const group = json.nodes.find((n: { name?: string }) => n.name === 'Turm');
    expect(group.translation).toBeDefined();
    expect(Math.abs(group.translation[2])).toBeCloseTo(20, 3);
    expect(Math.abs(group.translation[0])).toBeCloseTo(12, 3);
    // Szene unverändert zurück
    expect(nodes.get('a')!.position.x).toBeCloseTo(10, 6);
    expect(nodes.get('a')!.parent).toBeNull();
  });
});
