import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { FreeCamera } from '@babylonjs/core/Cameras/freeCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { EntitySpec, MaterialSpec } from '../../../shared/types';
import type { GameContext } from '../../core/context';
import { EventBus } from '../../core/events';
import { createWorldStore } from '../../core/store';
import { exportGlb } from '../export/gltf';
import { createMirrorManager } from '../materials/mirrors';
import '../materials';
import entities from './index';
import { fallbackEnvironment } from './fallbackEnv';
import { registerPrefab } from './prefabs';
import { acquireMainMaterial } from './materials';

let stop: (() => void) | null = null;
afterEach(() => {
  stop?.();
  stop = null;
});

function setup() {
  const engine = new NullEngine();
  const scene = new Scene(engine);
  new FreeCamera('cam', new Vector3(0, 0, 10), scene);
  const bus = new EventBus();
  const store = createWorldStore(bus);
  for (const id of [...store.getState().order]) store.getState().removeEntity(id);
  const entityNodes = new Map<string, TransformNode>();
  let mirrorSize = 64;
  const onQuality = new Set<() => void>();
  const ctx = {
    scene, engine, bus, store, entityNodes, canvas: { style: {} },
    shadows: { add() {}, casters: new Set() },
    quality: { features: () => ({ mirrorSize }), onChange: (f: () => void) => (onQuality.add(f), () => onQuality.delete(f)) },
  } as unknown as GameContext;
  void entities.init(ctx);
  stop = () => {
    entities.dispose?.();
    scene.dispose();
    engine.dispose();
  };
  const add = (id: string, material?: MaterialSpec, ref = 'EntitySpec.box') =>
    store.getState().addEntity({ id, ref, transform: { pos: [0, 0, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1] }, ...(material ? { material } : {}) } as EntitySpec);
  const paint = (id: string, material: MaterialSpec) => store.getState().updateEntity(id, { material });
  const mesh = (id: string) => entityNodes.get(id)!.getChildMeshes(false)[0] as Mesh;
  const mat = (id: string) => mesh(id).material as PBRMaterial;
  return { ctx, scene, store, entityNodes, add, paint, mesh, mat, remove: (id: string) => store.getState().removeEntity(id), setMirrorSize: (n: number) => { mirrorSize = n; onQuality.forEach((f) => f()); } };
}

