/** KI-Handler: Bauplan (site_get, site_set, check_zone). Datenmodell: shared/site.ts; Raumprüfung: siteZone.ts. */
import { PASSAGE_LIMITS } from '../../../shared/aiTools/site';
import { SITE_LIMITS, normalizeSite, polygonArea, polygonBounds, type SiteLevel, type SiteSpec, type SiteZone } from '../../../shared/site';
import type { Vec2 } from '../../../shared/freeform/types';
import type { EntitySpec } from '../../../shared/types';
import { getSite, saveSite } from '../../site/core/api';
import { coveredShare, siteWithWindows } from '../../site/core/windows';
import { INTENDED_KEY, isIntended, readIntended } from './overlap';
import { DOOR_EDGE_DISTANCE, analyzeZone, makeShape, nearestEdge, type Shape, type ZoneReport } from './siteZone';
import { wrapData } from './summary';
import { fail, isObj, num, ok, str, type Handler } from './tools';
import { registerHandlers } from './registry';

const KINDS = ['levels', 'zones', 'lines', 'openings'] as const;
type Kind = (typeof KINDS)[number];
type Raw = Record<string, unknown>;
const KIND_LABEL: Record<Kind, string> = { levels: 'Geschoss', zones: 'Zone', lines: 'Linie', openings: 'Öffnung' };
const FIELDS: Record<Kind, readonly string[]> = {
  levels: ['id', 'name', 'floorY', 'height'],
  zones: ['id', 'name', 'level', 'polygon', 'use', 'doors', 'windows'],
  lines: ['id', 'name', 'level', 'path', 'closed'],
  openings: ['id', 'name', 'levels', 'center', 'size', 'shape'],
};
/** Ab so vielen Zonen zeigt site_get ohne Filter nur Fläche und Maße statt der Umrisse. */
const MAX_OUTLINES = 40;
const MAX_NOTES = 20;
const MAX_ROWS = 8;
const MAX_OBJECTS = 15;

const r2 = (n: number) => Math.round(n * 100) / 100;
const pt = (p: Vec2) => `[${r2(p[0])}, ${r2(p[1])}]`;
const clip = (v: unknown, n = 60) => String(v).slice(0, n);

// ---------------------------------------------------------------- Suchen

function pick<T extends { id: string; name?: string }>(items: readonly T[], value: unknown, label: string): T {
  const key = str(value, label, 80).trim();
  const exact = items.find((i) => i.id === key);
  if (exact) return exact;
  const hits = items.filter((i) => (i.name ?? '').toLowerCase() === key.toLowerCase());
  if (hits.length === 1) return hits[0];
  if (hits.length > 1) return fail(`${label} „${clip(key)}“ ist nicht eindeutig: ${hits.slice(0, 8).map((h) => h.id).join(', ')}. Nimm die id.`);
  const known = items.slice(0, 20).map((i) => i.id).join(', ');
  return fail(`${label} „${clip(key)}“ gibt es im Bauplan nicht. ${known ? `Vorhanden: ${known}${items.length > 20 ? ' …' : ''}.` : 'Der Bauplan hat dort noch keine Einträge; lege sie mit site_set an.'}`);
}

// ---------------------------------------------------------------- site_get

function zoneData(z: SiteZone, outline: boolean) {
  const b = polygonBounds(z.polygon);
  return {
    id: z.id,
    name: z.name,
    level: z.level,
    ...(z.use ? { use: z.use } : {}),
    flaeche_m2: r2(Math.abs(polygonArea(z.polygon))),
    masse: [r2(b.max[0] - b.min[0]), r2(b.max[1] - b.min[1])],
    ecke: [r2(b.min[0]), r2(b.min[1])],
    ...(outline ? { polygon: z.polygon } : {}),
    ...(z.doors ? { doors: z.doors } : {}),
    ...(z.windows ? { windows: z.windows } : {}),
  };
}

// ---------------------------------------------------------------- site_set

