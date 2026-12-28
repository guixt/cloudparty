/** Laufender Zustand der Kamerafahrten (nicht gespeichert): Abspielen, Export, gewählte Fahrt. */
import { createStore } from 'zustand/vanilla';

export interface ExportStatus {
  name: string;
  done: number;
  total: number;
  startedAt: number;
}
export interface TourState {
  selected: string | null;
  showPath: boolean;
  playing: { id: string; time: number; duration: number; paused: boolean } | null;
  exporting: ExportStatus | null;
  /** Ergebnis des letzten Exports als Satz (für Oberfläche und KI). */
  lastExport: string | null;
}
export const tourState = createStore<TourState>(() => ({ selected: null, showPath: true, playing: null, exporting: null, lastExport: null }));
