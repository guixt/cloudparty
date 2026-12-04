/**
 * Erfahrungsbuch: Notizen. Global im Browser (`localStorage`), pro Welt in `world.extensions['cloudparty.notes']`.
 * Playbook-Tipps (`PLAYBOOK_NOTES`) fließen in Liste und Suche ein, sind aber nur lesbar.
 */
import { AI_STORAGE_KEYS } from '../../../shared/aiTools/limits';
import { NOTE_KINDS, NOTE_LIMITS, NOTES_EXTENSION_KEY, type Note, type NoteKind, type NoteScope, type NoteSource } from '../../../shared/notes';
import type { EventBus } from '../../core/events';
import type { WorldStore } from '../../core/store';
import { PLAYBOOK_NOTES } from '../knowledge';
import { rankNotes, tagSimilarity, titleSimilarity } from './search';

export interface NotesCtx {
  store: WorldStore;
  bus: EventBus;
}

export interface NewNote {
  title: string;
  tip: string;
  tags?: string[];
  kind?: NoteKind;
  scope?: NoteScope;
  source?: NoteSource;
  pinned?: boolean;
}
export type NotePatch = Partial<Pick<Note, 'title' | 'tip' | 'tags' | 'kind' | 'pinned' | 'status'>>;
export interface ListOptions {
  scope?: NoteScope | 'all';
  /** Mitgelieferte Playbook-Tipps einbeziehen (Standard: ja). */
  includePlaybook?: boolean;
  /** Veraltete Einträge einbeziehen (Standard: nein). */
  includeStale?: boolean;
}
export interface SearchOptions extends ListOptions {
  limit?: number;
  tags?: string[];
}
export interface NoteIndexEntry {
  id: string;
  title: string;
  tags: string[];
  kind: NoteKind;
  scope: NoteScope;
}

const STORE_VERSION = 1;
const NOTE_STATUSES = ['neu', 'bestaetigt', 'veraltet'];
const SOURCES = ['ai', 'user', 'playbook'];
/** Ab so vielen „nicht geholfen“ ohne ein „geholfen“ gilt ein Tipp als veraltet. */
export const STALE_AFTER_UNHELPFUL = 3;

