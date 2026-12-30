/** Vorschaubogen: mehrere Bilder entlang der Fahrt in einem Bild, mit Zeit und Station beschriftet. */
import { buildTrack, sampleTrack, type Tour, type TourPose, type TourTrack } from '../../shared/tour';
import type { GameContext } from '../core/context';
import { openRenderSession, yieldNow } from './render';

export const SHEET_MAX = 12;
const CELL = { w: 400, h: 225 };

/** Zeitpunkte: jede Station und die Mitte jeder Fahrt; bei zu vielen gleichmäßig ausgedünnt. */
export function sheetTimes(track: TourTrack, max: number, range?: [number, number]): number[] {
  const times: number[] = [];
  for (const shot of track.shots) {
    shot.forEach((k, i) => {
      if (i > 0 && shot[i - 1].stop === k.stop) return; // Ende einer Haltezeit: gleiches Bild
      const before = shot[i - 1];
      if (before) times.push((before.t + k.t) / 2);
      // Am Schnitt gilt genau zu dieser Zeit schon die nächste Einstellung.
      const last = i === shot.length - 1 && shot !== track.shots[track.shots.length - 1];
      times.push(last ? Math.max(shot[0].t, k.t - 0.01) : k.t);
    });
  }
  const list = range ? times.filter((t) => t >= range[0] - 1e-6 && t <= range[1] + 1e-6) : times;
  if (list.length <= max) return list;
  return Array.from({ length: max }, (_, i) => list[Math.round((i * (list.length - 1)) / Math.max(1, max - 1))]);
}

/** Liefert ein Base64-JPEG (ohne Präfix) und die gezeigten Zeitpunkte. */
export async function renderSheet(ctx: GameContext, tour: Tour, max = 9, range?: [number, number]): Promise<{ image: string; times: number[] }> {
  const track = buildTrack(tour);
  const times = sheetTimes(track, Math.min(SHEET_MAX, max), range);
  if (times.length === 0) throw new Error('Die Kamerafahrt hat keine Stationen in diesem Bereich.');
  const cols = times.length <= 4 ? 2 : 3;
  const out = document.createElement('canvas');
  out.width = cols * CELL.w;
  out.height = Math.ceil(times.length / cols) * CELL.h;
  const g = out.getContext('2d') as CanvasRenderingContext2D;
  const session = await openRenderSession(ctx, CELL.w * 2, CELL.h * 2, 'Gerade entstehen Vorschaubilder einer Kamerafahrt. Versuche es gleich noch einmal.');
  try {
    for (const [i, t] of times.entries()) {
      const pose = sampleTrack(track, t) as TourPose;
      await session.frame(pose, 0, true);
      const x = (i % cols) * CELL.w;
      const y = Math.floor(i / cols) * CELL.h;
      g.drawImage(session.canvas, x, y, CELL.w, CELL.h);
      const label = `${t.toFixed(1).replace('.', ',')} s · Station ${pose.stop + 1}`;
      g.font = 'bold 15px sans-serif';
      g.fillStyle = 'rgba(0,0,0,0.65)';
      g.fillRect(x, y, g.measureText(label).width + 14, 24);
      g.fillStyle = '#fff';
      g.fillText(label, x + 7, y + 17);
      await yieldNow();
    }
  } finally {
    session.close();
  }
  return { image: out.toDataURL('image/jpeg', 0.8).split(',')[1], times };
}
