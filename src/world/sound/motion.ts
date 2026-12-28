/**
 * Bewegung im Takt (`state.motion`): schwingt nur die Darstellung um die Lage aus dem Store. Im Baumodus stehen die
 * Teile still, damit Griffe und Maße stimmen; während einer Kamerafahrt oder eines Exports bewegen sie sich auch dort.
 */
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { motionValue, normalizeMotion, type MotionSpec } from '../../../shared/sound';
import type { EntitySpec, Transform } from '../../../shared/types';
import { gameClock } from '../../core/clock';
import type { GameContext } from '../../core/context';

const turn = new Quaternion();
const rest = new Quaternion();
const axis = new Vector3();
const offset = new Vector3();
const pivot = new Vector3();
const swung = new Vector3();

/** Lage beim Ausschlag `v` (−1..1). */
export function motionPose(t: Transform, m: MotionSpec, v: number, pos: Vector3, rot: Quaternion): void {
  rest.set(...t.rot);
  offset.setAll(0);
  if (m.slide) offset.set(m.slide[0] * v, m.slide[1] * v, m.slide[2] * v);
  if (m.axis && m.angle) {
    Quaternion.RotationAxisToRef(axis.set(...m.axis).normalize(), (m.angle * v * Math.PI) / 180, turn);
    if (m.pivot) {
      pivot.set(...m.pivot);
      pivot.rotateByQuaternionToRef(turn, swung);
      offset.addInPlace(pivot).subtractInPlace(swung);
    }
    rest.multiplyToRef(turn, rot);
  } else rot.copyFrom(rest);
  offset.rotateByQuaternionToRef(rest, pos);
  pos.addInPlaceFromFloats(...t.pos);
}

export class MotionManager {
  private readonly specs = new Map<string, MotionSpec>();
  /** Objekte, die gerade nicht in Ruhelage gezeichnet sind. */
  private readonly moved = new Set<string>();
  private readonly disposers: (() => void)[] = [];

  constructor(
    private readonly ctx: GameContext,
    private readonly soundTime: (key: string) => number | null,
    /** Läuft gerade eine Kamerafahrt? */
    private readonly touring: () => boolean,
  ) {
    const { bus, scene } = ctx;
    const observer = scene.onBeforeRenderObservable.add(() => this.step());
    this.disposers.push(
      () => scene.onBeforeRenderObservable.remove(observer),
      bus.on('world.loaded', () => this.reload()),
      bus.on('entity.added', ({ entity }) => this.put(entity)),
      bus.on('entity.changed', ({ entity }) => this.put(entity)),
      bus.on('entity.removed', ({ entity }) => this.forget(entity.id)),
    );
    this.reload();
  }

  get count(): number {
    return this.specs.size;
  }

  private forget(id: string): void {
    this.specs.delete(id);
    this.moved.delete(id);
  }
  private put(entity: EntitySpec): void {
    const spec = entity.state?.motion ? normalizeMotion(entity.state.motion) : null;
    if (spec) this.specs.set(entity.id, spec);
    else {
      if (this.moved.has(entity.id)) this.pose(entity.id, null, 0);
      this.forget(entity.id);
    }
  }
  private reload(): void {
    this.specs.clear();
    this.moved.clear();
    const { entities, order } = this.ctx.store.getState();
    for (const id of order) if (entities[id]?.state?.motion) this.put(entities[id]);
  }

  private pose(id: string, m: MotionSpec | null, v: number): void {
    const entity = this.ctx.store.getState().entities[id];
    const node = this.ctx.entityNodes.get(id);
    if (!entity || !node) return;
    node.rotationQuaternion ??= new Quaternion();
    if (m) motionPose(entity.transform, m, v, node.position, node.rotationQuaternion);
    else {
      node.position.set(...entity.transform.pos);
      node.rotationQuaternion.set(...entity.transform.rot);
    }
  }

  step(): void {
    if (this.specs.size === 0) return;
    const active = this.ctx.store.getState().mode === 'play' || gameClock.isHeld || this.touring();
    if (!active) {
      for (const id of this.moved) this.pose(id, null, 0);
      this.moved.clear();
      return;
    }
    const free = gameClock.now() / 1000;
    const times = new Map<string, number | null>();
    for (const [id, m] of this.specs) {
      let time: number | null = free;
      if (m.sound) {
        if (!times.has(m.sound)) times.set(m.sound, this.soundTime(m.sound));
        time = times.get(m.sound)!;
      }
      const v = motionValue(m, time);
      if (v === 0) {
        if (this.moved.delete(id)) this.pose(id, null, 0);
      } else {
        this.pose(id, m, v);
        this.moved.add(id);
      }
    }
  }

  dispose(): void {
    for (const d of this.disposers.splice(0)) d();
    this.specs.clear();
    this.moved.clear();
  }
}
