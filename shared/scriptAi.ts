/**
 * VERTRAG: Skripte dürfen die KI etwas fragen (`world.askAi` → `onAi`). Doku: docs/skript-ki.md.
 *
 * Die KI redet nur: Sie hat hier keine Werkzeuge und kann höchstens eine Aktion aus der Liste des Skripts vorschlagen.
 * Worker, Host und KI-Dienst prüfen mit denselben Funktionen; der Worker gilt als nicht vertrauenswürdig.
 */
export const SCRIPT_AI_LIMITS = {
  question: 500,
  /** Rolle und Lage, je Zeichen. */
  role: 4000,
  context: 4000,
  /** Gemerkte Fragen und Antworten je Anfrage (ältere fallen weg), Zeichen je Text. */
  history: 10,
  historyText: 600,
  actions: 12,
  actionDescription: 200,
  answer: 600,
  /** Mindestabstand je Skript und Zeitlimit je Anfrage. */
  cooldownMs: 3000,
  timeoutMs: 20_000,
  /** Anfragen je Sitzung (Browser-Tab), einstellbar. */
  perSession: { min: 1, max: 500, default: 30 },
} as const;

export interface ScriptAiAction {
  name: string;
  description: string;
}
export interface ScriptAiTurn {
  question: string;
  answer: string;
}
/** Geprüfte Anfrage eines Skripts. */
export interface ScriptAiRequest {
  role: string;
  question: string;
  context: string;
  history: ScriptAiTurn[];
  actions: ScriptAiAction[];
  /** Wer fragt: Nur der Browser dieser Person schickt die Anfrage ab. */
  avatarId: string;
}

export const SCRIPT_AI_REASONS = ['off', 'no_key', 'limit', 'busy', 'timeout', 'error'] as const;
/** off = nicht erlaubt, no_key = kein Schlüssel, limit = Höchstzahl erreicht, busy = zu schnell hintereinander, timeout, error. */
export type ScriptAiReason = (typeof SCRIPT_AI_REASONS)[number];
export type ScriptAiAnswer = { ok: true; text: string; action: string | null } | { ok: false; reason: ScriptAiReason; message: string };
/** Was `onAi(result)` bekommt. */
export type ScriptAiResult = ScriptAiAnswer & { id: number; question: string; avatarId: string };

/** Testantwort (script_test): Text und Aktion oder ein Fehlergrund. */
export interface ScriptAiMock {
  text?: string;
  action?: string;
  error?: ScriptAiReason;
}

/** Nutzt der Quelltext die KI? */
export const usesScriptAi = (source: string): boolean => /\bworld\s*\.\s*askAi\b/.test(source);

const ACTION_NAME = /^[\p{L}\p{N}_-]{1,40}$/u;
const cut = (s: string, max: number) => (s.length > max ? s.slice(0, max) : s);

function text(value: unknown, what: string, max: number, required: boolean): string {
  if (value === undefined || value === null) {
    if (required) throw new TypeError(`askAi: ${what} fehlt`);
    return '';
  }
  const s = typeof value === 'string' ? value : typeof value === 'object' ? JSON.stringify(value) : String(value);
  if (required && !s.trim()) throw new TypeError(`askAi: ${what} ist leer`);
  if (s.length > max) throw new TypeError(`askAi: ${what} ist zu lang (${s.length} von höchstens ${max} Zeichen)`);
  return s;
}

/** Prüft und bereinigt eine Anfrage; wirft TypeError mit deutscher Meldung. Die Frage kommt von Menschen und wird gekürzt statt abgelehnt. */
export function normalizeAskAi(raw: unknown): ScriptAiRequest {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new TypeError("askAi: ein Objekt wird erwartet, z. B. { role: '…', question: text, avatarId: avatar.id }");
  const o = raw as Record<string, unknown>;
  const L = SCRIPT_AI_LIMITS;
  if (o.history !== undefined && !Array.isArray(o.history)) throw new TypeError('askAi: history muss eine Liste aus { question, answer } sein');
  if (o.actions !== undefined && !Array.isArray(o.actions)) throw new TypeError('askAi: actions muss eine Liste aus { name, description } sein');
  const actions = ((o.actions ?? []) as unknown[]).map((a): ScriptAiAction => {
    const item = (typeof a === 'string' ? { name: a } : (a ?? {})) as Record<string, unknown>;
    if (typeof item.name !== 'string' || !ACTION_NAME.test(item.name) || item.name === '-') throw new TypeError('askAi: Aktionsnamen bestehen aus 1 bis 40 Buchstaben, Ziffern, _ oder -');
    return { name: item.name, description: text(item.description, `Beschreibung von „${item.name}“`, L.actionDescription, false) };
  });
  if (actions.length > L.actions) throw new TypeError(`askAi: höchstens ${L.actions} Aktionen`);
  if (new Set(actions.map((a) => a.name)).size !== actions.length) throw new TypeError('askAi: Aktionsnamen müssen eindeutig sein');
  return {
    role: text(o.role, 'role', L.role, true),
    question: cut(text(o.question, 'question', 100_000, true).trim(), L.question),
    context: text(o.context, 'context', L.context, false),
    history: ((o.history ?? []) as unknown[]).slice(-L.history).map((h) => {
      const t = (h ?? {}) as Record<string, unknown>;
      return { question: cut(text(t.question, 'history.question', 100_000, false), L.historyText), answer: cut(text(t.answer, 'history.answer', 100_000, false), L.historyText) };
    }),
    actions,
    avatarId: text(o.avatarId, 'avatarId', 200, true),
  };
}

/** Nur eine erlaubte Aktion kommt durch, alles andere wird zu null. */
export const allowedAction = (action: unknown, actions: readonly ScriptAiAction[]): string | null => (typeof action === 'string' && actions.some((a) => a.name === action) ? action : null);

/** Kürzt eine Antwort möglichst am Satzende. */
export function clipAnswer(raw: string): string {
  const s = raw.trim();
  const max = SCRIPT_AI_LIMITS.answer;
  if (s.length <= max) return s;
  const head = s.slice(0, max - 1);
  const end = Math.max(head.lastIndexOf('. '), head.lastIndexOf('! '), head.lastIndexOf('? '));
  return end > max / 2 ? head.slice(0, end + 1) : `${head.slice(0, Math.max(head.lastIndexOf(' '), max / 2)).trimEnd()}…`;
}
