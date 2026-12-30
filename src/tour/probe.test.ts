import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import '@babylonjs/core/Culling/ray';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { CreateBox } from '@babylonjs/core/Meshes/Builders/boxBuilder';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { polygonArea } from '../../shared/site';
import { normalizeStop, type Tour, type TourStop } from '../../shared/tour';
import type { Vec3 } from '../../shared/types';
import type { GameContext } from '../core/context';
import { createProbe, pathIssues } from './probe';
import { roomStops } from './templates';

describe('Prüfung einer Kamerafahrt', () => {
  let engine: NullEngine;
  let ctx: GameContext;
  let nodes: Map<string, TransformNode>;
  const entities: Record<string, { name: string }> = {};
  beforeEach(() => {
    engine = new NullEngine();
    const scene = new Scene(engine);
    nodes = new Map();
    ctx = { scene, entityNodes: nodes, store: { getState: () => ({ entities }) } } as unknown as GameContext;
  });
  afterEach(() => engine.dispose());
  /** Wie in der App: Einheitswürfel, Größe über die Skalierung. */
  const box = (name: string, pos: Vec3, size: Vec3) => {
    const mesh = CreateBox(name, { size: 1 }, ctx.scene);
    mesh.material = new StandardMaterial(name, ctx.scene);
    mesh.position.set(...pos);
    mesh.scaling.set(...size);
    nodes.set(name, mesh);
    entities[name] = { name };
  };
  const tour = (...stops: [Vec3, Vec3][]): Tour => ({ id: 't', name: 't', curve: 'tight', stops: stops.map(([pos, target]) => normalizeStop({ pos, target, seconds: 3 }) as TourStop) });

  it('meldet Wände auf dem Weg, enge Stellen und verstellten Blick', () => {
    box('Wand', [0, 1.5, 0], [6, 3, 0.2]);
    const through = pathIssues(ctx, tour([[1, 1.6, -3], [1, 1.6, 9]], [[1, 1.6, 3], [1, 1.6, 9]]));
    expect(through.filter((i) => i.kind === 'through')).toMatchObject([{ what: '„Wand“', stop: 0 }]);
    const along = pathIssues(ctx, tour([[-2, 1.6, 0.25], [9, 1.6, 0.25]], [[2, 1.6, 0.25], [9, 1.6, 0.25]]));
    expect(along.map((i) => i.kind)).toEqual(['close']);
    const facing = pathIssues(ctx, tour([[-1, 1.6, 0.5], [-1, 1.6, -5]], [[1, 1.6, 0.5], [1, 1.6, -5]]));
    expect(facing.map((i) => i.kind)).toEqual(['blocked']);
    expect(pathIssues(ctx, tour([[-2, 1.6, 2], [0, 1, 0]], [[2, 1.6, 2], [0, 1, 0]]))).toEqual([]);
  });

  it('misst Abstände in Metern, auch bei skalierten Objekten', () => {
    box('Klotz', [0, 0, 5], [8, 8, 2]);
    expect(createProbe(ctx).cast([0, 0, 0], [0, 0, 1], 10)?.distance).toBeCloseTo(4, 5);
    expect(createProbe(ctx).cast([0, 0, 0], [0, 0, 1], 3)).toBeNull();
  });

  it('Rundgang: Standpunkte im Raum, frei von Möbeln, je Raum eine Einstellung', () => {
    const polygon: [number, number][] = [[0, 0], [6, 0], [6, 5], [0, 5]];
    expect(Math.abs(polygonArea(polygon))).toBe(30);
    box('Schrank', [0.6, 1.2, 0.6], [1.2, 2.4, 1.2]);
    const site = { version: 1 as const, levels: [{ id: 'eg', name: 'EG', floorY: 0, height: 2.8 }], zones: [{ id: 'a', name: 'Zimmer', level: 'eg', polygon }, { id: 'b', name: 'Diele', level: 'eg', polygon: polygon.map(([x, z]): [number, number] => [x + 10, z]) }], lines: [], openings: [] };
    const { stops, skipped } = roomStops(site, createProbe(ctx));
    expect(skipped).toEqual([]);
    expect(stops.map((s) => [s.name, !!s.cut])).toEqual([['Zimmer', false], ['Zimmer', false], ['Diele', true], ['Diele', false]]);
    for (const s of stops.slice(0, 2)) expect(s.pos[0] > 0 && s.pos[0] < 6 && s.pos[2] > 0 && s.pos[2] < 5 && !(s.pos[0] < 1.4 && s.pos[2] < 1.4)).toBe(true);
    expect(pathIssues(ctx, { id: 'r', name: 'r', curve: 'soft', stops })).toEqual([]);
  });
});
