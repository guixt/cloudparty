/** Bahn der gewählten Kamerafahrt im Baumodus: Linie, Stationen als Kugeln, Blickrichtung als kurzer Strich. Nicht klickbar, nicht in Aufnahmen. */
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreateTube } from '@babylonjs/core/Meshes/Builders/tubeBuilder';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { TOUR_EXTENSION_KEY, buildTrack, direction, sampleTrack, type TourPose } from '../../shared/tour';
import type { GameContext } from '../core/context';
import { markBuildOnly } from '../world/entities/parts';
import { getTours } from './api';
import { tourState } from './state';

export class TourPath {
  private offs: (() => void)[] = [];
  private meshes: Mesh[] = [];
  private materials: StandardMaterial[] = [];

  constructor(private readonly ctx: GameContext) {}

  attach(): void {
    const { bus, store } = this.ctx;
    this.offs.push(
      bus.on('mode.changed', () => this.sync()),
      store.subscribe((s, prev) => {
        if (s.world.extensions?.[TOUR_EXTENSION_KEY] !== prev.world.extensions?.[TOUR_EXTENSION_KEY]) this.sync();
      }),
      tourState.subscribe((s, prev) => {
        if (s.selected !== prev.selected || s.showPath !== prev.showPath || !s.playing !== !prev.playing) this.sync();
      }),
    );
    this.sync();
  }

  private material(name: string, color: string): StandardMaterial {
    const m = new StandardMaterial(name, this.ctx.scene);
    m.disableLighting = true;
    m.emissiveColor = Color3.FromHexString(color);
    m.fogEnabled = false;
    this.materials.push(m);
    return m;
  }
  private add(mesh: Mesh, material: StandardMaterial): void {
    mesh.material = material;
    mesh.renderingGroupId = 1;
    mesh.isPickable = false;
    mesh.receiveShadows = false;
    markBuildOnly(this.ctx, mesh);
    for (const layer of this.ctx.scene.effectLayers ?? []) (layer as { addExcludedMesh?(m: Mesh): void }).addExcludedMesh?.(mesh);
    this.meshes.push(mesh);
  }

  private sync(): void {
    this.clear();
    const { selected, showPath, playing } = tourState.getState();
    const tour = getTours(this.ctx).find((t) => t.id === selected);
    if (!tour || !showPath || playing || this.ctx.store.getState().mode !== 'build') return;
    const { scene } = this.ctx;
    const line = this.material('tour.line', '#ffb020');
    const view = this.material('tour.view', '#37b6ff');
    const track = buildTrack(tour);
    track.shots.forEach((shot, n) => {
      const [t0, t1] = [shot[0].t, shot[shot.length - 1].t];
      const steps = Math.min(200, Math.max(2, (shot.length - 1) * 12));
      const points: Vector3[] = [];
      for (let i = 0; i <= steps; i++) {
        const p = new Vector3(...(sampleTrack(track, Math.min(t0 + ((t1 - t0) * i) / steps, t1 - (n < track.shots.length - 1 ? 1e-4 : 0))) as TourPose).pos);
        if (points.length === 0 || Vector3.Distance(points[points.length - 1], p) > 0.02) points.push(p);
      }
      if (points.length > 1) this.add(CreateTube(`tour.path${n}`, { path: points, radius: 0.025, tessellation: 6 }, scene), line);
    });
    tour.stops.forEach((s, i) => {
      const ball = CreateSphere(`tour.stop${i}`, { diameter: 0.2, segments: 8 }, scene);
      ball.position.set(...s.pos);
      this.add(ball, line);
      const d = direction(s);
      const from = new Vector3(...s.pos);
      this.add(CreateTube(`tour.view${i}`, { path: [from, from.add(new Vector3(...d).scale(0.6))], radiusFunction: (k) => (k === 0 ? 0.02 : 0.06), tessellation: 6 }, scene), view);
    });
  }

  private clear(): void {
    for (const m of this.meshes.splice(0)) m.dispose();
    for (const m of this.materials.splice(0)) m.dispose();
  }
  dispose(): void {
    for (const off of this.offs.splice(0)) off();
    this.clear();
  }
}
