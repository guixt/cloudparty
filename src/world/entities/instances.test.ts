import '@babylonjs/core/Culling/ray';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Ray } from '@babylonjs/core/Culling/ray';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { InstancedMesh } from '@babylonjs/core/Meshes/instancedMesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { EntitySpec } from '../../../shared/types';
import { entityIdOf, type GameContext } from '../../core/context';
import { EventBus } from '../../core/events';
import { createWorldStore } from '../../core/store';
import { HighlightProxies } from '../highlightProxy';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { BRICK_MASTER_IDLE_MS, brickMasterCount } from './brickMaster';
import entities from './index';
import { FLICKER_COUNT, FLICKER_MS, canInstance, detailOf, primitiveMasterCount } from './instances';

let t: ReturnType<typeof setup>;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  t = setup();
});
afterEach(() => {
  t.stop();
  vi.useRealTimers();
});

function setup() {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  new FreeCamera('cam', new Vector3(0, 0, -10), scene);
  const bus = new EventBus();
  const store = createWorldStore(bus);
  for (const id of [...store.getState().order]) store.getState().removeEntity(id);
  const entityNodes = new Map<string, TransformNode>();
  const casters = new Set<AbstractMesh>();
  const created: string[] = [];
  bus.on('entity.node.created', ({ id }) => void created.push(id));
  const ctx = { scene, engine, bus, store, entityNodes, canvas: { style: {} }, shadows: { add: (m: AbstractMesh) => casters.add(m), casters } } as unknown as GameContext;
  void entities.init(ctx);
  return {
    scene, store, entityNodes, casters, created,
    add: (id: string, extra: Partial<EntitySpec> = {}) =>
      store.getState().addEntity({ id, ref: 'EntitySpec.box', transform: { pos: [0, 0, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1] }, material: { color: '#ff0000' }, ...extra }),
    set: (id: string, patch: Partial<EntitySpec>) => store.getState().updateEntity(id, patch),
    remove: (id: string) => store.getState().removeEntity(id),
    part: (id: string) => entityNodes.get(id)!.getChildMeshes(false)[0],
    stop: () => {
      entities.dispose?.();
      scene.dispose();
      engine.dispose();
    },
  };
}

const spec = (extra: Partial<EntitySpec>): EntitySpec => ({ id: 'x', ref: 'EntitySpec.box', transform: { pos: [0, 0, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1] }, ...extra });

describe('canInstance', () => {
  it('nur undurchsichtige, unbewegte Teile ohne Skript, Graph und Medien', () => {
    expect(canInstance(spec({}))).toBe(true);
    expect(canInstance(spec({ material: { preset: 'chrom' }, physics: { mode: 'static' } }))).toBe(true);
    expect(canInstance(spec({ script: { source: '  ', enabled: true } }))).toBe(true);
    for (const bad of [
      { material: { alpha: 0.5 } }, { material: { preset: 'glas' } }, { material: { preset: 'hologramm' } }, { material: { mirror: true } },
      { physics: { mode: 'dynamic' } }, { script: { source: 'x', enabled: false } }, { graph: {} }, { media: { kind: 'text' } },
    ] as unknown as Partial<EntitySpec>[]) expect(canInstance(spec(bad)), JSON.stringify(bad)).toBe(false);
  });
});

