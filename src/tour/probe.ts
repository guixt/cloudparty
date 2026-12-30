/** Strahlentests gegen die gebauten Objekte: Fährt die Kamera durch etwas, kommt sie zu nah heran, ist der Blick verstellt? */
import { Ray } from '@babylonjs/core/Culling/ray';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { buildTrack, direction, distance, sampleTrack, type Tour, type TourPose } from '../../shared/tour';
import type { Vec3 } from '../../shared/types';
import type { GameContext } from '../core/context';
import { isBuildOnly } from '../world/entities/parts';

type ProbeCtx = Pick<GameContext, 'scene' | 'entityNodes' | 'store'>;
export interface Hit {
  distance: number;
  id: string | null;
}
export interface Probe {
  /** Nächstes Objekt in Richtung `dir` (Länge 1) bis `max` Meter, sonst null. */
  cast(from: Vec3, dir: Vec3, max: number): Hit | null;
  /** Kleinster Abstand zu einem Objekt ringsum, höchstens `max`. */
  clearance(at: Vec3, max: number): Hit | null;
}

const RING: Vec3[] = [
  ...Array.from({ length: 8 }, (_, i): Vec3 => [Math.sin((i * Math.PI) / 4), 0, Math.cos((i * Math.PI) / 4)]),
  [0, 1, 0],
  [0, -1, 0],
];

export function createProbe(ctx: ProbeCtx): Probe {
  const items: { mesh: AbstractMesh; id: string | null; min: Vector3; max: Vector3 }[] = [];
  const add = (mesh: AbstractMesh, id: string | null) => {
    if (mesh.isDisposed() || !mesh.isEnabled() || !mesh.isVisible || isBuildOnly(mesh) || mesh.getTotalVertices() === 0) return;
    mesh.computeWorldMatrix(true);
    const box = mesh.getBoundingInfo().boundingBox;
    items.push({ mesh, id, min: box.minimumWorld.clone(), max: box.maximumWorld.clone() });
  };
  for (const [id, node] of ctx.entityNodes) {
    if ('getTotalVertices' in node) add(node as AbstractMesh, id);
    for (const mesh of node.getChildMeshes(false)) add(mesh, id);
  }
  for (const mesh of ctx.scene.meshes) if ((mesh.metadata as { isGround?: boolean } | null)?.isGround) add(mesh, null);

  const cast = (from: Vec3, dir: Vec3, max: number): Hit | null => {
    const ray = new Ray(new Vector3(...from), new Vector3(...dir), max);
    let best: Hit | null = null;
    for (const it of items) {
      if (!ray.intersectsBoxMinMax(it.min, it.max, 0.001)) continue;
      const hit = ray.intersectsMesh(it.mesh, false);
      if (hit.hit && hit.distance <= max && (!best || hit.distance < best.distance)) best = { distance: hit.distance, id: it.id };
    }
    return best;
  };
  return {
    cast,
    clearance(at, max) {
      let best: Hit | null = null;
      for (const d of RING) {
        const hit = cast(at, d, max);
        if (hit && (!best || hit.distance < best.distance)) best = hit;
      }
      return best;
    },
  };
}

export interface PathIssue {
  kind: 'through' | 'close' | 'blocked';
  from: number;
  to: number;
  /** Zuletzt erreichte Station (ab 0). */
  stop: number;
  what: string;
}
const NEAR = 0.2;
const VIEW = 0.6;
const STEP = 0.2;
const MAX_SAMPLES = 900;

export function pathIssues(ctx: ProbeCtx, tour: Tour, probe: Probe = createProbe(ctx)): PathIssue[] {
  const track = buildTrack(tour);
  const entities = ctx.store.getState().entities;
  const label = (id: string | null) => {
    const e = id ? entities[id] : undefined;
    return e ? `„${e.groupName ? `${e.groupName}${e.name && e.name !== e.groupName ? ` (${e.name})` : ''}` : e.name ?? id}“` : 'den Boden der Insel';
  };
  const out: PathIssue[] = [];
  const note = (kind: PathIssue['kind'], t: number, stop: number, id: string | null) => {
    const what = label(id);
    const open = [...out].reverse().find((i) => i.kind === kind && i.what === what);
    if (open && t - open.to <= 0.6) open.to = t;
    else out.push({ kind, from: t, to: t, stop, what });
  };
  // Zeitschritte fein genug für den Weg; bei langen Fahrten gleichmäßig gröber.
  const dt = Math.max(1 / 30, track.duration / 6000);
  let last: TourPose | null = null;
  let samples = 0;
  for (let t = 0; t <= track.duration + 1e-6 && samples < MAX_SAMPLES; t += dt) {
    const p = sampleTrack(track, t);
    if (!p) break;
    const cut = !last || last.shot !== p.shot;
    const moved = last && !cut ? distance(last.pos, p.pos) : 0;
    const turned = last && !cut ? distance(direction(last), direction(p)) : 0;
    if (!cut && moved < STEP && turned < 0.2) continue;
    samples++;
    if (last && !cut && moved > 1e-4) {
      const dir = p.pos.map((v, i) => (v - (last as TourPose).pos[i]) / moved) as Vec3;
      const hit = probe.cast(last.pos, dir, moved);
      if (hit) note('through', t, p.stop, hit.id);
      else {
        const near = probe.clearance(p.pos, NEAR);
        if (near) note('close', t, p.stop, near.id);
      }
    }
    const ahead = probe.cast(p.pos, direction(p), Math.min(VIEW, distance(p.pos, p.target)));
    if (ahead) note('blocked', t, p.stop, ahead.id);
    last = p;
  }
  return out;
}
