/** Baukamera auf eine Zone des Bauplans richten: Blickrichtung bleibt, aber mindestens schräg von oben. */
import type { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { polygonBounds, type SiteLevel, type SiteZone } from '../../../shared/site';

/** Größter Winkel gegen die Senkrechte, bei dem der Grundriss noch lesbar ist. */
const MAX_BETA = 0.75;

export function focusZone(camera: ArcRotateCamera, zone: SiteZone, level: SiteLevel): void {
  const { min, max } = polygonBounds(zone.polygon);
  const { alpha, beta } = camera;
  camera.setTarget(new Vector3((min[0] + max[0]) / 2, level.floorY, (min[1] + max[1]) / 2));
  camera.alpha = alpha;
  camera.beta = Math.min(beta, MAX_BETA);
  camera.radius = Math.min(camera.upperRadiusLimit ?? 160, Math.max(4, Math.hypot(max[0] - min[0], max[1] - min[1]) * 1.6));
}
