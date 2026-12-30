/** KI-Handler: Kamerafahrten (tour_get, tour_set, tour_template, tour_check, tour_export). Datenmodell: shared/tour.ts. */
import { TOUR_CURVES, TOUR_LIMITS, buildTrack, comfortableSeconds, distance, normalizeStop, orbitStops, paceIssues, type Tour, type TourCurve, type TourStop } from '../../../shared/tour';
import type { Vec3 } from '../../../shared/types';
import { getSite } from '../../site/core/api';
import { freeTourId, getTours, putTour, saveTours } from '../../tour/api';
import type { PathIssue } from '../../tour/probe';
import { roomStops } from '../../tour/templates';
import { registerHandlers } from './registry';
import { getRunLimits } from './runLimits';
import { wrapData } from './summary';
import { fail, isObj, num, ok, str, type Handler, type ToolContext } from './tools';
import { boundsFor, directionFrom } from './visionTools';

type Raw = Record<string, unknown>;
const r1 = (n: number) => Math.round(n * 10) / 10;
const de = (n: number) => String(r1(n)).replace('.', ',');
const L = TOUR_LIMITS;
const MAX_ISSUES = 14;

function findTour(ctx: ToolContext, value: unknown): Tour {
  const tours = getTours(ctx);
  const key = str(value, 'tour', 80).trim();
  const hit = tours.find((t) => t.id === key) ?? tours.find((t) => t.name.toLowerCase() === key.toLowerCase());
  return hit ?? fail(`Die Kamerafahrt „${key}“ gibt es nicht. ${tours.length > 0 ? `Vorhanden: ${tours.map((t) => t.id).join(', ')}.` : 'Lege mit tour_set oder tour_template eine an.'}`);
}

const point = (v: unknown, label: string): Vec3 => {
  if (!Array.isArray(v) || v.length !== 3) fail(`${label} braucht genau 3 Zahlen [x, y, z].`);
  return (v as unknown[]).map((n, i) => num(n, `${label}[${i}]`, -L.maxCoordinate, L.maxCoordinate)) as Vec3;
};

/** Liest eine Station; `base` liefert fehlende Felder. `timed` sagt, ob die Fahrzeit angegeben war. */
function readStop(raw: unknown, label: string, base?: TourStop): { stop: TourStop; timed: boolean } {
  if (!isObj(raw)) return fail(`${label} muss ein Objekt mit pos und target sein.`);
  const pos = raw.pos === undefined && base ? base.pos : point(raw.pos, `${label}.pos`);
  let target: Vec3;
  if (raw.target !== undefined) target = point(raw.target, `${label}.target`);
  else if (raw.yaw !== undefined || raw.pitch !== undefined) {
    const d = directionFrom(num(raw.yaw ?? 0, `${label}.yaw`, -360, 360), num(raw.pitch ?? 0, `${label}.pitch`, -89, 89));
    target = [pos[0] + d[0] * 5, pos[1] + d[1] * 5, pos[2] + d[2] * 5];
  } else target = base?.target ?? fail(`${label} braucht target [x, y, z] oder yaw.`);
  if (distance(pos, target) < 0.05) fail(`${label}: Standpunkt und Blickziel sind gleich.`);
  const pick = (key: 'fov' | 'seconds' | 'hold', range: { min: number; max: number }) => (raw[key] === undefined ? base?.[key] : num(raw[key], `${label}.${key}`, range.min, range.max));
  const name = raw.name === undefined ? base?.name : str(raw.name, `${label}.name`, L.name);
  const cut = raw.cut === undefined ? base?.cut : raw.cut === true;
  const stop = normalizeStop({ name, pos, target, fov: pick('fov', L.fov), seconds: pick('seconds', L.seconds), hold: pick('hold', L.hold), cut });
  return { stop: stop ?? fail(`${label} ist ungültig.`), timed: raw.seconds !== undefined };
}

