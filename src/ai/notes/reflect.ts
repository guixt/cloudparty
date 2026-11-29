/**
 * Lernschritt am Auftragsende: Erkennt „Werkzeugfehler, später Erfolg desselben Werkzeugs“ und lässt ein günstiges
 * Modell daraus höchstens ein paar Tipps für das Erfahrungsbuch formulieren. Aus: Einstellung `reflect` (Standard aus).
 */
import { AI_MODELS, AI_STORAGE_KEYS } from '../../../shared/aiTools';
import { DEFAULT_NOTES_MODE, NOTE_LIMITS, type NoteKind, type NotesMode } from '../../../shared/notes';
import { streamMessage } from '../core/client';
import { MAX_TIPS, reflectSystemPrompt } from '../core/promptReflect';
import { getReflect, setReflect } from './reflectSetting';
import { addNote, listNotes, type NotesCtx } from './store';

/** Höchstens so viele Tipps pro Lernschritt. */
export const REFLECT_MAX_TIPS = MAX_TIPS;
/** Höchstens so viele Fehler-Erfolg-Paare werden dem Modell gezeigt. */
export const REFLECT_MAX_RECOVERIES = 4;
const REFLECT_MAX_TOKENS = 600;
const CLIP = 300;

/** Ein Werkzeugaufruf, wie ihn die Ergebnisschleife sieht. */
export interface ToolTrace {
  name: string;
  ok: boolean;
  input?: unknown;
  /** Kurzer Satz oder (gekürzter) Ergebnistext. */
  result: string;
}
export interface Recovery {
  tool: string;
  failedInput?: unknown;
  error: string;
  okInput?: unknown;
  okResult: string;
}

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
export { getReflect, setReflect };
function getNotesMode(): NotesMode {
  try {
    const v = storage()?.getItem(AI_STORAGE_KEYS.notesMode);
    return v === 'off' || v === 'ask' || v === 'auto' ? v : DEFAULT_NOTES_MODE;
  } catch {
    return DEFAULT_NOTES_MODE;
  }
}

/** Findet je Werkzeug den ersten Fehler, auf den später ein Erfolg desselben Werkzeugs folgt. */
export function detectRecoveries(trace: ToolTrace[]): Recovery[] {
  const out: Recovery[] = [];
  const seen = new Set<string>();
  const firstFail = new Map<string, ToolTrace>();
  for (const t of trace) {
    if (!t.ok) {
      if (!firstFail.has(t.name)) firstFail.set(t.name, t);
      continue;
    }
    const failed = firstFail.get(t.name);
    if (failed && !seen.has(t.name)) {
      seen.add(t.name);
      out.push({ tool: t.name, failedInput: failed.input, error: failed.result, okInput: t.input, okResult: t.result });
    }
    firstFail.delete(t.name);
  }
  return out.slice(0, REFLECT_MAX_RECOVERIES);
}

const clipText = (v: unknown): string => {
  const s = typeof v === 'string' ? v : (JSON.stringify(v) ?? '');
  return s.length > CLIP ? `${s.slice(0, CLIP)}…` : s;
};

/** Nachricht an das günstige Modell: die Fälle stehen als Daten in einem Rahmen. */
export function buildReflectMessage(recoveries: Recovery[]): string {
  const cases = recoveries.map((r, i) => `${i + 1}. Werkzeug ${r.tool}\n   Fehlversuch: ${clipText(r.failedInput)}\n   Fehler: ${clipText(r.error)}\n   Gelungen mit: ${clipText(r.okInput)}`);
  return `<faelle>\n${cases.join('\n')}\n</faelle>`;
}

const KINDS: NoteKind[] = ['tip', 'fehler', 'rezept', 'vorliebe'];
interface RawTip {
  title?: unknown;
  tip?: unknown;
  tags?: unknown;
  kind?: unknown;
}
export interface ReflectTip {
  title: string;
  tip: string;
  tags: string[];
  kind: NoteKind;
}
/** Liest die JSON-Antwort des Modells tolerant (auch in Codezäunen oder mit Text drumherum). */
export function parseTips(text: string): ReflectTip[] {
  const start = text.indexOf('[');
  const end = text.lastIndexOf(']');
  if (start < 0 || end <= start) return [];
  let raw: unknown;
  try {
    raw = JSON.parse(text.slice(start, end + 1));
  } catch {
    return [];
  }
  if (!Array.isArray(raw)) return [];
  const tips: ReflectTip[] = [];
  for (const item of raw as RawTip[]) {
    if (!item || typeof item.title !== 'string' || typeof item.tip !== 'string') continue;
    const title = item.title.trim().slice(0, NOTE_LIMITS.title);
    const tip = item.tip.trim().slice(0, NOTE_LIMITS.tip);
    if (!title || !tip) continue;
    const tags = Array.isArray(item.tags) ? item.tags.filter((t): t is string => typeof t === 'string').map((t) => t.trim().toLowerCase().slice(0, NOTE_LIMITS.tagLength)).filter(Boolean).slice(0, NOTE_LIMITS.tags) : [];
    const kind = KINDS.includes(item.kind as NoteKind) ? (item.kind as NoteKind) : 'fehler';
    tips.push({ title, tip, tags, kind });
    if (tips.length >= REFLECT_MAX_TIPS) break;
  }
  return tips;
}

/** Günstigstes Modell der Liste (Haiku). */
export function reflectModel(): string | undefined {
  return AI_MODELS.find((m) => m.id.includes('haiku'))?.id;
}

/**
 * Führt den Lernschritt aus und speichert die Tipps (global). Gibt die Titel der gespeicherten Tipps zurück.
 * Wirft nie: ein misslungener Lernschritt darf den Auftrag nicht stören.
 */
export async function runReflect(ctx: NotesCtx, trace: ToolTrace[], opts: { signal?: AbortSignal; ask?: typeof streamMessage } = {}): Promise<string[]> {
  if (!getReflect() || getNotesMode() !== 'auto') return [];
  const recoveries = detectRecoveries(trace);
  if (recoveries.length === 0) return [];
  try {
    const model = reflectModel();
    const result = await (opts.ask ?? streamMessage)({
      system: reflectSystemPrompt(),
      messages: [{ role: 'user', content: buildReflectMessage(recoveries) }],
      maxTokens: REFLECT_MAX_TOKENS,
      ...(model ? { model } : {}),
      ...(opts.signal ? { signal: opts.signal } : {}),
    });
    const text = result.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
    const saved: string[] = [];
    const known = new Set(listNotes(ctx, { scope: 'global', includeStale: true }).map((n) => n.title.toLowerCase()));
    let room = NOTE_LIMITS.globalMax - known.size;
    for (const t of parseTips(text)) {
      if (room <= 0 || known.has(t.title.toLowerCase())) continue;
      room -= 1;
      addNote(ctx, { ...t, scope: 'global', source: 'ai' });
      saved.push(t.title);
    }
    return saved;
  } catch {
    return [];
  }
}
