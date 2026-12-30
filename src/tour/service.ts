/** Abspielen und Exportieren; von Oberfläche und KI-Werkzeugen benutzt. */
import type { Camera } from '@babylonjs/core/Cameras/camera';
import { buildTrack, sampleTrack, type Tour, type TourPose } from '../../shared/tour';
import { hideBuildHelpers } from '../ai/core/capture';
import type { GameContext } from '../core/context';
import { restartSounds } from '../world/sound';
import { applyPose, tourCamera } from './render';
import { tourState } from './state';
import { exportVideo } from './video';

let stopCurrent: (() => void) | null = null;

export function stopTour(): void {
  stopCurrent?.();
}
export function pauseTour(paused: boolean): void {
  const p = tourState.getState().playing;
  if (p) tourState.setState({ playing: { ...p, paused } });
}
export function seekTour(time: number): void {
  const p = tourState.getState().playing;
  if (p) tourState.setState({ playing: { ...p, time: Math.min(p.duration, Math.max(0, time)) } });
}

/** Spielt die Fahrt in der App ab (Echtzeit). Die vorige Kamera kommt danach zurück. */
export function playTour(ctx: GameContext, tour: Tour, from = 0): void {
  stopTour();
  if (tourState.getState().exporting) return;
  const track = buildTrack(tour);
  if (track.duration <= 0) return;
  const { scene, engine } = ctx;
  const camera = tourCamera(scene);
  const previous: Camera | null = scene.activeCamera;
  tourState.setState({ playing: { id: tour.id, time: Math.min(from, track.duration), duration: track.duration, paused: false } });
  restartSounds();
  // Vor den Animationen: Danach hat Babylon die Kamera des Bildes schon gewählt.
  const before = scene.onBeforeAnimationsObservable.add(() => {
    const p = tourState.getState().playing;
    if (!p) return;
    const time = p.paused ? p.time : Math.min(p.duration, p.time + Math.min(0.1, engine.getDeltaTime() / 1000));
    applyPose(camera, sampleTrack(track, time) as TourPose);
    scene.activeCamera = camera;
    if (time !== p.time) tourState.setState({ playing: { ...p, time } });
    if (time >= p.duration && !p.paused) stop();
  });
  const showHelpers = hideBuildHelpers(scene);
  const offMode = ctx.bus.on('mode.changed', () => stop());
  const offWorld = ctx.bus.on('world.loaded', () => stop());
  const stop = () => {
    if (stopCurrent !== stop) return;
    stopCurrent = null;
    scene.onBeforeAnimationsObservable.remove(before);
    offMode();
    offWorld();
    showHelpers();
    if (scene.activeCamera === camera) scene.activeCamera = previous && !previous.isDisposed() ? previous : scene.cameras[0];
    tourState.setState({ playing: null });
  };
  stopCurrent = stop;
}

let controller: AbortController | null = null;
export function cancelExport(): void {
  controller?.abort();
}
export const isBusy = (): boolean => tourState.getState().exporting !== null;

function fileName(world: string, tour: string, ext: string): string {
  const clean = (s: string) => s.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 40);
  return `${clean(world) || 'Insel'}-${clean(tour) || 'Kamerafahrt'}.${ext}`;
}

/** Rendert das Video und bietet es als Download an. Meldet Fehler als Text im Ergebnis, wirft nicht. */
export async function exportTour(ctx: GameContext, tour: Tour, o: { width: number; height: number; fps: number }): Promise<{ ok: boolean; text: string }> {
  if (isBusy()) return { ok: false, text: 'Es läuft schon ein Video-Export.' };
  stopTour();
  controller = new AbortController();
  const startedAt = Date.now();
  tourState.setState({ exporting: { name: tour.name, done: 0, total: 1, startedAt }, lastExport: null });
  // Tasten sollen während des Exports nicht die Figur bewegen oder etwas löschen; Escape bricht ab.
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') cancelExport();
    if (e.key !== 'Tab' && e.key !== 'Enter' && e.key !== ' ') e.stopImmediatePropagation();
  };
  window.addEventListener('keydown', onKey, true);
  let result: { ok: boolean; text: string };
  try {
    const video = await exportVideo(ctx, tour, {
      ...o,
      signal: controller.signal,
      onProgress: (done, total) => tourState.setState({ exporting: { name: tour.name, done, total, startedAt } }),
    });
    const name = fileName(ctx.store.getState().world.metadata.name, tour.name, video.extension);
    const url = URL.createObjectURL(video.blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
    result = { ok: true, text: `Video „${name}“ ist fertig und liegt bei den Downloads (${video.seconds.toFixed(1).replace('.', ',')} s, ${(video.blob.size / 1e6).toFixed(1).replace('.', ',')} MB${video.sound ? ', mit Ton' : ''}).${video.note ? ` ${video.note}` : ''}` };
  } catch (error) {
    const aborted = controller.signal.aborted;
    result = { ok: false, text: aborted ? 'Der Video-Export wurde abgebrochen.' : `Der Video-Export ist fehlgeschlagen: ${(error as Error).message}` };
  } finally {
    window.removeEventListener('keydown', onKey, true);
    controller = null;
  }
  tourState.setState({ exporting: null, lastExport: result.text });
  ctx.bus.emit('ui.toast', { text: result.text, ...(result.ok ? {} : { kind: 'error' as const }) });
  return result;
}