describe('Grundformen als Instanzen', () => {
  it('wechselt bei Skript, Physik und Glas nur das Kind-Mesh; Wurzelknoten bleibt, Tags und Schatten sind da', () => {
    t.add('a');
    t.add('b');
    const root = t.entityNodes.get('a')!;
    const steps: [Partial<EntitySpec>, boolean][] = [
      [{ script: { source: 'on.start()', enabled: true } }, false],
      [{ script: undefined }, true],
      [{ physics: { mode: 'dynamic' } }, false],
      [{ physics: { mode: 'static' } }, true],
      [{ material: { color: '#ff0000', alpha: 0.5 } }, false],
      [{ material: { color: '#ff0000' } }, true],
    ];
    for (const [patch, instanced] of steps) {
      vi.advanceTimersByTime(FLICKER_MS);
      t.set('a', patch);
      const part = t.part('a');
      expect(part.isAnInstance, JSON.stringify(patch)).toBe(instanced);
      expect(root.getChildMeshes(false)).toHaveLength(1);
      expect(part.name).toBe('box');
      expect(entityIdOf(part)).toBe('a');
      expect(t.casters.has(part)).toBe(true);
      expect(part.receiveShadows).toBe(true);
    }
    expect(t.entityNodes.get('a')).toBe(root);
    expect(t.created).toEqual(['a', 'b']); // kein Neuaufbau, der Physikkörper bleibt
    expect(t.part('b').isAnInstance).toBe(true);
  });

  it('Umfärben wechselt den Master, ohne die anderen zu berühren', () => {
    for (const id of ['a', 'b']) t.add(id);
    const master = (t.part('b') as InstancedMesh).sourceMesh;
    t.set('a', { material: { color: '#0000ff' } });
    expect(primitiveMasterCount(t.scene)).toBe(2);
    expect((t.part('b') as InstancedMesh).sourceMesh).toBe(master);
    t.set('a', { material: { color: '#ff0000' } });
    expect((t.part('a') as InstancedMesh).sourceMesh).toBe(master);
    expect(primitiveMasterCount(t.scene)).toBe(1);
  });

  it('der Master verschwindet mit der letzten Instanz', () => {
    for (const id of ['a', 'b']) t.add(id);
    t.remove('a');
    expect(primitiveMasterCount(t.scene)).toBe(1);
    t.remove('b');
    expect(primitiveMasterCount(t.scene)).toBe(0);
    expect([t.scene.meshes.length, t.scene.materials.length, t.scene.geometries.length]).toEqual([0, 0, 0]);
  });

  it('häufige Farbwechsel: bleibt ein echtes Mesh, bis Ruhe einkehrt', () => {
    for (const id of ['a', 'b', 'c']) t.add(id);
    for (let i = 0; i < FLICKER_COUNT; i++) t.set('a', { material: { color: i % 2 ? '#ff0000' : '#00ff00' } });
    const mesh = t.part('a');
    expect(mesh.isAnInstance).toBe(false);
    for (let i = 0; i < 50; i++) t.set('a', { material: { color: i % 2 ? '#ff0000' : '#00ff00' } });
    expect(t.part('a')).toBe(mesh);
    vi.advanceTimersByTime(FLICKER_MS);
    t.set('a', { material: { color: '#00ff00' } });
    expect(t.part('a').isAnInstance).toBe(true);
  });

  it('Anklicken trifft die Instanz und führt zur Entity, nie den Master', () => {
    t.add('a');
    t.add('b', { transform: { pos: [5, 0, 0], rot: [0, 0, 0, 1], scale: [1, 2, 1] } });
    t.scene.meshes.forEach((m) => m.computeWorldMatrix(true));
    const pick = (x: number) => entityIdOf(t.scene.pickWithRay(new Ray(new Vector3(x, 0, -5), new Vector3(0, 0, 1), 20))?.pickedMesh);
    expect(pick(0)).toBe('a');
    expect(pick(5)).toBe('b');
    expect(pick(2)).toBeNull();
  });
});