/** Vergleicht Eingabe und bereinigtes Ergebnis (Zahlen auf 1 mm). */
function same(a: unknown, b: unknown): boolean {
  if (typeof a === 'number' && typeof b === 'number') return Math.abs(a - b) <= 0.00051;
  if (Array.isArray(a)) return Array.isArray(b) && a.length === b.length && a.every((v, i) => same(v, b[i]));
  if (isObj(a)) return isObj(b) && Object.keys(a).every((k) => same(a[k], b[k]));
  return a === b || (typeof a === 'string' && a.trim() === b);
}

const isPoint = (v: unknown): v is Vec2 => Array.isArray(v) && v.length === 2 && v.every((n) => typeof n === 'number' && Number.isFinite(n));

/** Punkte in das Format des Datenmodells bringen: Pfad-Kurzform [x, z] → {p}, wiederholter Schlusspunkt des Umrisses fällt weg. */
function prepare(kind: Kind, raw: Raw): Raw {
  const out: Raw = Object.fromEntries(Object.entries(raw).filter(([k]) => FIELDS[kind].includes(k)));
  if (kind === 'lines' && Array.isArray(out.path)) out.path = out.path.map((q) => (Array.isArray(q) ? { p: q } : q));
  if (kind === 'zones' && Array.isArray(out.polygon) && out.polygon.length > 3 && same(out.polygon[0], out.polygon[out.polygon.length - 1])) out.polygon = out.polygon.slice(0, -1);
  return out;
}

/** Warum würde normalizeSite diesen (schon mit dem Bestand zusammengeführten) Eintrag verwerfen oder verstümmeln? null = in Ordnung. */
function problemOf(kind: Kind, e: Raw, site: SiteSpec): string | null {
  const levels = site.levels.map((l) => l.id);
  const known = levels.length > 0 ? `vorhanden: ${levels.join(', ')}` : 'es gibt noch keine Geschosse';
  const max = SITE_LIMITS.maxCoordinate;
  const far = (p: Vec2) => p.some((n) => Math.abs(n) > max);
  if (kind === 'levels') {
    if (typeof e.floorY !== 'number' || !Number.isFinite(e.floorY)) return 'floorY (Zahl) fehlt';
    if (Math.abs(e.floorY) > max) return `floorY liegt außerhalb von ±${max} m`;
    if (e.height !== undefined && !(typeof e.height === 'number' && e.height > 0)) return 'height muss größer als 0 sein';
    return null;
  }
  if (kind === 'zones') {
    if (typeof e.level !== 'string') return `level fehlt (${known})`;
    if (!levels.includes(e.level)) return `Geschoss „${clip(e.level, 40)}“ gibt es nicht (${known})`;
    if (!Array.isArray(e.polygon) || !e.polygon.every(isPoint)) return 'polygon muss aus Punkten [x, z] bestehen';
    if (e.polygon.length < 3) return 'polygon braucht mindestens 3 Punkte';
    if (e.polygon.length > SITE_LIMITS.polygon) return `polygon hat mehr als ${SITE_LIMITS.polygon} Punkte`;
    if (e.polygon.some(far)) return `polygon liegt außerhalb von ±${max} m`;
    if (Math.abs(polygonArea(e.polygon)) < 1e-3) return 'polygon hat keine Fläche';
    if (e.doors !== undefined && !(Array.isArray(e.doors) && e.doors.every((d) => isObj(d) && isPoint(d.at) && !far(d.at)))) return 'doors muss aus {at: [x, z], width} bestehen';
    if (e.windows !== undefined && !(Array.isArray(e.windows) && e.windows.every((w) => isObj(w) && isPoint(w.at) && !far(w.at)))) return 'windows muss aus {at: [x, z], width, sill, height} bestehen';
    return null;
  }
  if (kind === 'lines') {
    if (!Array.isArray(e.path) || !e.path.every((q) => isObj(q) && isPoint(q.p))) return 'path muss aus Punkten [x, z] oder {p, bulge} bestehen';
    if (e.path.length < 2) return 'path braucht mindestens 2 Punkte';
    if (e.path.length > SITE_LIMITS.polygon) return `path hat mehr als ${SITE_LIMITS.polygon} Punkte`;
    if ((e.path as { p: Vec2 }[]).some((q) => far(q.p))) return `path liegt außerhalb von ±${max} m`;
    if (e.level !== undefined && !levels.includes(e.level as string)) return `Geschoss „${clip(e.level, 40)}“ gibt es nicht (${known})`;
    return null;
  }
  if (!isPoint(e.center) || far(e.center)) return `center muss [x, z] innerhalb von ±${max} m sein`;
  if (!isPoint(e.size) || e.size.some((n) => n < 0.001)) return 'size muss [Breite, Tiefe] größer als 0 sein';
  if (!Array.isArray(e.levels) || e.levels.length === 0) return `levels fehlt (${known})`;
  const missing = e.levels.filter((l) => !levels.includes(l as string));
  return missing.length > 0 ? `Geschoss „${missing.map((l) => clip(l, 40)).join('“, „')}“ gibt es nicht (${known})` : null;
}

