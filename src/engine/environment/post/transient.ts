/**
 * Aufnahmekameras (KI-Screenshots) tragen dieses Namenspräfix. Der Name steht schon fest, wenn Babylon
 * die Kamera im Konstruktor anmeldet und `onNewCameraAddedObservable` auslöst – Metadaten wären da noch nicht gesetzt.
 * Zusatzeffekte (Look-Shader, SSAO) lassen solche Kameras aus; die Haupt-Pipeline hängt sie an, damit Screenshots
 * dieselbe Belichtung haben wie das Spielbild. Mit dem Präfix FULL_TRANSIENT_CAMERA_PREFIX bekommen sie auch SSAO und
 * Look-Shader (Aufnahme über die Haupt-Leinwand) und werden beim Entsorgen wieder abgehängt.
 */
import type { Camera } from '@babylonjs/core/Cameras/camera';

export const TRANSIENT_CAMERA_PREFIX = 'cp.transient.';

export const FULL_TRANSIENT_CAMERA_PREFIX = `${TRANSIENT_CAMERA_PREFIX}full.`;

/** Kurzlebig UND ohne Zusatzeffekte. */
export function isBareCamera(camera: Camera): boolean {
  return isTransientCamera(camera) && !camera.name.startsWith(FULL_TRANSIENT_CAMERA_PREFIX);
}

export function isTransientCamera(camera: Camera): boolean {
  return camera.name.startsWith(TRANSIENT_CAMERA_PREFIX);
}