function describe(tour: Tour): string {
  const track = buildTrack(tour);
  const rows = tour.stops.map((s, i) => {
    const drive = i === 0 ? '' : s.cut ? ', Schnitt' : `, Fahrt ${de(s.seconds)} s`;
    return `${i + 1}. bei ${de(track.arrivals[i])} s${s.name ? ` „${s.name}“` : ''}: pos [${s.pos.map(r1).join(', ')}], target [${s.target.map(r1).join(', ')}], fov ${de(s.fov)}${drive}${s.hold > 0 ? `, hält ${de(s.hold)} s` : ''}`;
  });
  return `„${tour.name}“ (${tour.id}, ${tour.curve}): ${de(track.duration)} s, ${tour.stops.length} Stationen\n${rows.join('\n')}`;
}

function store(ctx: ToolContext, tour: Tour): Tour {
  if (tour.stops.length < 2) fail('Eine Kamerafahrt braucht mindestens 2 Stationen.');
  if (tour.stops.length > L.stops) fail(`Höchstens ${L.stops} Stationen je Fahrt.`);
  const { duration } = buildTrack(tour);
  if (duration > L.duration) fail(`Die Fahrt wäre ${de(duration)} s lang; erlaubt sind ${L.duration} s. Verkürze Zeiten oder teile sie auf.`);
  if (!getTours(ctx).some((t) => t.id === tour.id) && getTours(ctx).length >= L.tours) fail(`Es gibt schon ${L.tours} Kamerafahrten. Lösche zuerst eine mit delete.`);
  return putTour(ctx, tour);
}

const list = (v: unknown, label: string): unknown[] => (v === undefined ? [] : Array.isArray(v) ? v : fail(`${label} muss eine Liste sein.`));

/** Fehlende Fahrzeiten aus Weg und Schwenk berechnen. */
function fillTimes(items: { stop: TourStop; timed: boolean }[], speed: number): TourStop[] {
  return items.map(({ stop, timed }, i) => (timed || i === 0 || stop.cut ? stop : { ...stop, seconds: comfortableSeconds(items[i - 1].stop, stop, speed) }));
}

const KIND_TEXT: Record<PathIssue['kind'], string> = { through: 'fährt durch', close: 'fährt sehr nah vorbei an', blocked: 'Blick verstellt durch' };

export function issueLines(tour: Tour, path: PathIssue[]): string[] {
  const lines = path.map((i) => `${de(i.from)}${i.to - i.from > 0.05 ? `–${de(i.to)}` : ''} s (ab Station ${i.stop + 1}): ${KIND_TEXT[i.kind]} ${i.what}`);
  for (const p of paceIssues(buildTrack(tour))) {
    lines.push(`${de(p.time)} s (ab Station ${p.stop + 1}): ${p.kind === 'turn' ? `schwenkt zu schnell (${Math.round(p.value)}° pro Sekunde)` : `fährt zu schnell (${de(p.value)} m/s)`}; mehr seconds geben`);
  }
  return lines;
}