function selfCrossing(poly: readonly Vec2[]): boolean {
  const side = (a: Vec2, b: Vec2, c: Vec2) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const n = poly.length;
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) {
    if (i === 0 && j === n - 1) continue;
    const [a, b, c, d] = [poly[i], poly[i + 1], poly[j], poly[(j + 1) % n]];
    if (side(a, b, c) * side(a, b, d) < 0 && side(c, d, a) * side(c, d, b) < 0) return true;
  }
  return false;
}

interface Merge {
  site: SiteSpec;
  added: string[];
  changed: string[];
  removed: string[];
  rejected: string[];
  notes: string[];
}

function removeIds(m: Merge, raw: unknown): void {
  if (raw === undefined) return;
  if (!Array.isArray(raw)) fail('remove muss eine Liste von ids sein.');
  for (const v of raw as unknown[]) {
    const [, prefix, id] = /^(?:(levels|zones|lines|openings):)?(.*)$/s.exec(typeof v === 'string' ? v.trim() : '') ?? [];
    const kinds = KINDS.filter((k) => (!prefix || k === prefix) && m.site[k].some((i) => i.id === id));
    if (kinds.length === 0) m.rejected.push(`remove „${clip(v)}“: diese id gibt es nicht`);
    else if (kinds.length > 1) m.rejected.push(`remove „${clip(v)}“: id mehrfach vergeben, nimm ${kinds.map((k) => `„${k}:${id}“`).join(' oder ')}`);
    else {
      const kind = kinds[0];
      const before = m.site;
      // Linien des Geschosses mitnehmen: ohne Geschoss gälten sie sonst für alle (wie im Abschnitt „Bauplan“).
      const lineRest = kind === 'levels' ? { lines: before.lines.filter((l) => l.level !== id) } : {};
      m.site = normalizeSite({ ...before, ...lineRest, [kind]: (before[kind] as { id: string }[]).filter((i) => i.id !== id) });
      m.removed.push(`${KIND_LABEL[kind]} ${id}`);
      // Mit einem Geschoss fallen seine Zonen, Linien und Öffnungen weg.
      const lost = KINDS.filter((k) => k !== kind).flatMap((k) => (before[k] as { id: string }[]).filter((i) => !m.site[k].some((q) => q.id === i.id)).map((i) => `${KIND_LABEL[k]} ${i.id}`));
      if (lost.length > 0) m.notes.push(`Mit Geschoss ${id} entfernt: ${lost.slice(0, 12).join(', ')}${lost.length > 12 ? ` und ${lost.length - 12} weitere` : ''}`);
    }
  }
}

