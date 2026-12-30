/** Suche und Rangfolge für das Erfahrungsbuch (rein, ohne Speicher). */
import type { Note } from '../../../shared/notes';

const STOP = new Set(['und', 'oder', 'der', 'die', 'das', 'ein', 'eine', 'mit', 'für', 'fuer', 'von', 'auf', 'den', 'dem', 'ist', 'nicht', 'wie', 'the', 'and']);

/** Zerlegt Text in kleingeschriebene Wörter (≥ 3 Zeichen, ohne Füllwörter). */
export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-zäöüß0-9_]+/)
    .filter((w) => w.length >= 3 && !STOP.has(w));
}

const DAY = 86_400_000;

/** Bewertung eines Eintrags für eine Anfrage; 0 = kein Treffer (Pins und Aktualität allein reichen nie). */
export function scoreNote(note: Note, words: string[], tagFilter: string[] = [], now = Date.now()): number {
  const wanted = tagFilter.map((t) => t.toLowerCase());
  const tags = note.tags.map((t) => t.toLowerCase());
  if (wanted.length && !wanted.some((t) => tags.includes(t))) return 0;
  const title = note.title.toLowerCase();
  const tip = note.tip.toLowerCase();
  let hits = wanted.length;
  for (const w of words) {
    if (tags.some((t) => t === w)) hits += 3;
    else if (tags.some((t) => t.includes(w))) hits += 2;
    if (title.includes(w)) hits += 2;
    if (tip.includes(w)) hits += 1;
  }
  if (hits === 0) return 0;
  let score = hits;
  if (note.pinned) score += 3;
  score += Math.min(3, note.helpful) - Math.min(2, note.unhelpful) * 0.5;
  if (note.status === 'bestaetigt') score += 1;
  if (note.status === 'veraltet') score -= 2;
  const age = Math.max(0, now - note.updated) / DAY;
  score += Math.max(0, 1 - age / 90);
  return Math.max(0.01, score);
}

/** Beste zuerst; Gleichstand: neuere zuerst. */
export function rankNotes(notes: Note[], query: string, opts: { tags?: string[]; limit?: number; now?: number } = {}): Array<{ note: Note; score: number }> {
  const words = tokenize(query);
  return notes
    .map((note) => ({ note, score: scoreNote(note, words, opts.tags, opts.now) }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || b.note.updated - a.note.updated)
    .slice(0, opts.limit ?? 5);
}

/** Ähnlichkeit zweier Titel (0..1) über Wortmengen. */
export function titleSimilarity(a: string, b: string): number {
  const na = a.toLowerCase().replace(/\s+/g, ' ').trim();
  const nb = b.toLowerCase().replace(/\s+/g, ' ').trim();
  if (na === nb) return 1;
  const sa = new Set(tokenize(na));
  const sb = new Set(tokenize(nb));
  if (!sa.size || !sb.size) return 0;
  let inter = 0;
  for (const w of sa) if (sb.has(w)) inter += 1;
  return inter / (sa.size + sb.size - inter);
}

/** Anteil gemeinsamer Tags (0..1). */
export function tagSimilarity(a: string[], b: string[]): number {
  const sa = new Set(a.map((t) => t.toLowerCase()));
  const sb = new Set(b.map((t) => t.toLowerCase()));
  if (!sa.size || !sb.size) return 0;
  let inter = 0;
  for (const t of sa) if (sb.has(t)) inter += 1;
  return inter / (sa.size + sb.size - inter);
}
