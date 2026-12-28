/** Kamerafahrten im Inspektor (nichts ausgewählt, Baumodus): Stationen setzen und ändern, abspielen, prüfen, Video speichern. */
import type { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { useStore } from 'zustand';
import { TOUR_EXTENSION_KEY, TOUR_LIMITS, buildTrack, comfortableSeconds, normalizeStop, normalizeTours, orbitStops, type Tour, type TourStop } from '../../../shared/tour';
import type { Vec3 } from '../../../shared/types';
import { issueLines } from '../../ai/core/tourTools';
import { Field, NumField, Section, TextField } from '../../build/fields';
import { runtime } from '../../build/runtime';
import type { GameContext } from '../../core/context';
import { getSite } from '../../site/core/api';
import { freeTourId, getTours, putTour, saveTours } from '../api';
import { createProbe, pathIssues } from '../probe';
import { exportTour, playTour } from '../service';
import { renderSheet } from '../sheet';
import { tourState } from '../state';
import { roomStops } from '../templates';
import './tour.css';

export const VIDEO_SIZES = [
  { id: '720', label: 'HD (1280 × 720)', width: 1280, height: 720 },
  { id: '1080', label: 'Full HD (1920 × 1080)', width: 1920, height: 1080 },
  { id: '2160', label: '4K (3840 × 2160), dauert lange', width: 3840, height: 2160 },
  { id: 'hoch', label: 'Hochkant (1080 × 1920)', width: 1080, height: 1920 },
] as const;

const secs = (n: number) => `${String(Math.round(n * 10) / 10).replace('.', ',')} s`;

/** Aktuelle Baukamera als Station: genau das, was gerade zu sehen ist. */
function currentView(ctx: GameContext): Pick<TourStop, 'pos' | 'target' | 'fov'> | null {
  const camera = ctx.scene.activeCamera as ArcRotateCamera | null;
  if (!camera) return null;
  const pos = camera.globalPosition;
  const dir = camera.getDirection(new Vector3(0, 0, 1));
  const reach = Math.max(1, camera.radius ?? 5);
  const fov = Math.min(TOUR_LIMITS.fov.max, Math.max(TOUR_LIMITS.fov.min, Math.round((camera.fov * 180) / Math.PI)));
  return { pos: [pos.x, pos.y, pos.z], target: [pos.x + dir.x * reach, pos.y + dir.y * reach, pos.z + dir.z * reach], fov };
}

export function TourSection({ ctx }: { ctx: GameContext }): JSX.Element {
  const raw = useStore(ctx.store, (s) => s.world.extensions?.[TOUR_EXTENSION_KEY]);
  const tours = useMemo(() => normalizeTours(raw), [raw]);
  const { selected, showPath } = useStore(tourState);
  const [editing, setEditing] = useState<number | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [issues, setIssues] = useState<string[] | null>(null);
  const [sheet, setSheet] = useState<string | null>(null);
  const [large, setLarge] = useState(false);
  const [working, setWorking] = useState(false);
  const [size, setSize] = useState<string>('1080');
  const [fps, setFps] = useState(30);
  const tour = tours.find((t) => t.id === selected) ?? null;
  const track = useMemo(() => (tour ? buildTrack(tour) : null), [tour]);
  const toast = (text: string, kind?: 'error') => ctx.bus.emit('ui.toast', { text, ...(kind ? { kind } : {}) });

  const reset = () => {
    setEditing(null);
    setConfirming(false);
    setIssues(null);
    setSheet(null);
    setLarge(false);
  };
  const choose = (id: string | null) => {
    reset();
    tourState.setState({ selected: id });
  };
  /** Vom gespeicherten Stand ausgehen: Die KI kann die Fahrt gleichzeitig ändern. */
  const change = (fn: (stops: TourStop[]) => TourStop[], more: Partial<Tour> = {}) => {
    const now = getTours(ctx).find((t) => t.id === selected);
    if (!now) return;
    setIssues(null);
    setSheet(null);
    putTour(ctx, { ...now, ...more, stops: fn(now.stops) });
  };
  const patch = (i: number, p: Partial<TourStop>) => change((stops) => stops.map((s, k) => (k === i ? { ...s, ...p } : s)));
  const create = (name: string, stops: TourStop[]) => {
    const all = getTours(ctx);
    if (all.length >= TOUR_LIMITS.tours) return toast(`Mehr als ${TOUR_LIMITS.tours} Kamerafahrten sind nicht möglich.`, 'error');
    choose(putTour(ctx, { id: freeTourId(all), name, curve: 'soft', stops }).id);
  };
  const addStop = () => {
    const view = currentView(ctx);
    if (!view || !tour) return;
    if (tour.stops.length >= TOUR_LIMITS.stops) return toast(`Mehr als ${TOUR_LIMITS.stops} Stationen sind nicht möglich.`, 'error');
    change((stops) => {
      const last = stops[stops.length - 1];
      const stop = normalizeStop({ ...view, seconds: last ? comfortableSeconds(last, view, 2) : 3 });
      return stop ? [...stops, stop] : stops;
    });
  };
  const showStop = (s: TourStop) => {
    const cam = runtime.camera;
    if (!cam?.isActive) return;
    cam.camera.setTarget(new Vector3(...s.target));
    cam.camera.setPosition(new Vector3(...s.pos));
  };
  const orbit = () => {
    const { entities, order } = ctx.store.getState();
    const points = order.map((id) => entities[id]?.transform.pos).filter((p): p is Vec3 => !!p);
    if (points.length === 0) return create('Rundflug', orbitStops({ center: [0, 1, 0], size: 8 }));
    // Mitte und Ausdehnung ohne Ausreißer am Rand der Insel.
    const mid = (n: number) => points.map((p) => p[n]).sort((a, b) => a - b)[Math.floor(points.length / 2)];
    const center: Vec3 = [mid(0), Math.max(1, mid(1)), mid(2)];
    const far = points.map((p) => Math.hypot(p[0] - center[0], p[2] - center[2])).sort((a, b) => a - b);
    create('Rundflug', orbitStops({ center, size: Math.max(3, far[Math.floor(far.length * 0.8)]) }));
  };
  const rooms = () => {
    const { stops, skipped } = roomStops(getSite(ctx), createProbe(ctx));
    if (stops.length === 0) return toast('In keinem Raum gibt es einen freien Standpunkt für die Kamera.', 'error');
    create('Rundgang', stops);
    if (skipped.length > 0) toast(`Ohne freien Standpunkt: ${skipped.join(', ')}`);
  };
  const check = async () => {
    if (!tour) return;
    setWorking(true);
    setIssues(issueLines(tour, pathIssues(ctx, tour)));
    try {
      setSheet((await renderSheet(ctx, tour, 9)).image);
    } catch (error) {
      toast((error as Error).message, 'error');
    } finally {
      setWorking(false);
    }
  };
  const save = () => {
    const s = VIDEO_SIZES.find((v) => v.id === size) ?? VIDEO_SIZES[1];
    if (tour) void exportTour(ctx, tour, { width: s.width, height: s.height, fps });
  };
  const hasRooms = getSite(ctx).zones.length > 0;
  const ready = !!track && track.duration > 0;

  return (
    <Section title={tours.length > 0 ? `Kamerafahrten (${tours.length})` : 'Kamerafahrten'} open={tours.length > 0}>
      {tours.length > 0 && (
        <select className="cp-select" data-testid="tour-select" aria-label="Kamerafahrt wählen" value={tour?.id ?? ''} onChange={(e) => choose(e.target.value || null)}>
          <option value="">Fahrt wählen …</option>
          {tours.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name} ({secs(buildTrack(t).duration)})
            </option>
          ))}
        </select>
      )}
      <div className="tour-buttons">
        <button type="button" className="cp-button" data-testid="tour-new" onClick={() => create('Kamerafahrt', [])}>
          Neue Fahrt
        </button>
        <button type="button" className="cp-button" data-testid="tour-orbit" onClick={orbit}>
          Rundflug
        </button>
        {hasRooms && (
          <button type="button" className="cp-button" data-testid="tour-rooms" onClick={rooms}>
            Alle Räume
          </button>
        )}
      </div>
      {tours.length === 0 && <span className="cp-muted">Setze Stationen mit der Baukamera, nimm eine Vorlage oder bitte die KI um eine Kamerafahrt. Fertige Fahrten speicherst du als Video.</span>}
      {tour && track && (
        <>
          <Field label="Name">
            <TextField testId="tour-name" value={tour.name} onChange={(v) => v.trim() && change((s) => s, { name: v })} />
          </Field>
          <Field label="Bahn">
            <select className="cp-select" data-testid="tour-curve" value={tour.curve} onChange={(e) => change((s) => s, { curve: e.target.value as Tour['curve'] })}>
              <option value="soft">Runde Bögen (außen)</option>
              <option value="tight">Eng an den Stationen (innen)</option>
            </select>
          </Field>
          <label className="cpb-check">
            <input type="checkbox" checked={showPath} onChange={(e) => tourState.setState({ showPath: e.target.checked })} /> Bahn anzeigen
          </label>
          <div className="tour-stops" data-testid="tour-stops">
            {tour.stops.length === 0 && <span className="cp-muted">Stelle die Ansicht ein und setze die erste Station.</span>}
            {tour.stops.map((s, i) => (
              <div key={i}>
                <div className="tour-row">
                  <button type="button" className="cpb-list-item" data-testid={`tour-stop-${i}`} title="Ansicht dieser Station zeigen" onClick={() => showStop(s)}>
                    <span className="tour-name">
                      {i + 1}. {s.name ?? (s.cut ? 'Neue Einstellung' : 'Station')}
                    </span>
                    <span className="cp-muted">{secs(track.arrivals[i])}</span>
                  </button>
                  <button type="button" className="cp-button cpb-small" data-testid={`tour-edit-${i}`} aria-expanded={editing === i} aria-label={`Station ${i + 1} ändern`} onClick={() => setEditing(editing === i ? null : i)}>
                    Ändern
                  </button>
                </div>
                {editing === i && (
                  <div className="tour-edit">
                    <Field label="Name">
                      <TextField value={s.name ?? ''} onChange={(v) => patch(i, { name: v })} />
                    </Field>
                    <div className="cpb-vec-row">
                      <Field label="Fahrzeit (s)">
                        <NumField testId="tour-seconds" value={s.seconds} step={0.5} min={TOUR_LIMITS.seconds.min} max={TOUR_LIMITS.seconds.max} onChange={(v) => patch(i, { seconds: v })} />
                      </Field>
                      <Field label="Halten (s)">
                        <NumField testId="tour-hold" value={s.hold} step={0.5} min={0} max={TOUR_LIMITS.hold.max} onChange={(v) => patch(i, { hold: v })} />
                      </Field>
                    </div>
                    <Field label="Bildwinkel (°)">
                      <NumField value={s.fov} step={5} min={TOUR_LIMITS.fov.min} max={TOUR_LIMITS.fov.max} onChange={(v) => patch(i, { fov: v })} />
                    </Field>
                    {i > 0 && (
                      <label className="cpb-check">
                        <input type="checkbox" checked={!!s.cut} onChange={(e) => patch(i, { cut: e.target.checked })} /> Schnitt: hierher springen statt fahren
                      </label>
                    )}
                    <div className="tour-buttons">
                      <button type="button" className="cp-button" data-testid="tour-stop-here" onClick={() => { const v = currentView(ctx); if (v) patch(i, { pos: v.pos, target: v.target }); }}>
                        Aktuelle Ansicht übernehmen
                      </button>
                      <button type="button" className="cp-button" disabled={i === 0} onClick={() => { change((stops) => { const n = [...stops]; [n[i - 1], n[i]] = [n[i], n[i - 1]]; return n; }); setEditing(i - 1); }}>
                        Nach oben
                      </button>
                      <button type="button" className="cp-button" disabled={i === tour.stops.length - 1} onClick={() => { change((stops) => { const n = [...stops]; [n[i + 1], n[i]] = [n[i], n[i + 1]]; return n; }); setEditing(i + 1); }}>
                        Nach unten
                      </button>
                      <button type="button" className="cp-button cp-button-danger" data-testid="tour-stop-delete" onClick={() => { setEditing(null); change((stops) => stops.filter((_, k) => k !== i)); }}>
                        Station löschen
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </div>
          <div className="tour-buttons">
            <button type="button" className="cp-button" data-testid="tour-add" onClick={addStop}>
              Station hier setzen
            </button>
            <button type="button" className="cp-button cp-button-primary" data-testid="tour-play" disabled={!ready} onClick={() => playTour(ctx, tour)}>
              Abspielen
            </button>
            <button type="button" className="cp-button" data-testid="tour-check" disabled={!ready || working} onClick={() => void check()}>
              {working ? 'Prüft …' : 'Prüfen'}
            </button>
          </div>
          {issues && (issues.length === 0 ? <p className="cp-muted" data-testid="tour-issues">Weg und Tempo ohne Auffälligkeiten.</p> : (
            <ul className="tour-issues" data-testid="tour-issues">
              {issues.slice(0, 12).map((l, i) => <li key={i}>{l}</li>)}
              {issues.length > 12 && <li>und {issues.length - 12} weitere</li>}
            </ul>
          ))}
          {sheet && <img className="tour-sheet" data-testid="tour-sheet" src={`data:image/jpeg;base64,${sheet}`} alt="Vorschaubilder der Kamerafahrt, anklicken zum Vergrößern" onClick={() => setLarge(true)} />}
          {sheet && large && createPortal(<img className="tour-sheet-large" src={`data:image/jpeg;base64,${sheet}`} alt="Vorschaubilder der Kamerafahrt" onClick={() => setLarge(false)} />, document.body)}
          <div className="cpb-vec-row">
            <Field label="Videogröße">
              <select className="cp-select" data-testid="tour-size" value={size} onChange={(e) => setSize(e.target.value)}>
                {VIDEO_SIZES.map((v) => <option key={v.id} value={v.id}>{v.label}</option>)}
              </select>
            </Field>
            <Field label="Bilder/s">
              <select className="cp-select" data-testid="tour-fps" value={fps} onChange={(e) => setFps(Number(e.target.value))}>
                {[24, 30, 60].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </Field>
          </div>
          <span className="cp-muted">Das Video nutzt die eingestellte Grafikstufe.</span>
          <div className="tour-buttons">
            <button type="button" className="cp-button cp-button-primary" data-testid="tour-video" disabled={!ready || working} onClick={save}>
              Als Video speichern
            </button>
            {confirming ? (
              <>
                <button type="button" className="cp-button cp-button-danger" data-testid="tour-delete-yes" onClick={() => { saveTours(ctx, getTours(ctx).filter((t) => t.id !== tour.id)); choose(null); }}>
                  Wirklich löschen
                </button>
                <button type="button" className="cp-button" onClick={() => setConfirming(false)}>
                  Behalten
                </button>
              </>
            ) : (
              <button type="button" className="cp-button cp-button-danger" data-testid="tour-delete" onClick={() => setConfirming(true)}>
                Fahrt löschen
              </button>
            )}
          </div>
        </>
      )}
    </Section>
  );
}