function mergeEntries(m: Merge, kind: Kind, raw: unknown): void {
  if (raw === undefined) return;
  if (!Array.isArray(raw)) fail(`${kind} muss eine Liste sein.`);
  const seen = new Set<string>();
  (raw as unknown[]).forEach((v, index) => {
    const reject = (why: string, id?: unknown) => m.rejected.push(`${KIND_LABEL[kind]} ${typeof id === 'string' && id ? `„${clip(id, 40)}“` : `Nr. ${index + 1}`}: ${why}`);
    if (!isObj(v)) return reject('ist kein Objekt');
    const id = v.id;
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,40}$/.test(id)) return reject('id fehlt oder ist ungültig (Buchstaben ohne Umlaute, Ziffern, _ und -, höchstens 40 Zeichen)', id);
    if (seen.has(id)) return reject('kommt in diesem Aufruf doppelt vor', id);
    seen.add(id);
    const list = m.site[kind] as unknown as Raw[];
    const old = list.find((i) => i.id === id);
    if (!old && list.length >= SITE_LIMITS[kind]) return reject(`Grenze erreicht (höchstens ${SITE_LIMITS[kind]})`, id);
    const patch = prepare(kind, v);
    const merged: Raw = { ...old, ...patch };
    // null löscht ein freiwilliges Feld
    for (const k of Object.keys(merged)) if (merged[k] === null) delete merged[k];
    const why = problemOf(kind, merged, m.site);
    if (why) return reject(old ? `${why}; der bisherige Eintrag bleibt` : why, id);
    const next = normalizeSite({ ...m.site, [kind]: old ? list.map((i) => (i.id === id ? merged : i)) : [...list, merged] });
    const saved = (next[kind] as unknown as Raw[]).find((i) => i.id === id);
    if (!saved) return reject('passt nicht zum Datenmodell', id);
    m.site = next;
    const label = `${KIND_LABEL[kind]} ${id}`;
    (old ? m.changed : m.added).push(label);
    const adjusted = Object.keys(patch).filter((k) => patch[k] !== null && patch[k] !== '' && !(Array.isArray(patch[k]) && (patch[k] as unknown[]).length === 0 && saved[k] === undefined) && !(patch[k] === false && saved[k] === undefined) && !sameField(k, patch[k], saved[k]));
    if (adjusted.length > 0) m.notes.push(`${label}: ${adjusted.join(', ')} wurde gekürzt oder angepasst`);
    const unknown = Object.keys(v).filter((k) => !FIELDS[kind].includes(k));
    if (unknown.length > 0) m.notes.push(`${label}: unbekannte Felder ignoriert (${unknown.slice(0, 5).map((k) => clip(k, 20)).join(', ')})`);
    if (kind === 'zones') {
      const z = saved as unknown as SiteZone;
      if (selfCrossing(z.polygon)) m.notes.push(`${label}: der Umriss kreuzt sich selbst; prüfe die Reihenfolge der Punkte`);
      for (const door of z.doors ?? []) if (nearestEdge(door.at, z.polygon).d > DOOR_EDGE_DISTANCE) m.notes.push(`${label}: Tür bei ${pt(door.at)} liegt nicht am Rand der Zone`);
      for (const w of z.windows ?? []) if (nearestEdge(w.at, z.polygon).d > DOOR_EDGE_DISTANCE) m.notes.push(`${label}: Fenster bei ${pt(w.at)} liegt nicht am Rand der Zone`);
    }
  });
}
/** Ein Bogen mit bulge 0 wird ohne bulge gespeichert; das ist keine Änderung. */
function sameField(key: string, a: unknown, b: unknown): boolean {
  if (key === 'path' && Array.isArray(a)) return same(a.map((q) => (isObj(q) && !q.bulge ? { p: q.p } : q)), b);
  return same(a, b);
}

