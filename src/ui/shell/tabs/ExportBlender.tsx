import { useRef, useState } from 'react';
import { useStore } from 'zustand';
import { buildTrack } from '../../../../shared/tour';
import { getTours } from '../../../tour/api';
import { ANIMATION_LIMITS, applyBlenderReturn, describeBlenderReport, exportForBlender } from '../../../world/export';
import type { Props } from '../types';

export function ExportBlender({ shell }: Props) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [moving, setMoving] = useState(false);
  const [seconds, setSeconds] = useState(() => {
    const longest = Math.max(0, ...getTours(shell.ctx).map((t) => buildTrack(t).duration));
    return Math.min(ANIMATION_LIMITS.seconds.max, Math.ceil(longest) || ANIMATION_LIMITS.seconds.default);
  });
  const [fps, setFps] = useState<number>(ANIMATION_LIMITS.defaultFps);
  const abort = useRef<AbortController | null>(null);
  const selected = useStore(shell.ctx.store, (s) => s.selectedIds);
  const run = async (selectionOnly: boolean, withScript: boolean) => {
    setBusy(true);
    setNote(moving ? 'Bewegungen werden aufgezeichnet …' : '');
    abort.current = new AbortController();
    try {
      const res = await exportForBlender(shell.ctx, { ids: selectionOnly ? selected : undefined, withScript, animation: moving ? { seconds, fps, signal: abort.current.signal, onProgress: (done, total) => setNote(`Bewegungen werden aufgezeichnet: ${Math.round((done / total) * 100)} %`) } : undefined });
      const skipped = res.skipped.length > 0 ? ` ${res.skipped.length} Objekte ohne Entsprechung (Licht, Wasser, Spiegel) wurden ausgelassen.` : '';
      setNote(`${res.entities} Objekte exportiert${res.animation ? `, davon ${res.animation.objects} bewegt (${res.animation.seconds} s)` : ''}.${skipped}`);
    } catch (e) {
      setNote('');
      shell.ctx.bus.emit('ui.toast', { text: e instanceof Error ? e.message : 'Export fehlgeschlagen.', kind: 'error' });
    } finally {
      abort.current = null;
      setBusy(false);
    }
  };
  const importBack = async (file: File | undefined) => {
    if (!file) return;
    try {
      setNote(describeBlenderReport(applyBlenderReturn(shell.ctx, await file.text())));
    } catch (e) {
      shell.ctx.bus.emit('ui.toast', { text: e instanceof Error ? e.message : 'Übernahme fehlgeschlagen.', kind: 'error' });
    }
  };
  return (
    <div className="cps-export" data-testid="export-blender">
      <div className="cp-label">Export nach Blender</div>
      <label className="cp-row" title="Nimmt auf, was sich in der Welt bewegt: Schaukeln, Karussell, Spaziergänger, Skripte. Reaktionen auf Klicks und Tasten gibt es in Blender nicht.">
        <input type="checkbox" checked={moving} disabled={busy} data-testid="export-motion" onChange={(e) => setMoving(e.target.checked)} />
        Bewegungen als Animation mitnehmen
      </label>
      {moving && (
        <div className="cp-row">
          <label className="cp-row">Sekunden <input className="cp-input" style={{ width: 70 }} type="number" min={ANIMATION_LIMITS.seconds.min} max={ANIMATION_LIMITS.seconds.max} value={seconds} disabled={busy} data-testid="export-seconds" onChange={(e) => setSeconds(Math.min(ANIMATION_LIMITS.seconds.max, Math.max(ANIMATION_LIMITS.seconds.min, Number(e.target.value) || ANIMATION_LIMITS.seconds.default)))} /></label>
          <label className="cp-row">Bilder/s <select className="cp-select" value={fps} disabled={busy} onChange={(e) => setFps(Number(e.target.value))}>{ANIMATION_LIMITS.fps.map((n) => <option key={n}>{n}</option>)}</select></label>
          {busy && <button className="cp-button" onClick={() => abort.current?.abort()}>Abbrechen</button>}
        </div>
      )}
      <div className="cp-row">
        <button className="cp-button" disabled={busy} data-testid="export-glb" onClick={() => void run(false, false)}>
          Alles als .glb
        </button>
        <button className="cp-button" disabled={busy} data-testid="export-glb-script" title="Zusätzlich ein Blender-Skript, das Sammlungen, Sonne, Himmel und Kamera einrichtet" onClick={() => void run(false, true)}>
          .glb + Blender-Skript
        </button>
        {selected.length > 0 && (
          <button className="cp-button" disabled={busy} data-testid="export-glb-selection" onClick={() => void run(true, true)}>
            Nur Auswahl ({selected.length})
          </button>
        )}
      </div>
      <div className="cp-label">Rückabgleich aus Blender</div>
      <div className="cp-row">
        <label className="cp-button" title="JSON-Datei des Rückgabe-Skripts: übernimmt Lage, Rotation, Skalierung und Grundfarbe (ein Undo-Schritt)">
          Änderungen aus Blender übernehmen
          <input
            type="file"
            accept=".json,application/json"
            data-testid="import-blender-return"
            style={{ display: 'none' }}
            onChange={(e) => {
              void importBack(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
      </div>
      {note && <p className="cp-muted" data-testid="export-note">{note}</p>}
    </div>
  );
}
