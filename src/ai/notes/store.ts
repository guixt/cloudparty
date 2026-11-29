/**
 * Erfahrungsbuch: Notizen (global im Browser + pro Welt in world.extensions). PLATZHALTER des Koordinators (nur im Speicher,
 * sehr einfach): Einheit „Notizen-Kern“ ersetzt diese Datei vollständig, die Signaturen bleiben gleich.
 */
import { NOTE_LIMITS, type Note, type NoteKind, type NoteScope, type NoteSource, type NoteStatus } from '../../../shared/notes';
import type { EventBus } from '../../core/events';
import type { WorldStore } from '../../core/store';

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

const memory: Note[] = [];
let counter = 0;

export function listNotes(_ctx: NotesCtx, opts: ListOptions = {}): Note[] {
  return memory.filter((n) => (opts.scope === undefined || opts.scope === 'all' || n.scope === opts.scope) && (opts.includeStale || n.status !== 'veraltet'));
}

/** Legt einen Eintrag an oder führt ihn mit einem sehr ähnlichen zusammen (merged = true). */
export function addNote(_ctx: NotesCtx, input: NewNote): { note: Note; merged: boolean } {
  const now = Date.now();
  const note: Note = {
    id: `n_${++counter}`,
    title: input.title.slice(0, NOTE_LIMITS.title),
    tip: input.tip.slice(0, NOTE_LIMITS.tip),
    tags: (input.tags ?? []).slice(0, NOTE_LIMITS.tags),
    kind: input.kind ?? 'tip',
    scope: input.scope ?? 'global',
    source: input.source ?? 'ai',
    status: 'neu' as NoteStatus,
    pinned: input.pinned,
    helpful: 0,
    unhelpful: 0,
    uses: 0,
    created: now,
    updated: now,
  };
  memory.push(note);
  return { note, merged: false };
}

export function updateNote(_ctx: NotesCtx, id: string, patch: NotePatch): Note {
  const n = memory.find((x) => x.id === id);
  if (!n) throw new Error(`Keine Notiz mit der id „${id}“.`);
  Object.assign(n, patch, { updated: Date.now() });
  return n;
}
export function removeNote(_ctx: NotesCtx, id: string): boolean {
  const i = memory.findIndex((x) => x.id === id);
  if (i < 0) return false;
  memory.splice(i, 1);
  return true;
}
/** „Hat geholfen“ / „nicht geholfen“; wiederholt negative Rückmeldung lässt den Tipp veralten. */
export function feedbackNote(_ctx: NotesCtx, id: string, helpful: boolean): Note | undefined {
  const n = memory.find((x) => x.id === id);
  if (!n) return undefined;
  if (helpful) n.helpful += 1;
  else n.unhelpful += 1;
  return n;
}
/** Zählt, dass Tipps einem Auftrag mitgegeben oder gelesen wurden. */
export function markUsed(_ctx: NotesCtx, ids: string[]): void {
  for (const n of memory) if (ids.includes(n.id)) n.uses += 1;
}
/** Sucht passende Tipps (Stichwörter in Titel, Tipp und Tags), beste zuerst. */
export function searchNotes(ctx: NotesCtx, query: string, opts: SearchOptions = {}): Array<{ note: Note; score: number }> {
  const words = query.toLowerCase().split(/[^a-zäöüß0-9_]+/).filter((w) => w.length >= 3);
  return listNotes(ctx, opts)
    .map((note) => ({ note, score: words.filter((w) => `${note.title} ${note.tip} ${note.tags.join(' ')}`.toLowerCase().includes(w)).length }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, opts.limit ?? 5);
}
/** Kompakter Titelindex (für Auftrag und MCP). */
export function noteIndex(ctx: NotesCtx, opts: ListOptions = {}): NoteIndexEntry[] {
  return listNotes(ctx, opts)
    .slice(0, NOTE_LIMITS.indexMax)
    .map((n) => ({ id: n.id, title: n.title, tags: n.tags, kind: n.kind, scope: n.scope }));
}
/** Alle Einträge als JSON (globale und Welt-Notizen; ohne Playbook). */
export function exportNotes(ctx: NotesCtx): string {
  return JSON.stringify({ version: 1, notes: listNotes(ctx, { includePlaybook: false, includeStale: true }).filter((n) => n.source !== 'playbook') });
}
/** Importiert eine Exportdatei; ungültige Einträge werden übersprungen. */
export function importNotes(ctx: NotesCtx, json: string): { added: number; skipped: number } {
  let added = 0;
  let skipped = 0;
  try {
    const data = JSON.parse(json) as { notes?: Partial<Note>[] };
    for (const n of data.notes ?? []) {
      if (typeof n.title !== 'string' || typeof n.tip !== 'string') {
        skipped += 1;
        continue;
      }
      addNote(ctx, { title: n.title, tip: n.tip, tags: n.tags, kind: n.kind, scope: n.scope, source: n.source === 'user' ? 'user' : 'ai' });
      added += 1;
    }
  } catch {
    skipped += 1;
  }
  return { added, skipped };
}
