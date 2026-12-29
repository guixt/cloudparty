/**
 * Bewegung im Takt (`state.motion`): schwingt nur die Darstellung um die Lage aus dem Store. Im Baumodus stehen die
 * Teile still, damit Griffe und Maße stimmen; während einer Kamerafahrt oder eines Exports bewegen sie sich auch dort.
 */
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import { buildWalk, motionValue, normalizeMotion, type MotionSpec, type Walk } from '../../../shared/sound';
import type { EntitySpec, Transform } from '../../../shared/types';
import { gameClock } from '../../core/clock';
import type { GameContext } from '../../core/context';

const turn = new Quaternion();
const rest = new Quaternion();
const axis = new Vector3();
const offset = new Vector3();
const pivot = new Vector3();
const swung = new Vector3();

const carry = new Quaternion();
const start = new Vector3();

/** Viele Teile einer Figur teilen sich einen Weg. */
const walks = new Map<string, Walk>();
function walkOf(path: NonNullable<MotionSpec['path']>): Walk {
  const key = JSON.stringify(path);
  let walk = walks.get(key);
  if (!walk) {
    if (walks.size > 500) walks.clear();
    walks.set(key, (walk = buildWalk(path)));
  }
  return walk;
}

/** Trägt die Lage auf dem Rundweg mit: Ruhelage = Anfang des Weges. */
export function carryAlong(walk: Walk, distance: number, pos: Vector3, rot: Quaternion): void {
  const from = walk.at(0);
  const to = walk.at(distance);
  Quaternion.RotationAxisToRef(Vector3.UpReadOnly as Vector3, ((to.yaw - from.yaw) * Math.PI) / 180, carry);
  start.set(...from.pos);
  pos.subtractInPlace(start).rotateByQuaternionToRef(carry, pos);
  pos.addInPlaceFromFloats(...to.pos);
  carry.multiplyToRef(rot, rot);
}

/** Lage beim Ausschlag `v` (−1..1), `turned` = Grad aus `spin`. */
export function motionPose(t: Transform, m: MotionSpec, v: number, pos: Vector3, rot: Quaternion, turned = 0): void {
  rest.set(...t.rot);
  offset.setAll(0);
  if (m.slide) offset.set(m.slide[0] * v, m.slide[1] * v, m.slide[2] * v);
  if (m.axis) {
    Quaternion.RotationAxisToRef(axis.set(...m.axis).normalize(), (((m.angle ?? 0) * v + turned) * Math.PI) / 180, turn);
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
  private readonly specs = new Map<string, { m: MotionSpec; walk: Walk | null }>();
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
    if (spec) this.specs.set(entity.id, { m: spec, walk: spec.path ? walkOf(spec.path) : null });
    else {
      if (this.moved.has(entity.id)) this.pose(entity.id);
      this.forget(entity.id);
    }
  }
  private reload(): void {
    this.specs.clear();
    this.moved.clear();
    const { entities, order } = this.ctx.store.getState();
    for (const id of order) if (entities[id]?.state?.motion) this.put(entities[id]);
  }

  /** Ohne `m` zurück in die Ruhelage. */
  private pose(id: string, m?: MotionSpec, v = 0, time = 0, walk: Walk | null = null): void {
    const entity = this.ctx.store.getState().entities[id];
    const node = this.ctx.entityNodes.get(id);
    if (!entity || !node) return;
    node.rotationQuaternion ??= new Quaternion();
    if (m) {
      motionPose(entity.transform, m, v, node.position, node.rotationQuaternion, m.spin ? (m.spin * time) % 360 : 0);
      if (walk) carryAlong(walk, (m.speed ?? 0) * time, node.position, node.rotationQuaternion);
    } else {
      node.position.set(...entity.transform.pos);
      node.rotationQuaternion.set(...entity.transform.rot);
    }
  }

  step(): void {
    if (this.specs.size === 0) return;
    const active = this.ctx.store.getState().mode === 'play' || gameClock.isHeld || this.touring();
    if (!active) {
      for (const id of this.moved) this.pose(id);
      this.moved.clear();
      return;
    }
    const free = gameClock.now() / 1000;
    const times = new Map<string, number | null>();
    for (const [id, { m, walk }] of this.specs) {
      let time: number | null = free;
      if (m.sound) {
        if (!times.has(m.sound)) times.set(m.sound, this.soundTime(m.sound));
        time = times.get(m.sound)!;
      }
      const v = motionValue(m, time);
      if (v === 0 && (time === null || (!walk && !m.spin))) {
        if (this.moved.delete(id)) this.pose(id);
      } else {
        this.pose(id, m, v, time ?? 0, walk);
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
