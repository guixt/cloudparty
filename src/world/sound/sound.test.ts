import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import { Scene } from '@babylonjs/core/scene';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EntitySpec, Transform } from '../../../shared/types';
import { EventBus } from '../../core/events';
import type { GameContext } from '../../core/context';
import { buildWalk } from '../../../shared/sound';
import { MotionManager, carryAlong, motionPose } from './motion';
import { SoundPlayer } from './player';
import { gainCurve } from './soundtrack';
import { setMuted } from './ui';

const T: Transform = { pos: [1, 2, 3], rot: [0, 0, 0, 1], scale: [1, 1, 1] };

class FakeAudio {
  paused = true;
  loop = false;
  volume = 1;
  currentTime = 0;
  duration = 10;
  readyState = 4;
  seeking = false;
  src = '';
  preload = '';
  play = vi.fn(async () => void (this.paused = false));
  pause = vi.fn(() => void (this.paused = true));
  load() {}
  removeAttribute() {}
  addEventListener() {}
}

function setup(list: EntitySpec[]) {
  const scene = new Scene(new NullEngine());
  const state = { entities: Object.fromEntries(list.map((e) => [e.id, e])) as Record<string, EntitySpec>, order: list.map((e) => e.id), mode: 'play' };
  const nodes = new Map(list.map((e) => [e.id, new TransformNode(e.id, scene)]));
  const bus = new EventBus();
  const ctx = { scene, bus, entityNodes: nodes, store: { getState: () => state } } as unknown as GameContext;
  const change = (next: EntitySpec) => {
    const prev = state.entities[next.id];
    state.entities[next.id] = next;
    bus.emit('entity.changed', { entity: next, prev, source: 'local' } as never);
  };
  return { ctx, state, nodes, change };
}
const sound = (state: Record<string, unknown> = {}): EntitySpec => ({ id: 's', ref: 'EntitySpec.sound', name: 'Musik', transform: { ...T, pos: [0, 0, 0] }, state: { url: 'data:audio/mpeg;base64,AA', duration: 10, ...state } });

beforeEach(() => setMuted(false));

describe('SoundPlayer', () => {
  it('folgt der Uhr, stellt den Ton nach und beginnt auf Wunsch von vorn', () => {
    let now = 0;
    const el = new FakeAudio();
    const { ctx, change } = setup([sound()]);
    const p = new SoundPlayer(ctx, () => now, () => el as unknown as HTMLAudioElement);
    now = 12_000;
    expect(p.position('Musik')).toBeCloseTo(2);
    p.sync();
    expect(el.paused).toBe(false);
    expect(el.currentTime).toBeCloseTo(2);
    el.currentTime = 9.95; // kurz vor dem Rundenende ist das keine echte Abweichung
    now = 20_010;
    p.sync();
    expect(el.currentTime).toBe(9.95);
    p.restart();
    expect(p.position('s')).toBe(0);
    change(sound({ playing: false }));
    p.sync();
    expect([el.paused, p.position('s')]).toEqual([true, null]);
    now = 30_000;
    change(sound());
    expect(p.position('s')).toBe(0);
    p.dispose();
  });
  it('schweigt bei „Ton aus“, die Zeit läuft aber weiter', () => {
    let now = 0;
    const el = new FakeAudio();
    const p = new SoundPlayer(setup([sound()]).ctx, () => now, () => el as unknown as HTMLAudioElement);
    p.sync();
    setMuted(true);
    now = 3000;
    expect([el.paused, p.position('s')]).toEqual([true, 3]);
    p.dispose();
  });
});

describe('Bewegung', () => {
  it('dreht um den Drehpunkt und schiebt im eigenen Bezugssystem', () => {
    const pos = new Vector3();
    const rot = new Quaternion();
    // Drehpunkt 1 m unter der Mitte, 90° um z: Die Mitte wandert zur Seite und auf Höhe des Drehpunkts.
    motionPose(T, { axis: [0, 0, 1], angle: 90, pivot: [0, -1, 0], period: 1, phase: 0 }, 1, pos, rot);
    expect(pos.asArray().map((n) => +n.toFixed(4))).toEqual([0, 1, 3]);
    motionPose({ ...T, rot: [0, Math.SQRT1_2, 0, Math.SQRT1_2] }, { slide: [0, 0, 1], period: 1, phase: 0 }, 1, pos, rot);
    expect(pos.asArray().map((n) => +n.toFixed(4))).toEqual([2, 2, 3]);
  });
  it('nimmt Teile auf dem Rundweg mit, sodass die Figur zusammenbleibt', () => {
    const path: [number, number, number][] = [[0, 0, 0], [5, 0, 5], [0, 0, 10], [-5, 0, 5]];
    const walk = buildWalk(path); // beginnt mit Blick nach +x
    const at = (p: [number, number, number], d: number) => {
      const pos = new Vector3(...p);
      const rot = new Quaternion();
      carryAlong(walk, d, pos, rot);
      return { pos, rot };
    };
    expect(at([0.5, 1, 0], 0).pos.asArray()).toEqual([0.5, 1, 0]);
    const half = at([0.5, 1, 0], walk.length / 2); // gegenüber blickt sie nach −x
    expect(half.pos.asArray().map((n) => +n.toFixed(2) + 0)).toEqual([-0.5, 1, 10]);
    expect(Math.abs(half.rot.y)).toBeCloseTo(1);
  });
  it('bewegt nur im Spielmodus und kehrt sonst in die Ruhelage zurück', () => {
    const e: EntitySpec = { id: 'a', ref: 'EntitySpec.box', transform: T, state: { motion: { slide: [0, 1, 0], period: 4, sound: 'Musik' } } };
    const { ctx, state, nodes, change } = setup([e]);
    let time: number | null = 1;
    const m = new MotionManager(ctx, () => time, () => false);
    const y = () => nodes.get('a')!.position.y;
    m.step();
    expect(y()).toBeCloseTo(3);
    expect(state.entities.a.transform.pos[1]).toBe(2);
    state.mode = 'build';
    m.step();
    expect(y()).toBe(2);
    state.mode = 'play';
    m.step();
    time = null; // Klang aus
    m.step();
    expect(y()).toBe(2);
    time = 1;
    m.step();
    change({ ...e, state: {} });
    expect([y(), m.count]).toEqual([2, 0]);
    m.dispose();
  });
});

it('Tonspur: Lautstärke folgt der Kamera', () => {
  const g = gainCurve({ url: 'x', volume: 0.5, range: 40, loop: true, playing: true, duration: 0 }, [0, 0, 0], (t) => [t * 10, 0, 0], 0, 5);
  expect([g[0], g[g.length - 1]]).toEqual([0.5, 0]);
});