describe('Klemmbaustein-Master', () => {
  const brick = (color: string): Partial<EntitySpec> => ({ ref: 'EntitySpec.brick', state: { w: 2, d: 4, kind: 'stein' }, material: { color } });
  it('wird nach kurzer Ruhe mit Material und Geometrie freigegeben; Blinken nutzt ihn wieder', () => {
    t.add('s', brick('#ff0000'));
    const red = (t.part('s') as InstancedMesh).sourceMesh;
    t.set('s', { material: { color: '#0000ff' } });
    expect((t.part('s') as InstancedMesh).sourceMesh.geometry).toBe(red.geometry);
    t.set('s', { material: { color: '#ff0000' } });
    expect((t.part('s') as InstancedMesh).sourceMesh).toBe(red);
    vi.advanceTimersByTime(BRICK_MASTER_IDLE_MS + 1);
    expect(brickMasterCount(t.scene)).toBe(1);
    expect(red.isDisposed()).toBe(false);
    t.remove('s');
    vi.advanceTimersByTime(BRICK_MASTER_IDLE_MS + 1);
    expect(brickMasterCount(t.scene)).toBe(0);
    expect([t.scene.meshes.length, t.scene.materials.length, t.scene.geometries.length]).toEqual([0, 0, 0]);
  });
});

describe('HighlightProxies', () => {
  it('ein Hilfs-Mesh je Geometrie folgt Lage und Sichtbarkeit und verschwindet rückstandsfrei', () => {
    t.add('a');
    t.add('b', { physics: { mode: 'dynamic' } });
    t.add('k', { ref: 'EntitySpec.sphere' });
    const before = [t.scene.meshes.length, t.scene.materials.length];
    const p = new HighlightProxies(t.scene, ['a', 'b', 'k'].map(t.part), { color: Color3.Red(), alpha: 0.4 });
    expect(p.meshes).toHaveLength(2);
    expect(p.meshes[0].thinInstanceCount).toBe(2);
    t.set('b', { transform: { pos: [3, 0, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1] } });
    t.part('a').isVisible = false;
    t.part('k').isVisible = false;
    p.sync();
    expect(p.meshes[0].thinInstanceCount).toBe(1);
    expect(p.meshes[0].thinInstanceGetWorldMatrices()[0].getTranslation().x).toBeCloseTo(3);
    expect(p.meshes[1].isEnabled()).toBe(false);
    p.dispose();
    expect([t.scene.meshes.length, t.scene.materials.length]).toEqual(before);
    expect(t.part('a').getTotalVertices()).toBe(24);
  });
});

describe('Feinheit nach Größe', () => {
  const at = (ref: string, scale: [number, number, number]) => detailOf({ ref: `EntitySpec.${ref}`, transform: { pos: [0, 0, 0], rot: [0, 0, 0, 1], scale } });
  it('stuft runde Formen nach sichtbarer Größe ein, Würfel nie', () => {
    expect([at('sphere', [3, 1, 1]), at('sphere', [1, 1, 1]), at('sphere', [0.3, 0.3, 0.3]), at('sphere', [0.04, 0.04, 0.04]), at('sphere', [0.15, 0.01, 0.4]), at('sphere', [-2, 0.01, 0.01])]).toEqual([0, 1, 2, 3, 3, 1]);
    expect([at('cylinder', [1, 5, 1]), at('cylinder', [0.1, 5, 0.1]), at('cone', [0.02, 0.5, 0.02]), at('box', [0.01, 0.01, 0.01])]).toEqual([0, 2, 3, 0]);
  });
  it('tauscht das Netz beim Skalieren und lässt die Lage der Wurzel stehen', () => {
    const at = (s: number) => ({ pos: [1, 2, 3], rot: [0, 0, 0, 1], scale: [s, s, s] }) as EntitySpec['transform'];
    t.add('a', { ref: 'EntitySpec.sphere', transform: at(0.05) });
    t.add('b', { ref: 'EntitySpec.sphere', transform: at(3) });
    const tris = (id: string) => (t.part(id) as InstancedMesh).sourceMesh.getTotalIndices() / 3;
    expect(tris('a') * 15).toBeLessThan(tris('b'));
    const node = t.entityNodes.get('a');
    t.set('a', { transform: at(3) });
    expect(t.entityNodes.get('a')).toBe(node);
    expect(tris('a')).toBe(tris('b'));
    expect(entityIdOf(t.part('a'))).toBe('a');
    expect(primitiveMasterCount(t.scene)).toBe(1);
  });
});
