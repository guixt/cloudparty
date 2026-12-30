/**
 * KI für Skripte: beantwortet `world.askAi`. Hier liegen Erlaubnis je Welt, Höchstzahl, Zähler, Zeitlimit und die Prüfung
 * der vorgeschlagenen Aktion. Skripte sehen weder Schlüssel noch Netz; die KI bekommt keine Werkzeuge.
 */
import { createStore } from 'zustand/vanilla';
import { AI_STORAGE_KEYS } from '../../../shared/aiTools';
import { SCRIPT_AI_LIMITS, allowedAction, clipAnswer, type ScriptAiAnswer, type ScriptAiMock, type ScriptAiReason, type ScriptAiRequest } from '../../../shared/scriptAi';
import { gameClock } from '../../core/clock';
import { AiError, streamMessage, type MessageRequest, type MessageResult } from '../core/client';
import { logEvent } from '../core/log';
import { getScriptModel, hasApiKey } from '../core/settings';
import { ANSWER_SCHEMA, buildScriptPrompt } from './prompt';

/** ask = noch nicht entschieden; test = Testantworten statt echter Anfragen. */
export type ScriptAiConsent = 'ask' | 'off' | 'test' | 'on';
export interface ScriptAiState {
  /** Laufende Skripte der Welt, die die KI nutzen. */
  users: number;
  /** Welt, für die die Erlaubnis gilt ('' = noch keine geladen). */
  world: string;
  consent: ScriptAiConsent;
  used: number;
  limit: number;
  tokens: number;
  pending: number;
  testing: boolean;
}
/** Eine Anfrage während eines Skripttests. */
export interface ScriptAiTestCall {
  request: ScriptAiRequest;
  answer: ScriptAiAnswer;
  /** Vorgeschlagene, aber nicht erlaubte Aktion. */
  rejected?: string;
}
export type AskModel = (req: MessageRequest) => Promise<MessageResult>;

const MESSAGES: Record<ScriptAiReason, string> = {
  off: 'Die KI ist für Skripte in dieser Welt ausgeschaltet.',
  no_key: 'Es ist kein API-Schlüssel hinterlegt.',
  limit: 'Die Höchstzahl an KI-Anfragen in dieser Sitzung ist erreicht.',
  busy: 'Die letzte Frage ist noch offen.',
  timeout: 'Die KI hat nicht rechtzeitig geantwortet.',
  error: 'Die KI-Anfrage ist fehlgeschlagen.',
};
const failed = (reason: ScriptAiReason, message = MESSAGES[reason]): ScriptAiAnswer => ({ ok: false, reason, message });

const get = (s: () => Storage, key: string): string => {
  try {
    return s().getItem(key) ?? '';
  } catch {
    return '';
  }
};
const put = (s: () => Storage, key: string, value: string): void => {
  try {
    s().setItem(key, value);
  } catch {
    /* Speicher gesperrt */
  }
};
const local = () => localStorage;
const session = () => sessionStorage;
const clampLimit = (raw: unknown): number => {
  const r = SCRIPT_AI_LIMITS.perSession;
  const n = Math.round(Number(raw));
  return raw === '' || !Number.isFinite(n) ? r.default : Math.min(r.max, Math.max(r.min, n));
};
function consents(): Record<string, ScriptAiConsent> {
  try {
    const v = JSON.parse(get(local, AI_STORAGE_KEYS.scriptWorlds) || '{}') as unknown;
    return typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, ScriptAiConsent>) : {};
  } catch {
    return {};
  }
}
/** Erlaubnis einer Welt; alles Unbekannte zählt als „noch nicht entschieden“. */
function consentOf(world: string): ScriptAiConsent {
  const all = consents();
  const v = Object.hasOwn(all, world) ? all[world] : 'ask';
  return v === 'on' || v === 'off' || v === 'test' ? v : 'ask';
}

/** Zieht Text und Aktion aus der Antwort des Modells; null = unbrauchbar. */
function readAnswer(result: MessageResult): { text: string; action: unknown } | null {
  if (result.stopReason !== 'end_turn') return null;
  const block = result.content.filter((b) => b.type === 'text').pop();
  try {
    const v = JSON.parse(block?.type === 'text' ? block.text : '') as { text?: unknown; action?: unknown };
    return typeof v?.text === 'string' && v.text.trim() ? { text: v.text, action: v.action } : null;
  } catch {
    return null;
  }
}

export class ScriptAiService {
  readonly store = createStore<ScriptAiState>(() => ({ users: 0, world: '', consent: 'ask', used: clampUsed(get(session, AI_STORAGE_KEYS.scriptUsed)), limit: clampLimit(get(local, AI_STORAGE_KEYS.scriptLimit)), tokens: 0, pending: 0, testing: false }));
  private open = new Set<AbortController>();
  private test: { answers: ScriptAiMock[]; calls: ScriptAiTestCall[] } | null = null;

  constructor(private readonly askModel: AskModel = streamMessage) {}

  testing = (): boolean => this.test !== null;
  setUsers = (users: number): void => this.store.setState({ users });
  /** Bei jeder geladenen Welt aufrufen: Die Erlaubnis gilt nur für diese eine. */
  setWorld(world: string): void {
    this.store.setState({ world, consent: consentOf(world) });
  }
  hasDecided = (world: string): boolean => consentOf(world) !== 'ask';