let counter = 0;
function newId(): string {
  counter += 1;
  return `n_${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** Entfernt Steuerzeichen, glättet Leerraum und kürzt. */
export function cleanText(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);
}
export function cleanTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const out: string[] = [];
  for (const t of value) {
    const tag = cleanText(t, NOTE_LIMITS.tagLength).toLowerCase();
    if (tag && !out.includes(tag)) out.push(tag);
    if (out.length >= NOTE_LIMITS.tags) break;
  }
  return out;
}

function num(v: unknown): number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
}

/** Prüft einen gespeicherten Eintrag; ungültige liefern undefined. */
function sanitizeStored(raw: unknown, scope: NoteScope): Note | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const title = cleanText(r.title, NOTE_LIMITS.title);
  const tip = cleanText(r.tip, NOTE_LIMITS.tip);
  if (!title || !tip) return undefined;
  const now = Date.now();
  const created = typeof r.created === 'number' && Number.isFinite(r.created) ? r.created : now;
  return {
    id: cleanText(r.id, 60) && !PLAYBOOK_NOTES.some((p) => p.id === r.id) ? cleanText(r.id, 60) : newId(),
    title,
    tip,
    tags: cleanTags(r.tags),
    kind: NOTE_KINDS.includes(r.kind as NoteKind) ? (r.kind as NoteKind) : 'tip',
    scope,
    // Playbook-Quelle lässt sich nicht einschleusen.
    source: SOURCES.includes(r.source as string) && r.source !== 'playbook' ? (r.source as NoteSource) : 'ai',
    status: NOTE_STATUSES.includes(r.status as string) ? (r.status as Note['status']) : 'neu',
    ...(r.pinned ? { pinned: true } : {}),
    helpful: num(r.helpful),
    unhelpful: num(r.unhelpful),
    uses: num(r.uses),
    created,
    updated: typeof r.updated === 'number' && Number.isFinite(r.updated) ? r.updated : created,
  };
}

function parseList(raw: unknown, scope: NoteScope): Note[] {
  const arr = Array.isArray(raw) ? raw : raw && typeof raw === 'object' && Array.isArray((raw as { notes?: unknown }).notes) ? (raw as { notes: unknown[] }).notes : [];
  const seen = new Set<string>();
  const out: Note[] = [];
  for (const item of arr) {
    const n = sanitizeStored(item, scope);
    if (!n || seen.has(n.id)) continue;
    seen.add(n.id);
    out.push(n);
  }
  return out;
}

function storage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

function readGlobal(): Note[] {
  try {
    const raw = storage()?.getItem(AI_STORAGE_KEYS.notesGlobal);
    return raw ? parseList(JSON.parse(raw), 'global') : [];
  } catch {
    return [];
  }
}
function readWorld(ctx: NotesCtx): Note[] {
  return parseList(ctx.store.getState().world.extensions?.[NOTES_EXTENSION_KEY], 'world');
}
function load(ctx: NotesCtx, scope: NoteScope): Note[] {
  return scope === 'global' ? readGlobal() : readWorld(ctx);
}
function save(ctx: NotesCtx, scope: NoteScope, notes: Note[]): void {
  if (scope === 'global') {
    try {
      storage()?.setItem(AI_STORAGE_KEYS.notesGlobal, JSON.stringify({ version: STORE_VERSION, notes }));
    } catch {
      /* Speicher voll oder gesperrt: Notizen gehen nur für diese Sitzung verloren */
    }
  } else {
    ctx.store.getState().setExtension(NOTES_EXTENSION_KEY, notes.length ? { version: STORE_VERSION, notes } : undefined);
  }
}
function changed(ctx: NotesCtx, scope: NoteScope | 'all'): void {
  ctx.bus.emit('notes.changed', { scope });
}
const maxFor = (scope: NoteScope) => (scope === 'global' ? NOTE_LIMITS.globalMax : NOTE_LIMITS.worldMax);

/** Schafft Platz: wirft die schwächsten nicht angepinnten Einträge hinaus (veraltet zuerst, dann alt und ungenutzt). */
function trim(notes: Note[], scope: NoteScope, keepId?: string): void {
  const max = maxFor(scope);
  while (notes.length > max) {
    const value = (n: Note) => (n.status === 'veraltet' ? -100 : 0) + n.helpful * 3 - n.unhelpful * 2 + n.uses + (n.status === 'bestaetigt' ? 5 : 0) + n.updated / 1e13;
    const victim = notes.filter((n) => !n.pinned && n.id !== keepId).sort((a, b) => value(a) - value(b))[0];
    if (!victim) throw new Error(`Das Erfahrungsbuch (${scope === 'global' ? 'global' : 'Welt'}) ist voll (${max}) und enthält nur angepinnte Einträge.`);
    notes.splice(notes.indexOf(victim), 1);
  }
}

function playbook(): Note[] {
  return PLAYBOOK_NOTES.map((n) => ({ ...n, source: 'playbook' as const }));
}

export function listNotes(ctx: NotesCtx, opts: ListOptions = {}): Note[] {
  const scope = opts.scope ?? 'all';
  const all: Note[] = [];
  if (scope === 'all' || scope === 'world') all.push(...readWorld(ctx));
  if (scope === 'all' || scope === 'global') all.push(...readGlobal());
  if (opts.includePlaybook !== false && scope !== 'world') all.push(...playbook());
  const visible = opts.includeStale ? all : all.filter((n) => n.status !== 'veraltet');
  // Angepinnte zuerst, dann zuletzt geänderte.
  return visible.sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updated - a.updated);
}

function findSimilar(notes: Note[], title: string, tags: string[]): Note | undefined {
  let best: Note | undefined;
  let bestScore = 0;
  for (const n of notes) {
    const t = titleSimilarity(n.title, title);
    const ts = tagSimilarity(n.tags, tags);
    const score = t >= 0.99 ? 2 : t >= 0.7 || (t >= 0.5 && ts >= 0.5) ? t + ts : 0;
    if (score > bestScore) {
      best = n;
      bestScore = score;
    }
  }
  return best;
}

/** Legt einen Eintrag an oder führt ihn mit einem sehr ähnlichen (Titel/Tags) zusammen (merged = true). */
export function addNote(ctx: NotesCtx, input: NewNote): { note: Note; merged: boolean } {
  const title = cleanText(input.title, NOTE_LIMITS.title);
  const tip = cleanText(input.tip, NOTE_LIMITS.tip);
  if (!title) throw new Error('Der Titel der Notiz darf nicht leer sein.');
  if (!tip) throw new Error('Der Tipp der Notiz darf nicht leer sein.');
  const scope: NoteScope = input.scope === 'world' ? 'world' : 'global';
  const tags = cleanTags(input.tags);
  const notes = load(ctx, scope);
  const now = Date.now();
  const similar = findSimilar(notes, title, tags);
  if (similar) {
    // Von Hand geschriebene oder angepinnte Tipps überschreibt die KI nicht.
    if (!(input.source !== 'user' && (similar.source === 'user' || similar.pinned))) similar.tip = tip;
    similar.tags = cleanTags([...similar.tags, ...tags]);
    if (input.kind && NOTE_KINDS.includes(input.kind)) similar.kind = input.kind;
    if (input.pinned) similar.pinned = true;
    if (similar.status === 'veraltet') {
      similar.status = 'neu';
      similar.unhelpful = 0;
    }
    if (input.source === 'user') similar.source = 'user';
    similar.updated = now;
    save(ctx, scope, notes);
    changed(ctx, scope);
    return { note: similar, merged: true };
  }
  const note: Note = {
    id: newId(),
    title,
    tip,
    tags,
    kind: NOTE_KINDS.includes(input.kind as NoteKind) ? (input.kind as NoteKind) : 'tip',
    scope,
    source: input.source === 'user' ? 'user' : 'ai',
    status: 'neu',
    ...(input.pinned ? { pinned: true } : {}),
    helpful: 0,
    unhelpful: 0,
    uses: 0,
    created: now,
    updated: now,
  };
  notes.push(note);
  trim(notes, scope, note.id);
  save(ctx, scope, notes);
  changed(ctx, scope);
  return { note, merged: false };
}

/** Sucht den gespeicherten Eintrag (nicht Playbook) samt Liste und Bereich. */
function locate(ctx: NotesCtx, id: string): { notes: Note[]; note: Note; scope: NoteScope } | undefined {
  for (const scope of ['world', 'global'] as const) {
    const notes = load(ctx, scope);
    const note = notes.find((n) => n.id === id);
    if (note) return { notes, note, scope };
  }
  return undefined;
}

export function updateNote(ctx: NotesCtx, id: string, patch: NotePatch): Note {
  if (PLAYBOOK_NOTES.some((n) => n.id === id)) throw new Error('Mitgelieferte Tipps (Playbook) sind schreibgeschützt.');
  const hit = locate(ctx, id);
  if (!hit) throw new Error(`Keine Notiz mit der id „${id}“.`);
  const { note, notes, scope } = hit;
  if (patch.title !== undefined) {
    const t = cleanText(patch.title, NOTE_LIMITS.title);
    if (!t) throw new Error('Der Titel der Notiz darf nicht leer sein.');
    note.title = t;
  }
  if (patch.tip !== undefined) {
    const t = cleanText(patch.tip, NOTE_LIMITS.tip);
    if (!t) throw new Error('Der Tipp der Notiz darf nicht leer sein.');
    note.tip = t;
  }
  if (patch.tags !== undefined) note.tags = cleanTags(patch.tags);
  if (patch.kind !== undefined && NOTE_KINDS.includes(patch.kind)) note.kind = patch.kind;
  if (patch.pinned !== undefined) {
    if (patch.pinned) note.pinned = true;
    else delete note.pinned;
  }
  if (patch.status !== undefined && NOTE_STATUSES.includes(patch.status)) {
    note.status = patch.status;
    // Wer den Status von Hand setzt, setzt die Zähler zurück, damit die Alterung nicht sofort wieder greift.
    if (patch.status !== 'veraltet') note.unhelpful = 0;
  }
  note.updated = Date.now();
  save(ctx, scope, notes);
  changed(ctx, scope);
  return note;
}

export function removeNote(ctx: NotesCtx, id: string): boolean {
  const hit = locate(ctx, id);
  if (!hit) return false;
  hit.notes.splice(hit.notes.indexOf(hit.note), 1);
  save(ctx, hit.scope, hit.notes);
  changed(ctx, hit.scope);
  return true;
}

/** „Hat geholfen“ / „nicht geholfen“; wiederholt negative Rückmeldung ohne Hilfe lässt den Tipp veralten. */
export function feedbackNote(ctx: NotesCtx, id: string, helpful: boolean): Note | undefined {
  const pb = PLAYBOOK_NOTES.find((n) => n.id === id);
  if (pb) return { ...pb, source: 'playbook' };
  const hit = locate(ctx, id);
  if (!hit) return undefined;
  const { note, notes, scope } = hit;
  if (helpful) {
    note.helpful += 1;
    note.status = 'bestaetigt';
  } else {
    note.unhelpful += 1;
    if (note.unhelpful >= STALE_AFTER_UNHELPFUL && note.helpful === 0) note.status = 'veraltet';
  }
  save(ctx, scope, notes);
  changed(ctx, scope);
  return note;
}

/** Zählt, dass Tipps einem Auftrag mitgegeben oder gelesen wurden (ohne Ereignis, kein Neuzeichnen nötig). */
export function markUsed(ctx: NotesCtx, ids: string[]): void {
  if (!ids.length) return;
  // Nur global: ein Schreiben in die Welt würde sie als geändert markieren.
  for (const scope of ['global'] as const) {
    const notes = load(ctx, scope);
    let dirty = false;
    for (const n of notes) {
      if (ids.includes(n.id)) {
        n.uses += 1;
        dirty = true;
      }
    }
    if (dirty) save(ctx, scope, notes);
  }
}

/** Sucht passende Tipps (Stichwörter und Tags in Titel, Tipp, Tags), beste zuerst. */
export function searchNotes(ctx: NotesCtx, query: string, opts: SearchOptions = {}): Array<{ note: Note; score: number }> {
  return rankNotes(listNotes(ctx, opts), query, { tags: opts.tags, limit: opts.limit ?? 5 });
}

/** Kompakter Titelindex (für Auftrag und MCP): angepinnte und hilfreiche zuerst. */
export function noteIndex(ctx: NotesCtx, opts: ListOptions = {}): NoteIndexEntry[] {
  return listNotes(ctx, opts)
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.helpful - a.helpful || b.updated - a.updated)
    .slice(0, NOTE_LIMITS.indexMax)
    .map((n) => ({ id: n.id, title: n.title, tags: n.tags, kind: n.kind, scope: n.scope }));
}

/** Alle Einträge als JSON (globale und Welt-Notizen; ohne Playbook). */
export function exportNotes(ctx: NotesCtx): string {
  return JSON.stringify({ version: STORE_VERSION, notes: listNotes(ctx, { includePlaybook: false, includeStale: true }) }, null, 2);
}

/** Importiert eine Exportdatei; ungültige Einträge werden übersprungen, ähnliche zusammengeführt. */
export function importNotes(ctx: NotesCtx, json: string): { added: number; skipped: number } {
  let added = 0;
  let skipped = 0;
  let data: unknown;
  try {
    data = JSON.parse(json);
  } catch {
    return { added: 0, skipped: 1 };
  }
  const list = Array.isArray(data) ? data : data && typeof data === 'object' && Array.isArray((data as { notes?: unknown }).notes) ? (data as { notes: unknown[] }).notes : undefined;
  if (!list) return { added: 0, skipped: 1 };
  for (const item of list) {
    const scope: NoteScope = (item as { scope?: string } | null)?.scope === 'world' ? 'world' : 'global';
    const n = sanitizeStored(item, scope);
    if (!n) {
      skipped += 1;
      continue;
    }
    try {
      const r = addNote(ctx, { title: n.title, tip: n.tip, tags: n.tags, kind: n.kind, scope, source: n.source === 'user' ? 'user' : 'ai', pinned: n.pinned });
      if (!r.merged) {
        // Zähler und Status des Exports übernehmen.
        const notes = load(ctx, scope);
        const stored = notes.find((x) => x.id === r.note.id);
        if (stored) {
          stored.helpful = n.helpful;
          stored.unhelpful = n.unhelpful;
          stored.status = n.status;
          save(ctx, scope, notes);
        }
      }
      added += 1;
    } catch {
      skipped += 1;
    }
  }
  if (added) changed(ctx, 'all');
  return { added, skipped };
}