export const tourHandlers: Record<string, Handler> = registerHandlers({
  tour_get(input, ctx) {
    const status = ctx.tours?.exportStatus();
    const running = status?.running;
    const exportText = running ? `\nVideo-Export läuft: ${Math.round((100 * running.done) / Math.max(1, running.total))} %.` : status?.last ? `\nLetzter Export: ${status.last}` : '';
    if (input.tour !== undefined) return ok(wrapData(describe(findTour(ctx, input.tour))) + exportText, 'Kamerafahrt gelesen', false);
    const tours = getTours(ctx);
    if (tours.length === 0) return ok(`Noch keine Kamerafahrten.${exportText}`, 'Keine Kamerafahrten', false);
    return ok(wrapData(tours.map((t) => `- ${t.id} „${t.name}“: ${de(buildTrack(t).duration)} s, ${t.stops.length} Stationen`).join('\n')) + exportText, 'Kamerafahrten gelesen', false);
  },

  tour_set(input, ctx) {
    const existing = input.tour === undefined ? null : findTour(ctx, input.tour);
    if (input.delete === true) {
      const t = existing ?? fail('delete braucht `tour`.');
      saveTours(ctx, getTours(ctx).filter((x) => x.id !== t.id));
      return ok(`Kamerafahrt „${t.name}“ gelöscht.`, 'Kamerafahrt gelöscht', true);
    }
    const curve = input.curve === undefined ? (existing?.curve ?? 'soft') : (TOUR_CURVES as readonly unknown[]).includes(input.curve) ? (input.curve as TourCurve) : fail(`curve muss ${TOUR_CURVES.join(' oder ')} sein.`);
    const speed = input.speed === undefined ? 1.5 : num(input.speed, 'speed', 0.2, 10);
    const edits = input.change !== undefined || input.insert !== undefined || input.remove_stops !== undefined;
    let stops: TourStop[];
    if (input.stops !== undefined) {
      if (edits) fail('Nimm entweder stops (alles ersetzen) oder change/insert/remove_stops.');
      stops = fillTimes(list(input.stops, 'stops').map((s, i) => readStop(s, `stops[${i + 1}]`)), speed);
    } else {
      const old = (existing ?? fail('Eine neue Kamerafahrt braucht stops; zum Ändern `tour` angeben.')).stops;
      const index = (v: unknown, label: string, min: number) => {
        const n = num(v, label, min, old.length);
        return Number.isInteger(n) ? n : fail(`${label} muss eine ganze Zahl sein.`);
      };
      const changed = new Map<number, { stop: TourStop; timed: boolean }>();
      for (const c of list(input.change, 'change') as Raw[]) {
        const n = index(isObj(c) ? c.stop : undefined, 'change.stop', 1);
        changed.set(n, readStop(c, `change (Station ${n})`, old[n - 1]));
      }
      const removed = new Set(list(input.remove_stops, 'remove_stops').map((v) => index(v, 'remove_stops', 1)));
      const inserted = new Map<number, { stop: TourStop; timed: boolean }[]>();
      for (const c of list(input.insert, 'insert') as Raw[]) {
        const n = index(isObj(c) ? c.after : undefined, 'insert.after', 0);
        inserted.set(n, [...(inserted.get(n) ?? []), readStop(c, `insert (nach Station ${n})`)]);
      }
      const items = [...(inserted.get(0) ?? [])];
      // Unveränderte und geänderte Stationen behalten ihre Zeit; nur neue ohne Angabe werden berechnet.
      old.forEach((s, i) => items.push(...(removed.has(i + 1) ? [] : [{ stop: changed.get(i + 1)?.stop ?? s, timed: true }]), ...(inserted.get(i + 1) ?? [])));
      stops = fillTimes(items, speed);
    }
    const name = input.name === undefined ? (existing?.name ?? 'Kamerafahrt') : str(input.name, 'name', L.name).trim() || 'Kamerafahrt';
    const saved = store(ctx, { id: existing?.id ?? freeTourId(getTours(ctx)), name, curve, stops });
    return ok(`Kamerafahrt gespeichert.\n${wrapData(describe(saved))}\nPrüfe sie mit tour_check.`, `Kamerafahrt „${saved.name}“ gespeichert`, true);
  },

  tour_template(input, ctx) {
    const base = input.append_to === undefined ? null : findTour(ctx, input.append_to);
    let stops: TourStop[];
    let note = '';
    let title: string;
    if (input.kind === 'orbit') {
      let center: Vec3 = [0, 1, 0];
      let size = 8;
      if (typeof input.target === 'string') ({ center, radius: size } = boundsFor(ctx, input.target));
      else if (input.target !== undefined) center = point(input.target, 'target');
      const opt = (key: string, min: number, max: number) => (input[key] === undefined ? undefined : num(input[key], key, min, max));
      stops = orbitStops({ center, size, radius: opt('radius', 1, 200), height: opt('height', -50, 150), startDeg: opt('start_degrees', -360, 360), sweepDeg: opt('sweep_degrees', -720, 720), seconds: opt('seconds', 2, 120), fov: opt('fov', L.fov.min, L.fov.max) });
      title = 'Rundflug';
    } else if (input.kind === 'rooms') {
      const host = ctx.tours ?? fail('Der Rundgang braucht die laufende App.');
      const site = getSite(ctx);
      if (site.zones.length === 0) fail('Der Rundgang braucht einen Bauplan mit Räumen (site_set).');
      const zones = input.zones === undefined ? undefined : list(input.zones, 'zones').map(String);
      const unknown = zones?.filter((z) => !site.zones.some((s) => s.id === z)) ?? [];
      if (unknown.length > 0) fail(`Diese Räume gibt es im Bauplan nicht: ${unknown.join(', ')}.`);
      const r = roomStops(site, host.probe(), zones);
      stops = r.stops;
      if (stops.length === 0) fail('In keinem Raum gibt es einen freien Standpunkt für die Kamera.');
      if (r.skipped.length > 0) note = `\nOhne freien Standpunkt und ausgelassen: ${r.skipped.join(', ')}.`;
      title = 'Rundgang';
    } else return fail('kind muss orbit oder rooms sein.');
    if (base) stops = [...base.stops, { ...stops[0], cut: true }, ...stops.slice(1)];
    const name = input.name === undefined ? (base?.name ?? title) : str(input.name, 'name', L.name);
    const saved = store(ctx, { id: base?.id ?? freeTourId(getTours(ctx)), name, curve: base?.curve ?? 'soft', stops });
    return ok(`Kamerafahrt gespeichert.\n${wrapData(describe(saved) + note)}\nPrüfe sie mit tour_check.`, `Kamerafahrt „${saved.name}“ angelegt`, true);
  },

  async tour_check(input, ctx, counters) {
    const tour = findTour(ctx, input.tour);
    const host = ctx.tours ?? fail('Die Prüfung braucht die laufende App.');
    const lines = issueLines(tour, host.issues(tour));
    const more = lines.length > MAX_ISSUES ? `\n… und ${lines.length - MAX_ISSUES} weitere` : '';
    const report = lines.length === 0 ? 'Weg und Tempo ohne Auffälligkeiten.' : `Auffälligkeiten (${lines.length}):\n${lines.slice(0, MAX_ISSUES).map((l) => `- ${l}`).join('\n')}${more}`;
    const count = input.images === undefined ? 9 : num(input.images, 'images', 0, 12);
    const head = `„${tour.name}“, ${de(buildTrack(tour).duration)} s. ${report}`;
    const done = (text: string, image?: string) => ({ ...ok(wrapData(head) + text, lines.length === 0 ? 'Kamerafahrt geprüft' : `Kamerafahrt geprüft: ${lines.length} Hinweise`, false), ...(image ? { image } : {}) });
    if (count === 0) return done('');
    if (!ctx.vision) return done('\nVorschaubilder gibt es nur, wenn der Nutzer Screenshots in den KI-Einstellungen erlaubt.');
    const max = getRunLimits().maxScreenshots;
    if ((counters.screenshots ?? 0) >= max) return done(`\nKeine Vorschaubilder mehr: höchstens ${max} Screenshots pro Auftrag.`);
    const range = input.from === undefined && input.to === undefined ? undefined : ([num(input.from ?? 0, 'from', 0, L.duration), num(input.to ?? L.duration, 'to', 0, L.duration)] as [number, number]);
    counters.screenshots = (counters.screenshots ?? 0) + 1;
    try {
      const { image, times } = await host.sheet(tour, count, range);
      return done(`\nVorschaubilder zeilenweise bei ${times.map((t) => `${de(t)} s`).join(', ')}. Achte auf Bildausschnitt, angeschnittene Möbel, leere Wände und Licht. Noch ${max - counters.screenshots} Screenshot(s) erlaubt.`, image);
    } catch (error) {
      return done(`\nDie Vorschaubilder sind fehlgeschlagen: ${(error as Error).message}`);
    }
  },

  tour_export(input, ctx) {
    const tour = findTour(ctx, input.tour);
    const host = ctx.tours ?? fail('Der Export braucht die laufende App.');
    const size = (key: 'width' | 'height', std: number) => (input[key] === undefined ? std : num(input[key], key, 160, 3840));
    const o = { width: size('width', 1920), height: size('height', 1080), fps: input.fps === undefined ? 30 : num(input.fps, 'fps', 10, 60) };
    if (!host.startExport(tour, o)) fail('Es läuft schon ein Video-Export. Den Stand nennt tour_get.');
    return ok(`Video-Export von „${tour.name}“ gestartet (${o.width} × ${o.height}, ${o.fps} Bilder/s, ${de(buildTrack(tour).duration)} s). Der Nutzer sieht den Fortschritt und bekommt die Datei als Download. Bis dahin sind keine Aufnahmen möglich.`, 'Video-Export gestartet', false);
  },
});
