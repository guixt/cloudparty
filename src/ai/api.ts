/**
 * Schnittstellen zwischen KI-Kern (Paket 13), Assistent-Oberfläche (Paket 14) und Editor-KI (Paket 15).
 * VERTRAG: nur der Koordinator ändert diese Datei. Paket 13 implementiert alles hier Beschriebene
 * und exportiert es aus `src/ai/core/index.ts`.
 */
import type { AiApprovalMode } from '../../shared/aiTools';


/** Rückfrage der KI an den Nutzer. */
export interface AskRequest {
  question: string;
  /** Antwortvorschläge als Knöpfe. */
  options?: string[];
  /** Freitext zusätzlich erlaubt (Standard: ja). */
  allowText?: boolean;
  /** Haken „als Tipp merken“ anbieten. */
  offerNote?: boolean;
}
/** Antwort des Nutzers; `null` (statt einer Antwort) = abgebrochen oder gestoppt. */
export interface AskAnswer {
  text: string;
  /** Index der gewählten Option, wenn eine Option gewählt wurde. */
  option?: number;
  /** Haken „als Tipp merken“ gesetzt. */
  remember: boolean;
}

/** Ein Schritt im Verlauf eines Auftrags, den die Oberfläche anzeigt. */
export type AssistantEvent =
  | { type: 'text'; delta: string }
  /** Ein Werkzeug wurde ausgeführt; `summary` ist ein kurzer deutscher Satz („Bank hinzugefügt"). */
  | { type: 'tool'; name: string; summary: string; ok: boolean }
  /** Der Nutzer soll bestätigen (z. B. viele Löschungen oder ein Skript); `resolve(true)` führt aus. */
  | { type: 'confirm'; id: string; question: string; detail?: string }
  /** Rückfrage (ask_user): Freitext und/oder Optionen; beantwortet wird sie über `RunOptions.ask`. */
  | ({ type: 'ask'; id: string } & AskRequest)
  | { type: 'usage'; inputTokens: number; outputTokens: number; cacheReadTokens?: number }
  | { type: 'error'; message: string }
  | { type: 'done'; stopped: boolean; changed: boolean };

export interface RunOptions {
  signal?: AbortSignal;
  /** Bilder des Nutzers als Daten-URLs (JPEG/PNG/WebP/GIF), höchstens 4; gehen mit der Nachricht an die KI. */
  images?: string[];
  /** Ausgabegrenze nur für diesen Auftrag (Tokens, wird auf den erlaubten Bereich begrenzt); z. B. größere Grenze für Plan-Knoten. */
  maxOutputTokens?: number;
  /** Modell nur für diesen Auftrag (z. B. Planungs- oder Ausführungsmodell). */
  model?: string;
  /** plan = nur planen (ausführliche Bauanleitungen), review = Ergebnis prüfen und korrigieren, reflect = Lernschritt (Tipps aus Fehler → Erfolg). */
  mode?: 'plan' | 'review' | 'reflect';
  onEvent: (event: AssistantEvent) => void;
  /** Wird für `confirm`-Ereignisse aufgerufen; true = ausführen. */
  confirm: (question: string, detail?: string) => Promise<boolean>;
  /** Wird für Rückfragen (ask_user) aufgerufen; null = keine Antwort (Abbruch/Stopp). Fehlt der Rückruf, gibt es keine Antwort. */
  ask?: (request: AskRequest) => Promise<AskAnswer | null>;
}

export interface AiSettings {
  hasKey: boolean;
  model: string;
  /** ask = vor Skripten und vielen Löschungen fragen, auto = alles ohne Rückfragen. */
  approval: AiApprovalMode;
  /** true = die KI darf Screenshots der Welt ansehen (Werkzeug look). */
  vision: boolean;
  /** true = die KI darf im Internet nach freien Bildern suchen (Werkzeuge search_images, use_image). */
  imageSearch: boolean;
  /** Obergrenze der Eingabe pro Anfrage in Tokens (siehe AI_TOKEN_LIMITS). */
  maxInputTokens: number;
  /** Obergrenze der Antwortlänge pro Anfrage in Tokens. */
  maxOutputTokens: number;
}

export interface AssistantApi {
  getSettings(): AiSettings;
  /** Speichert den Key nur im Browser (localStorage). Leerer Text löscht ihn. */
  setApiKey(key: string): void;
  setModel(model: string): void;
  setApproval(mode: AiApprovalMode): void;
  setVision(on: boolean): void;
  setImageSearch(on: boolean): void;
  /** Speichert die Längengrenzen (nur Browser); Werte werden auf den erlaubten Bereich begrenzt. */
  setTokenLimits(limits: { maxInputTokens?: number; maxOutputTokens?: number }): void;
  /** Führt einen Auftrag aus; Gesprächsverlauf bleibt zwischen Aufträgen erhalten. */
  run(prompt: string, options: RunOptions): Promise<void>;
  /** Vergisst den Gesprächsverlauf. */
  resetConversation(): void;
  /** Macht den letzten Auftrag rückgängig (ein Undo-Schritt). */
  undoLast(): boolean;
}

export interface AskOptions {
  system: string;
  prompt: string;
  maxTokens?: number;
  signal?: AbortSignal;
  /** Teilantworten (Streaming). */
  onDelta?: (delta: string) => void;
}
export interface AskResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
}
/** Einfache Einzelanfrage ohne Werkzeuge (Editor-KI). Wirft Error mit deutscher Meldung. */
export type AskClaude = (options: AskOptions) => Promise<AskResult>;