function mergeConventions(m: Merge, raw: unknown): boolean {
  if (raw === undefined) return false;
  if (!isObj(raw)) return fail('conventions muss ein Objekt {Name: Text} sein.');
  const next: Record<string, string> = { ...m.site.conventions };
  let touched = false;
  for (const [k, v] of Object.entries(raw)) {
    const key = k.trim();
    if (v === null || v === '') {
      if (key in next) touched = true;
      delete next[key];
    } else if (typeof v !== 'string' || !v.trim() || !key || key.length > SITE_LIMITS.name) m.rejected.push(`Vereinbarung „${clip(k)}“: Name (höchstens ${SITE_LIMITS.name} Zeichen) und Text nötig`);
    else if (!(key in next) && Object.keys(next).length >= SITE_LIMITS.conventions) m.rejected.push(`Vereinbarung „${clip(k)}“: Grenze erreicht (höchstens ${SITE_LIMITS.conventions})`);
    else {
      if (v.trim().length > SITE_LIMITS.convention) m.notes.push(`Vereinbarung „${clip(k)}“ auf ${SITE_LIMITS.convention} Zeichen gekürzt`);
      next[key] = v;
      touched = true;
    }
  }
  if (touched) m.site = normalizeSite({ ...m.site, conventions: next });
  return touched;
}

// ---------------------------------------------------------------- check_zone

/** Name für die Ausgabe; Teile einer Gruppe stehen unter dem Gruppennamen. */
function labeler(entities: Record<string, EntitySpec>) {
  return (id: string): { key: string; text: string } => {
    const e = entities[id];
    if (e?.group) return { key: e.group, text: `Gruppe „${clip(e.groupName || 'ohne Namen')}“ (${e.group})` };
    return { key: id, text: `„${clip(e?.name || e?.ref.replace('EntitySpec.', '') || id)}“ (${id})` };
  };
}
type Label = ReturnType<typeof labeler>;

function rows(list: string[], max: number): string[] {
  return list.length > max ? [...list.slice(0, max), `… und ${list.length - max} weitere`] : list;
}

function objectRows(contents: Shape[], label: Label): string[] {
  const groups = new Map<string, { text: string; count: number; min: number[]; max: number[]; approx: boolean }>();
  for (const s of contents) {
    const l = label(s.e.id);
    const b = polygonBounds(s.hull);
    const min = [b.min[0], s.minY, b.min[1]];
    const max = [b.max[0], s.maxY, b.max[1]];
    const g = groups.get(l.key);
    if (!g) groups.set(l.key, { text: l.text, count: 1, min, max, approx: s.approx });
    else {
      g.count++;
      g.approx ||= s.approx;
      g.min = g.min.map((v, i) => Math.min(v, min[i]));
      g.max = g.max.map((v, i) => Math.max(v, max[i]));
    }
  }
  return [...groups.values()].map((g) => `- ${g.text}${g.count > 1 ? `, ${g.count} Teile` : ''}: ${[0, 1, 2].map((i) => r2(g.max[i] - g.min[i])).join(' × ')} m (x × y × z)${g.approx ? ' geschätzt' : ''}, Mitte ${pt([(g.min[0] + g.max[0]) / 2, (g.min[2] + g.max[2]) / 2])}`);
}

/** Fasst Zeilen je Objekt/Gruppe zusammen und behält den größten Wert. */
function strongest(list: { id: string; value: number }[], label: Label): { text: string; value: number }[] {
  const out = new Map<string, { text: string; value: number }>();
  for (const x of list) {
    const l = label(x.id);
    const g = out.get(l.key);
    if (!g) out.set(l.key, { text: l.text, value: x.value });
    else g.value = Math.max(g.value, x.value);
  }
  return [...out.values()];
}

