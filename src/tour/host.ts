/** Verbindung der KI-Werkzeuge zur laufenden App (Szene, Aufnahme, Export); fehlt in Tests ohne Szene. */
import type { Tour } from '../../shared/tour';
import type { GameContext } from '../core/context';
import { createProbe, pathIssues, type PathIssue, type Probe } from './probe';
import { exportTour, isBusy, stopTour } from './service';
import { renderSheet } from './sheet';
import { tourState, type ExportStatus } from './state';

export interface TourHost {
  probe(): Probe;
  issues(tour: Tour): PathIssue[];
  sheet(tour: Tour, count: number, range?: [number, number]): Promise<{ image: string; times: number[] }>;
  /** Startet den Export, ohne auf sein Ende zu warten. false = es läuft schon einer. */
  startExport(tour: Tour, o: { width: number; height: number; fps: number }): boolean;
  exportStatus(): { running: ExportStatus | null; last: string | null };
}

export function createTourHost(ctx: GameContext): TourHost {
  return {
    probe: () => createProbe(ctx),
    issues: (tour) => pathIssues(ctx, tour),
    sheet: (tour, count, range) => {
      stopTour();
      return renderSheet(ctx, tour, count, range);
    },
    startExport: (tour, o) => {
      if (isBusy()) return false;
      void exportTour(ctx, tour, o);
      return true;
    },
    exportStatus: () => ({ running: tourState.getState().exporting, last: tourState.getState().lastExport }),
  };
}
