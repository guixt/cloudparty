/** Kamerafahrten lesen und speichern. Undo nur auf Wunsch (Bauprogramme); meldet `tour.changed`. */
import { TOUR_EXTENSION_KEY, normalizeTours, type Tour } from '../../shared/tour';
import type { EventBus } from '../core/events';
import type { WorldStore } from '../core/store';

export interface TourCtx {
  store: WorldStore;
  bus: EventBus;
}
export function getTours(ctx: Pick<TourCtx, 'store'>): Tour[] {
  return normalizeTours(ctx.store.getState().world.extensions?.[TOUR_EXTENSION_KEY]);
}
export function saveTours(ctx: TourCtx, tours: Tour[], undoable = false): Tour[] {
  const clean = normalizeTours({ tours });
  ctx.store.getState().setExtension(TOUR_EXTENSION_KEY, clean.length > 0 ? { version: 1, tours: clean } : undefined, { undoable });
  ctx.bus.emit('tour.changed', {});
  return clean;
}
/** Ersetzt die Fahrt gleicher id oder hängt sie an. */
export function putTour(ctx: TourCtx, tour: Tour): Tour {
  const tours = getTours(ctx);
  const i = tours.findIndex((t) => t.id === tour.id);
  const next = i < 0 ? [...tours, tour] : tours.map((t, k) => (k === i ? tour : t));
  return saveTours(ctx, next).find((t) => t.id === tour.id) as Tour;
}
export function freeTourId(tours: readonly Tour[]): string {
  for (let n = 1; ; n++) if (!tours.some((t) => t.id === `fahrt${n}`)) return `fahrt${n}`;
}
