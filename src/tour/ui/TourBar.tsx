/** Leiste während einer Kamerafahrt (Pause, Zeit, Stopp) und Fortschritt des Video-Exports. */
import { useEffect } from 'react';
import { useStore } from 'zustand';
import { cancelExport, pauseTour, seekTour, stopTour } from '../service';
import { tourState } from '../state';
import './tour.css';

const secs = (n: number) => `${n.toFixed(1).replace('.', ',')} s`;
export function remaining(done: number, total: number, elapsedMs: number): string {
  if (done < 5) return 'Restzeit wird berechnet';
  const s = Math.ceil(((elapsedMs / done) * (total - done)) / 1000);
  return s >= 90 ? `noch etwa ${Math.round(s / 60)} Minuten` : `noch etwa ${s} Sekunden`;
}

export function TourBar(): JSX.Element | null {
  const { playing, exporting } = useStore(tourState);
  const active = !!playing || !!exporting;
  useEffect(() => {
    document.body.classList.toggle('tour-active', active);
    return () => document.body.classList.remove('tour-active');
  }, [active]);
  useEffect(() => {
    if (!playing) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') stopTour();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [!playing]);

  if (exporting) {
    const { done, total, name, startedAt } = exporting;
    return (
      <div className="tour-shield">
        <div className="cp-panel tour-bar" role="dialog" aria-label="Video-Export" data-testid="tour-export-bar">
          <div className="tour-bar-text">
            <b>Video „{name}“ entsteht</b>
            <span className="cp-muted">
              {Math.floor((100 * done) / total)} % · {remaining(done, total, Date.now() - startedAt)} · Tab bitte offen lassen
            </span>
            <progress value={done} max={total} aria-label="Fortschritt" />
          </div>
          <button type="button" className="cp-button" data-testid="tour-export-cancel" onClick={cancelExport}>
            Abbrechen
          </button>
        </div>
      </div>
    );
  }
  if (!playing) return null;
  return (
    <div className="cp-panel tour-bar" data-testid="tour-bar">
      <button type="button" className="cp-button" data-testid="tour-pause" onClick={() => pauseTour(!playing.paused)}>
        {playing.paused ? 'Weiter' : 'Pause'}
      </button>
      <input type="range" min={0} max={playing.duration} step={0.05} value={playing.time} aria-label="Zeit" onPointerDown={() => pauseTour(true)} onChange={(e) => seekTour(Number(e.target.value))} />
      <span className="tour-time">
        {secs(playing.time)} / {secs(playing.duration)}
      </span>
      <button type="button" className="cp-button" data-testid="tour-stop" onClick={stopTour}>
        Beenden
      </button>
    </div>
  );
}
