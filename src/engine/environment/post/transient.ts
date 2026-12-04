/**
 * Kurzlebige Kameras (z. B. für KI-Screenshots) tragen dieses Namenspräfix. Der Name steht schon fest, wenn Babylon
 * die Kamera im Konstruktor anmeldet und `onNewCameraAddedObservable` auslöst – Metadaten wären da noch nicht gesetzt.
 * Zusatzeffekte (Look-Shader, SSAO) lassen solche Kameras aus; die Haupt-Pipeline hängt sie an, damit Screenshots
 * dieselbe Belichtung haben wie das Spielbild.
 */
import type { Camera } from '@babylonjs/core/Cameras/camera';

export const TRANSIENT_CAMERA_PREFIX = 'cp.transient.';

export function isTransientCamera(camera: Camera): boolean {
  return camera.name.startsWith(TRANSIENT_CAMERA_PREFIX);
}
