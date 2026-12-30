/**
 * Bewegungen für Blender aufzeichnen: Die Spieluhr läuft Bild für Bild weiter, danach werden aus den Lagen der Objekte
 * Schlüsselbilder. So landet jede Bewegung im Export, gleich ob sie aus `motion`, einem Skript oder der Physik kommt.
 */
import { Animation } from '@babylonjs/core/Animations/animation';
import { AnimationGroup } from '@babylonjs/core/Animations/animationGroup';
import { Quaternion, Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import type { Tour, TourPose } from '../../../shared/tour';
import { buildTrack, sampleTrack } from '../../../shared/tour';

export const ANIMATION_LIMITS = { seconds: { min: 1, max: 300, default: 10 }, fps: [24, 25, 30] as readonly number[], defaultFps: 30 } as const;
export const ANIMATION_NAME = 'Cloudparty';

/** Werte eines Kanals, `width` Zahlen je Bild. */
export interface Channel {
  width: number;
  data: number[];
}
/** Lagen eines Objekts über die Zeit; ein Kanal fehlt, wenn er sich nicht ändert. */
export interface NodeTrack {
  position?: Channel;
  rotation?: Channel;
  scaling?: Channel;
}
const TOLERANCE = { position: 0.002, rotation: 0.0015, scaling: 0.002 } as const;
type Kind = keyof typeof TOLERANCE;
const KINDS: Kind[] = ['position', 'rotation', 'scaling'];

/**
 * Bilder, die als Schlüssel reichen, damit dazwischen gerade verbunden höchstens `tolerance` Fehler entsteht
 * (Douglas-Peucker, ohne Rekursion). Drehungen zählen ihre vier Zahlen; vorher auf gleiches Vorzeichen bringen.
 */
export function keyFrames({ width, data }: Channel, tolerance: number): number[] {
  const last = data.length / width - 1;
  if (last < 1) return [0];
  const keep = new Set([0, last]);
  const stack: [number, number][] = [[0, last]];
  while (stack.length > 0) {
    const [a, b] = stack.pop()!;
    let worst = tolerance;
    let at = -1;
    for (let i = a + 1; i < b; i++) {
      const t = (i - a) / (b - a);
      for (let k = 0; k < width; k++) {
        const line = data[a * width + k] * (1 - t) + data[b * width + k] * t;
        const off = Math.abs(line - data[i * width + k]);
        if (off > worst) { worst = off; at = i; }
      }
    }
    if (at > 0) { keep.add(at); stack.push([a, at], [at, b]); }
  }
  return [...keep].sort((x, y) => x - y);
}

/** Sammelt die Lagen; merkt sich nur Kanäle, die sich wirklich ändern. */
export class MotionRecorder {
  private frames = 0;
  private readonly first = new Map<string, Record<Kind, number[]>>();
  readonly tracks = new Map<string, NodeTrack>();

  constructor(private readonly nodes: ReadonlyMap<string, TransformNode>) {}

  private read(n: TransformNode): Record<Kind, number[]> {
    const q = n.rotationQuaternion ?? Quaternion.FromEulerVector(n.rotation);
    // Gerundet gespeicherte Drehungen haben nicht genau Länge 1; ohne Normieren sähe jede davon wie eine Bewegung aus
    const l = Math.hypot(q.x, q.y, q.z, q.w) || 1;
    return { position: [n.position.x, n.position.y, n.position.z], rotation: [q.x / l, q.y / l, q.z / l, q.w / l], scaling: [n.scaling.x, n.scaling.y, n.scaling.z] };
  }
  sample(): void {
    for (const [id, node] of this.nodes) {
      if (node.isDisposed()) continue;
      const now = this.read(node);
      const first = this.first.get(id);
      if (!first) { this.first.set(id, now); continue; }
      for (const kind of KINDS) {
        const v = now[kind];
        const track = this.tracks.get(id);
        let channel = track?.[kind];
        if (!channel) {
          const same = kind === 'rotation' ? Math.abs(v.reduce((s, x, i) => s + x * first[kind][i], 0)) > 1 - 1e-9 : v.every((x, i) => Math.abs(x - first[kind][i]) < 1e-5);
          if (same) continue;
          channel = { width: v.length, data: [] };
          for (let i = 0; i < this.frames; i++) channel.data.push(...first[kind]);
          this.tracks.set(id, { ...track, [kind]: channel });
        }
        if (kind === 'rotation') {
          const w = channel.data;
          // q und −q sind dieselbe Drehung; der kürzere Weg gilt
          if (v.reduce((s, x, i) => s + x * w[w.length - 4 + i], 0) < 0) v.forEach((x, i) => { v[i] = -x; });
        }
        channel.data.push(...v);
      }
    }
    this.frames++;
    // Zwischendurch entfernte Objekte: letzte Lage halten
    for (const track of this.tracks.values()) for (const kind of KINDS) {
      const c = track[kind];
      while (c && c.data.length < this.frames * c.width) c.data.push(...c.data.slice(-c.width));
    }
  }
  get count(): number {
    return this.frames;
  }
}

/** Baut die Animation in der Szene (nur für den Export; danach `dispose`). `shift`: Lage der Eltern-Gruppe. */
export function buildAnimationGroup(scene: Scene, tracks: ReadonlyMap<string, NodeTrack>, nodes: ReadonlyMap<string, TransformNode>, fps: number, shift: (id: string) => Vector3 | undefined): AnimationGroup {
  const group = new AnimationGroup(ANIMATION_NAME, scene);
  for (const [id, track] of tracks) {
    const node = nodes.get(id);
    if (!node) continue;
    const d = shift(id);
    for (const kind of KINDS) {
      const c = track[kind];
      if (!c) continue;
      const turn = kind === 'rotation';
      const property = turn ? 'rotationQuaternion' : kind;
      const animation = new Animation(`${id}.${property}`, property, fps, turn ? Animation.ANIMATIONTYPE_QUATERNION : Animation.ANIMATIONTYPE_VECTOR3, Animation.ANIMATIONLOOPMODE_CYCLE);
      const at = (i: number) => {
        const v = c.data.slice(i * c.width, (i + 1) * c.width);
        if (turn) return new Quaternion(v[0], v[1], v[2], v[3]);
        return kind === 'position' && d ? new Vector3(v[0] - d.x, v[1] - d.y, v[2] - d.z) : new Vector3(v[0], v[1], v[2]);
      };
      animation.setKeys(keyFrames(c, TOLERANCE[kind]).map((frame) => ({ frame, value: at(frame) })));
      group.addTargetedAnimation(animation, node);
      // Standbild = erstes Bild
      if (turn) node.rotationQuaternion = at(0) as Quaternion;
      else node[kind as 'position' | 'scaling'].copyFrom(at(0) as Vector3);
    }
  }
  return group;
}

export interface CameraPath {
  id: string;
  name: string;
  fps: number;
  /** Je Bild: Ort (3), Blickziel (3) in Blender-Koordinaten, senkrechter Bildwinkel in Grad. */
  frames: number[][];
}
const r = (n: number) => Math.round(n * 1e4) / 1e4 + 0;
/** Kamerafahrt als Bilder in Blender-Koordinaten (−x, −z, y). */
export function cameraPath(tour: Tour, fps: number): CameraPath | null {
  const track = buildTrack(tour);
  if (tour.stops.length === 0) return null;
  const count = Math.max(1, Math.round(track.duration * fps) + 1);
  const frames = Array.from({ length: count }, (_, i) => {
    const p = sampleTrack(track, i / fps) as TourPose;
    return [-p.pos[0], -p.pos[2], p.pos[1], -p.target[0], -p.target[2], p.target[1], p.fov].map(r);
  });
  return { id: tour.id, name: tour.name, fps, frames };
}