describe('Material-Pool', () => {
  it('600 gleiche Würfel: ein Material, eine Geometrie, ein Master mit 600 Instanzen', () => {
    const t = setup();
    for (let i = 0; i < 600; i++) t.add(`w${i}`, i % 2 ? { color: '#ff0000', roughness: 0.4 } : { roughness: 0.4, color: '#ff0000' });
    expect(t.scene.materials).toHaveLength(1);
    expect(t.scene.geometries).toHaveLength(1);
    expect(t.scene.meshes).toHaveLength(601);
    expect(t.mesh('w0').isAnInstance).toBe(true);
    expect(t.mesh('w0').getBoundingInfo().boundingBox.maximum.x).toBeCloseTo(0.5);
    expect(t.mesh('w599').getBoundingInfo().boundingBox.maximum.x).toBeCloseTo(0.5);
    expect(t.mesh('w599').name).toBe('box');
  });

  it('eine Entity umfärben lässt die anderen unverändert; gleiche Farbe führt wieder zusammen', () => {
    const t = setup();
    for (const id of ['a', 'b', 'c']) t.add(id, { color: '#ff0000' });
    const red = t.mat('a');
    t.paint('b', { color: '#0000ff' });
    expect(t.mat('b')).not.toBe(red);
    expect(t.mat('b').albedoColor.toHexString()).toBe('#0000FF');
    expect(t.mat('a')).toBe(red);
    expect(t.mat('c')).toBe(red);
    expect(red.albedoColor.toHexString()).toBe('#FF0000');
    t.paint('b', { color: '#ff0000' });
    expect(t.mat('b')).toBe(red);
    expect(t.scene.materials).toHaveLength(1);
  });

  it('Löschen einer Entity lässt das Material leben, das der letzten entfernt Material und Geometrie', () => {
    const t = setup();
    t.add('a', { color: '#ff0000' });
    t.add('b', { color: '#ff0000' });
    t.remove('a');
    expect(t.scene.materials).toContain(t.mat('b'));
    expect(t.mesh('b').getTotalVertices()).toBe(24);
    t.remove('b');
    expect(t.scene.materials).toHaveLength(0);
    expect(t.scene.geometries).toHaveLength(0);
    // Danach entsteht alles frisch.
    t.add('c', { color: '#ff0000' });
    expect(t.mesh('c').getTotalVertices()).toBe(24);
    expect(t.scene.materials).toHaveLength(1);
  });

  it('1000 Farbwechsel ohne Leck; ein allein genutztes Material bleibt dasselbe Objekt', () => {
    const t = setup();
    for (const id of ['a', 'b', 'c']) t.add(id, { color: '#ff0000' });
    t.paint('a', { color: '#000001' });
    const own = t.mat('a');
    for (let i = 2; i < 1000; i++) t.paint('a', { color: `#${i.toString(16).padStart(6, '0')}` });
    expect(t.mat('a')).toBe(own);
    expect(t.scene.materials).toHaveLength(2);
    // Alle drei wandern im Gleichschritt: zwischendurch geteilt, am Ende wieder genau eines.
    for (let i = 0; i < 300; i++) for (const id of ['a', 'b', 'c']) t.paint(id, { color: i % 2 ? '#112233' : '#445566' });
    expect(t.scene.materials).toHaveLength(1);
    for (const id of ['a', 'b', 'c']) t.remove(id);
    expect(t.scene.materials).toHaveLength(0);
  });

  it('gleiche Farbe, andere Grundwerte: Würfel und Bank teilen nicht; Bänke untereinander schon', () => {
    const t = setup();
    t.add('w', { color: '#c98a4b' });
    t.add('b1', { color: '#c98a4b' }, 'EntitySpec.bench');
    t.add('b2', { color: '#c98a4b' }, 'EntitySpec.bench');
    expect(t.mat('b1')).toBe(t.mat('b2'));
    expect(t.mat('b1')).not.toBe(t.mat('w'));
    expect(t.mat('b1').roughness).toBeCloseTo(0.8);
    expect(t.mat('w').roughness).toBeCloseTo(0.55);
  });

  it('Freiform bleibt privat', () => {
    const t = setup();
    const state = { kind: 'sweep', path: [{ p: [0, 0] }, { p: [1, 0] }], height: 1, thickness: 0.2 };
    for (const id of ['f1', 'f2']) t.store.getState().addEntity({ id, ref: 'EntitySpec.freeform', state, transform: { pos: [0, 0, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1] } } as EntitySpec);
    expect(t.mat('f1')).not.toBe(t.mat('f2'));
  });

  it('der gemeinsame Himmelsverlauf überlebt das Löschen eines Chrom-Objekts', () => {
    const t = setup();
    t.add('a', { preset: 'chrom' });
    const env = fallbackEnvironment(t.scene);
    const spy = env ? vi.spyOn(env, 'dispose') : null;
    expect(t.mat('a').reflectionTexture).toBe(env);
    t.remove('a');
    if (spy) expect(spy).not.toHaveBeenCalled();
  });

  it('Fehler beim Bauen: geteiltes Material wird nur freigegeben, der Platzhalter erscheint', () => {
    const t = setup();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    registerPrefab({
      ref: 'EntitySpec.test-kaputt', label: 'Kaputt', category: 'Technik', defaults: {},
      build(ctx, entity, root) {
        acquireMainMaterial(ctx.scene, root, 'main', entity.material, { color: '#f2a93b', roughness: 0.55 });
        throw new Error('Absicht');
      },
    });
    t.add('a', { color: '#ff0000' });
    const red = t.mat('a');
    vi.stubGlobal('document', undefined);
    try {
      t.add('k', { color: '#ff0000' }, 'EntitySpec.test-kaputt');
    } catch {
      /* ohne Canvas scheitert die Beschriftung des Platzhalters; für das Material unerheblich */
    } finally {
      vi.unstubAllGlobals();
      warn.mockRestore();
    }
    expect(t.scene.materials).toContain(red);
    expect(t.mat('a')).toBe(red);
    t.paint('a', { color: '#00ff00' });
    expect(t.mat('a')).toBe(red); // wieder alleiniger Besitzer, also in place
  });

  it('Spiegel ein/aus: privates Material mit Spiegel-Textur, danach zurück im Pool, ohne Leck', () => {
    const t = setup();
    const mirrors = createMirrorManager(t.ctx);
    t.add('a', { color: '#ffffff' });
    t.add('b', { color: '#ffffff' });
    const shared = t.mat('b');
    const textures = t.scene.textures.length;
    for (let i = 0; i < 3; i++) {
      t.paint('a', { color: '#ffffff', mirror: true });
      expect(mirrors.count()).toBe(1);
      expect(t.mat('a')).not.toBe(shared);
      expect(t.mat('a').reflectionTexture?.name).toBe('mirror.a');
      expect(shared.reflectionTexture?.name ?? '').not.toContain('mirror.');
      expect(t.scene.materials).toHaveLength(2);
      t.paint('a', { color: '#ffffff' });
      expect(mirrors.count()).toBe(0);
      expect(t.mat('a')).toBe(shared);
      expect((t.mesh('a').metadata as { cpMirror?: boolean }).cpMirror).toBeUndefined();
      expect(t.scene.materials).toHaveLength(1);
    }
    // Zwei gleiche Spiegel haben je ihr eigenes Material.
    t.paint('a', { mirror: true });
    t.paint('b', { mirror: true });
    expect(t.mat('a')).not.toBe(t.mat('b'));
    expect(t.mat('a').reflectionTexture).not.toBe(t.mat('b').reflectionTexture);
    t.setMirrorSize(0);
    expect(mirrors.count()).toBe(0);
    mirrors.dispose();
    t.remove('a');
    t.remove('b');
    expect(t.scene.materials).toHaveLength(0);
    expect(t.scene.textures.length).toBeLessThanOrEqual(textures + 1); // höchstens der gemeinsame Himmelsverlauf
  });

  it('Export mit geteiltem Material: alle Objekte in der .glb, das Material danach unverändert', async () => {
    const t = setup();
    for (const id of ['a', 'b', 'c']) t.add(id, { color: '#ff0000', glass: 0.5 });
    t.add('d', { color: '#00ff00' });
    const mat = t.mat('a');
    const before = [mat.name, mat.alpha, mat.transparencyMode, mat.indexOfRefraction];
    const res = await exportGlb(t.ctx);
    expect(res.entities).toBe(4);
    const buf = new Uint8Array(await res.blob.arrayBuffer());
    const len = new DataView(buf.buffer, buf.byteOffset).getUint32(12, true);
    const json = JSON.parse(new TextDecoder().decode(buf.slice(20, 20 + len)));
    expect(json.materials).toHaveLength(2);
    expect(json.nodes.filter((n: { mesh?: number }) => n.mesh !== undefined)).toHaveLength(4);
    expect([mat.name, mat.alpha, mat.transparencyMode, mat.indexOfRefraction]).toEqual(before);
    expect(t.mat('c')).toBe(mat);
  });
});