  setConsent(consent: Exclude<ScriptAiConsent, 'ask'>): void {
    const { world } = this.store.getState();
    if (world) put(local, AI_STORAGE_KEYS.scriptWorlds, JSON.stringify({ ...consents(), [world]: consent }));
    this.store.setState({ consent });
    if (consent !== 'on') for (const c of this.open) c.abort();
  }
  setLimit(limit: number): void {
    const value = clampLimit(limit);
    put(local, AI_STORAGE_KEYS.scriptLimit, String(value));
    this.store.setState({ limit: value });
  }
  resetUsed(): void {
    this.setUsed(0);
    this.store.setState({ tokens: 0 });
  }
  private setUsed(used: number): void {
    put(session, AI_STORAGE_KEYS.scriptUsed, String(used));
    this.store.setState({ used });
  }

  /** Beginnt einen Skripttest: Bis `end` geht keine Anfrage mehr hinaus, auch nicht von anderen Skripten. */
  beginTest(answers: ScriptAiMock[]): { calls: ScriptAiTestCall[]; end(): void } {
    const test = { answers: [...answers], calls: [] as ScriptAiTestCall[] };
    this.test = test;
    this.store.setState({ testing: true });
    return {
      calls: test.calls,
      end: () => {
        if (this.test !== test) return;
        this.test = null;
        this.store.setState({ testing: false });
      },
    };
  }

  /** Ohne Vorgabe wiederholt die Testantwort die Frage und schlägt eine Aktion vor, deren Name in der Frage steht. */
  private mock(req: ScriptAiRequest, given?: ScriptAiMock): { answer: ScriptAiAnswer; rejected?: string } {
    if (given?.error) return { answer: failed(given.error) };
    const words = req.question.toLowerCase();
    const guess = req.actions.find((a) => words.includes(a.name.toLowerCase()) || words.includes(a.name.toLowerCase().replace(/[_-]/g, ' ')))?.name;
    return this.accept(given?.text ?? `[Testantwort] Du hast gefragt: ${req.question}`, given ? given.action : guess, req);
  }
  private accept(text: string, action: unknown, req: ScriptAiRequest): { answer: ScriptAiAnswer; rejected?: string } {
    const allowed = allowedAction(action, req.actions);
    return { answer: { ok: true, text: clipAnswer(text), action: allowed }, ...(typeof action === 'string' && action && !allowed ? { rejected: action.slice(0, 60) } : {}) };
  }

  ask = async (req: ScriptAiRequest, signal: AbortSignal): Promise<ScriptAiAnswer> => {
    const test = this.test;
    if (test) {
      const r = this.mock(req, test.answers.shift());
      test.calls.push({ request: req, ...r });
      return r.answer;
    }
    const state = this.store.getState();
    if (gameClock.isHeld) return failed('off', 'Während einer Videoaufnahme antwortet die KI nicht.');
    if (state.consent === 'test') return this.mock(req).answer;
    if (state.consent !== 'on') return failed('off');
    if (!hasApiKey()) return failed('no_key');
    if (state.used >= state.limit) return failed('limit');

    this.setUsed(state.used + 1);
    const control = new AbortController();
    const cancel = () => control.abort();
    signal.addEventListener('abort', cancel);
    if (signal.aborted) cancel();
    this.open.add(control);
    this.store.setState((s) => ({ pending: s.pending + 1 }));
    let late = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const model = getScriptModel();
    const started = Date.now();
    let answer: ScriptAiAnswer;
    try {
      const { system, prompt } = buildScriptPrompt(req);
      const stopped = new Promise<never>((_, reject) => {
        const stop = () => reject(new AiError('Abgebrochen.', true));
        if (control.signal.aborted) stop();
        control.signal.addEventListener('abort', stop);
        timer = setTimeout(() => {
          late = true;
          cancel();
        }, SCRIPT_AI_LIMITS.timeoutMs);
      });
      const result = await Promise.race([
        // Das Nachdenken zählt zur Ausgabe, darum deutlich mehr als die Antwort selbst braucht
        this.askModel({ system, messages: [{ role: 'user', content: prompt }], maxTokens: 3000, effort: 'low', schema: ANSWER_SCHEMA, model, signal: control.signal }),
        stopped,
      ]);
      const tokens = result.inputTokens + result.cacheReadTokens + result.cacheWriteTokens + result.outputTokens;
      this.store.setState((s) => ({ tokens: s.tokens + tokens }));
      const got = readAnswer(result);
      const r = got ? this.accept(got.text, got.action, req) : { answer: failed('error', result.stopReason === 'refusal' ? 'Die KI möchte darauf nicht antworten.' : 'Die KI hat keine brauchbare Antwort geliefert.') };
      answer = r.answer;
      logEvent('skript-ki', { modell: model, ok: answer.ok, ms: Date.now() - started, tokens, ...(r.rejected ? { abgelehnte_aktion: r.rejected } : {}) }, { frage: req.question, antwort: answer.ok ? answer.text : answer.message });
    } catch (error) {
      const aborted = error instanceof AiError && error.aborted;
      answer = late ? failed('timeout') : aborted ? failed('off', 'Die Anfrage wurde abgebrochen.') : failed('error', error instanceof AiError ? error.message : undefined);
      logEvent('skript-ki', { modell: model, ok: false, ms: Date.now() - started, grund: answer.ok ? '' : answer.reason, meldung: answer.ok ? '' : answer.message });
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      this.open.delete(control);
      this.store.setState((s) => ({ pending: s.pending - 1 }));
    }
    return answer;
  };
}
function clampUsed(raw: string): number {
  const n = Math.floor(Number(raw));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Der Dienst der App (Skript-Laufzeit, Skripttest und Oberfläche teilen ihn). */
export const scriptAi = new ScriptAiService();
/** Schlüssel der Erlaubnis: Server und Welt, damit gleiche Namen auf verschiedenen Servern getrennt bleiben. Ohne id ('') wird nichts gemerkt. */
export const scriptAiWorldKey = (server: string | null | undefined, id: string | undefined): string => (id ? `${server || 'lokal'}|${id}` : '');