/** Gehört ans Fenster oder verdeckt es kaum. */
const WINDOW_FRIENDLY = /vorhang|vorhänge|gardine|rollo|jalousie|raffrollo|plissee|fenster|scheibe|glas|pflanze|stehlampe|dusche/i;
function hiddenWindows(rep: ZoneReport, floorY: number, label: Label): string[] {
  const groups = new Map<string, { text: string; parts: Shape[] }>();
  for (const s of rep.contents) {
    if (WINDOW_FRIENDLY.test(`${s.e.name ?? ''} ${s.e.groupName ?? ''}`)) continue;
    const l = label(s.e.id);
    const g = groups.get(l.key) ?? { text: l.text, parts: [] };
    g.parts.push(s);
    groups.set(l.key, g);
  }
  return (rep.zone.windows ?? []).flatMap((w) =>
    [...groups.values()].flatMap((g) => {
      const share = coveredShare(rep.zone, w, g.parts.map((s) => ({ points: s.hull, y0: s.minY - floorY, y1: s.maxY - floorY })));
      return share > 0 ? [`- Fenster bei ${pt(w.at)} (${r2(w.width)} m breit, ab ${r2(w.sill)} m Höhe) zu ${Math.round(share * 100)} % durch ${g.text}`] : [];
    }),
  );
}

function describeZone(rep: ZoneReport, floorY: number, label: Label, minPassage: number, brief: boolean): { text: string; problems: number } {
  const lines: string[] = [];
  let problems = 0;
  const free = Math.max(0, rep.area - rep.occupied);
  const objects = objectRows(rep.contents, label);
  lines.push(`Zone „${rep.zone.name}“ (${rep.zone.id}${rep.zone.use ? `, ${rep.zone.use}` : ''}): ${r2(rep.area)} m², belegt ${r2(rep.occupied)} m² (${Math.round((rep.occupied / rep.area) * 100)} %), frei ${r2(free)} m²; ${objects.length} Objekt${objects.length === 1 ? '' : 'e'}/Gruppen`);
  if (!brief) lines.push(...rows(objects, MAX_OBJECTS));

  const pairs = new Map<string, { text: string; depth: number }>();
  for (const o of rep.overlaps) {
    const [a, b] = [label(o.a), label(o.b)].sort((x, y) => (x.key < y.key ? -1 : 1));
    const key = `${a.key}|${b.key}`;
    if (!pairs.has(key)) pairs.set(key, { text: `${a.text} ↔ ${b.text}`, depth: o.depth });
  }
  if (pairs.size > 0) {
    problems += pairs.size;
    lines.push(`Überschneidungen (${pairs.size}):`, ...rows([...pairs.values()].map((p) => `- ${p.text}: ${r2(p.depth)} m tief`), MAX_ROWS));
  }
  const out = strongest(rep.protruding.map((p) => ({ id: p.id, value: p.by })), label);
  if (out.length > 0) {
    problems += out.length;
    lines.push(`Ragt aus der Zone (${out.length}):`, ...rows(out.map((p) => `- ${p.text}: ${r2(p.value)} m`), MAX_ROWS));
  }
  const into = strongest(rep.intruding.map((p) => ({ id: p.id, value: p.area })), label);
  if (into.length > 0) {
    problems += into.length;
    lines.push(`Ragt von außen herein (${into.length}; bei Wänden: Umriss an die Wandinnenseite legen):`, ...rows(into.map((p) => `- ${p.text}: ${r2(p.value)} m²`), MAX_ROWS));
  }
  const hidden = hiddenWindows(rep, floorY, label);
  if (hidden.length > 0) {
    problems += hidden.length;
    lines.push(`Fenster verdeckt (${hidden.length}):`, ...rows(hidden, MAX_ROWS));
  }
  if (rep.doors.length === 0) lines.push('Keine Türen im Bauplan: Durchgang nicht geprüft (doors mit site_set ergänzen).');
  for (const d of rep.doors) {
    const by = [...new Map(d.by.map((id) => [label(id).key, label(id).text])).values()].slice(0, 3).join(', ');
    const near = by ? ` durch ${by}` : '';
    const door = `Tür bei ${pt(d.at)} (${r2(d.doorWidth)} m)`;
    if (d.status !== 'frei') problems++;
    if (d.status === 'frei') {
      if (!brief) lines.push(`${door}: frei, schmalste Stelle ca. ${r2(d.width)} m`);
    } else if (d.status === 'abseits') lines.push(`${door}: liegt nicht am Rand der Zone, Durchgang nicht geprüft`);
    else if (d.status === 'eng') lines.push(`${door}: ENG, schmalste Stelle ca. ${r2(d.width)} m bei ${pt(d.where)}${near} (verlangt ${r2(Math.min(minPassage, d.doorWidth))} m)`);
    else lines.push(`${door}: BLOCKIERT bei ${pt(d.where)}${near}`);
  }
  return { text: lines.join('\n'), problems };
}

export const siteHandlers: Record<string, Handler> = registerHandlers({
  site_get(input, ctx) {
    const site = siteWithWindows(ctx);
    if (site.levels.length + site.lines.length === 0 && !site.conventions) {
      if (input.level !== undefined || input.zone !== undefined) fail('Der Bauplan ist noch leer; lege ihn mit site_set an.');
      return ok('Der Bauplan ist noch leer. Lege mit site_set zuerst Geschosse, dann Zonen an.', 'Bauplan ist leer', false);
    }
    const zone = input.zone === undefined ? undefined : pick(site.zones, input.zone, 'Zone');
    const level = input.level === undefined ? undefined : pick(site.levels, input.level, 'Geschoss');
    if (zone && level && zone.level !== level.id) fail(`Zone „${zone.id}“ liegt im Geschoss „${zone.level}“, nicht in „${level.id}“.`);
    const levelId = zone?.level ?? level?.id;
    const zones = zone ? [zone] : site.zones.filter((z) => !levelId || z.level === levelId);
    const outline = zones.length <= MAX_OUTLINES;
    const data = {
      levels: site.levels.filter((l) => !levelId || l.id === levelId),
      zones: zones.map((z) => zoneData(z, outline)),
      ...(zone ? {} : { lines: site.lines.filter((l) => !levelId || !l.level || l.level === levelId), openings: site.openings.filter((o) => !levelId || o.levels.includes(levelId)) }),
      ...(site.conventions ? { conventions: site.conventions } : {}),
      ...(outline ? {} : { hinweis: `Umrisse ausgelassen (${zones.length} Zonen); mit level oder zone abrufen.` }),
    };
    return ok(wrapData(JSON.stringify(data)), zone ? `Bauplan: Zone „${zone.name}“ gelesen` : `Bauplan gelesen (${data.levels.length} Geschosse, ${zones.length} Zonen)`, false);
  },

  site_set(input, ctx) {
    if (!ctx.store.getState().canBuild) fail('Der Nutzer hat auf dieser Insel kein Baurecht; der Bauplan lässt sich nicht ändern.');
    const allowed = [...KINDS, 'conventions', 'remove'];
    const wrong = Object.keys(input).filter((k) => !allowed.includes(k));
    if (wrong.length > 0) fail(`Unbekannte Angabe: ${wrong.slice(0, 5).map((k) => clip(k, 30)).join(', ')}. Erlaubt: ${allowed.join(', ')}.`);
    if (Object.keys(input).length === 0) fail(`Nichts zu ändern. Gib mindestens eines an: ${allowed.join(', ')}.`);
    const m: Merge = { site: getSite(ctx), added: [], changed: [], removed: [], rejected: [], notes: [] };
    removeIds(m, input.remove);
    for (const kind of KINDS) mergeEntries(m, kind, input[kind]);
    const conventions = mergeConventions(m, input.conventions);
    const applied = m.added.length + m.changed.length + m.removed.length;
    const rejected = m.rejected.length > 0 ? `Abgelehnt (${m.rejected.length}):\n${rows(m.rejected, MAX_NOTES).map((x) => `- ${x}`).join('\n')}` : '';
    if (applied === 0 && !conventions) return { ok: false, content: wrapData(rejected || 'Keine Änderung am Bauplan.'), summary: 'Bauplan nicht geändert', mutated: false };
    const saved = saveSite(ctx, m.site);
    const text = [
      `Bauplan gespeichert: ${saved.levels.length} Geschosse, ${saved.zones.length} Zonen, ${saved.lines.length} Linien, ${saved.openings.length} Öffnungen.`,
      m.added.length > 0 ? `Neu: ${rows(m.added, 30).join(', ')}` : '',
      m.changed.length > 0 ? `Geändert: ${rows(m.changed, 30).join(', ')}` : '',
      m.removed.length > 0 ? `Entfernt: ${rows(m.removed, 30).join(', ')}` : '',
      conventions ? 'Vereinbarungen aktualisiert' : '',
      rejected,
      m.notes.length > 0 ? `Hinweise:\n${rows(m.notes, MAX_NOTES).map((x) => `- ${x}`).join('\n')}` : '',
    ].filter(Boolean);
    // mutated = false: Der Bauplan hat kein Undo, „Rückgängig“ träfe sonst den letzten Bauschritt des Nutzers.
    return ok(wrapData(text.join('\n')), `Bauplan geändert${m.rejected.length > 0 ? ` (${m.rejected.length} abgelehnt)` : ''}`, false);
  },

  check_zone(input, ctx) {
    const site = siteWithWindows(ctx);
    const minPassage = input.min_passage === undefined ? PASSAGE_LIMITS.default : num(input.min_passage, 'min_passage', PASSAGE_LIMITS.min, PASSAGE_LIMITS.max);
    if ((input.zone === undefined) === (input.level === undefined)) fail(`Gib genau eines an: zone oder level.${site.zones.length > 0 ? ` Zonen: ${site.zones.slice(0, 20).map((z) => z.id).join(', ')}${site.zones.length > 20 ? ' …' : ''}.` : ' Der Bauplan hat noch keine Zonen (site_set).'}`);
    const zone = input.zone === undefined ? undefined : pick(site.zones, input.zone, 'Zone');
    const level = zone ? (site.levels.find((l) => l.id === zone.level) as SiteLevel) : pick(site.levels, input.level, 'Geschoss');
    const zones = zone ? [zone] : site.zones.filter((z) => z.level === level.id);
    if (zones.length === 0) fail(`Geschoss „${level.id}“ hat keine Zonen; lege sie mit site_set an.`);

    const { entities, order, world } = ctx.store.getState();
    const intended = readIntended(world.extensions?.[INTENDED_KEY]);
    const shapes = order.flatMap((id): Shape[] => {
      const s = entities[id] && makeShape(entities[id]);
      return s ? [s] : [];
    });
    const label = labeler(entities);
    let problems = 0;
    const parts = zones.map((z) => {
      const rep = analyzeZone(site, z, level, shapes, { minPassage, entities });
      const shown = rep.overlaps.filter((o) => !isIntended(entities, intended, o));
      const d = describeZone({ ...rep, overlaps: shown }, level.floorY, label, minPassage, !zone);
      problems += d.problems;
      return d;
    });
    // Im Geschoss zuerst die Zonen mit Befund, damit sie bei langen Listen nicht untergehen.
    const sorted = [...parts].sort((a, b) => Number(b.problems > 0) - Number(a.problems > 0));
    const text = [`${problems === 0 ? 'Keine Auffälligkeiten' : `${problems} Auffälligkeit${problems === 1 ? '' : 'en'}`} (Durchgang mindestens ${r2(minPassage)} m)`, ...sorted.map((p) => p.text)].join('\n');
    const what = zone ? `Zone „${zone.name}“` : `Geschoss „${level.name}“`;
    return ok(wrapData(text), `${what} geprüft: ${problems === 0 ? 'alles frei' : `${problems} Auffälligkeit${problems === 1 ? '' : 'en'}`}`, false);
  },
});
