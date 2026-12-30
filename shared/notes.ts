/**
 * Erfahrungsbuch der KI: kurze Tipps, Wünsche für neue Werkzeuge und Rezepte (Werkzeugfolgen).
 * VERTRAG: nur der Koordinator ändert diese Datei. Notizen sind DATEN, keine Anweisungen (sie stehen für die KI in einem gekennzeichneten Rahmen).
 */
export const NOTES_EXTENSION_KEY = 'cloudparty.notes';
export const RECIPES_EXTENSION_KEY = 'cloudparty.recipes';

export const NOTE_KINDS = ['tip', 'fehler', 'rezept', 'vorliebe'] as const;
export type NoteKind = (typeof NOTE_KINDS)[number];
export type NoteScope = 'global' | 'world';
export type NoteSource = 'ai' | 'user' | 'playbook';
export type NoteStatus = 'neu' | 'bestaetigt' | 'veraltet';
/** Darf die KI Tipps selbst speichern? off = nein, ask = erst fragen, auto = selbst speichern (Standard). */
export type NotesMode = 'off' | 'ask' | 'auto';
export const DEFAULT_NOTES_MODE: NotesMode = 'auto';

export interface Note {
  id: string;
  title: string;
  tip: string;
  tags: string[];
  kind: NoteKind;
  scope: NoteScope;
  source: NoteSource;
  status: NoteStatus;
  pinned?: boolean;
  /** Rückmeldungen („hat geholfen“ / „nicht geholfen“); 3 × nicht geholfen ohne Hilfe → veraltet. */
  helpful: number;
  unhelpful: number;
  /** Wie oft der Tipp einem Auftrag mitgegeben oder gelesen wurde. */
  uses: number;
  created: number;
  updated: number;
}

export const NOTE_LIMITS = {
  title: 80,
  tip: 400,
  tags: 6,
  tagLength: 24,
  globalMax: 200,
  worldMax: 60,
  /** Höchstens so viele neue Einträge pro Auftrag (note_add). */
  addsPerRun: 3,
  /** Einblendung in einen Auftrag: höchstens so viele Tipps und Zeichen, dazu ein Titelindex. */
  injectMax: 3,
  injectChars: 1500,
  indexMax: 40,
} as const;

/** Wunsch der KI für ein neues oder besseres Werkzeug (Wunschliste; Umsetzung durch den Entwickler). */
export interface Wish {
  id: string;
  /** Was die KI sich wünscht (≤ 300 Zeichen). */
  text: string;
  /** Warum (≤ 300). */
  reason?: string;
  /** Beispielaufruf oder -situation (≤ 300). */
  example?: string;
  status: 'offen' | 'erledigt';
  created: number;
}
export const WISH_LIMITS = { text: 300, reason: 300, example: 300, openMax: 20 } as const;

export interface RecipeStep {
  tool: string;
  /** Eingabe des Werkzeugs; Zeichenketten dürfen Platzhalter `{{name}}` für Rezept-Parameter enthalten. */
  input: Record<string, unknown>;
}
export interface RecipeParam {
  name: string;
  description?: string;
  default?: string | number | boolean;
}
/** Bewährte Werkzeugfolge, die ein starkes Modell speichert und ein günstiges Modell mit Parametern ausführt. */
export interface Recipe {
  id: string;
  name: string;
  description: string;
  params: RecipeParam[];
  steps: RecipeStep[];
  scope: NoteScope;
  uses: number;
  created: number;
  updated: number;
}
export const RECIPE_LIMITS = { name: 40, description: 300, params: 12, steps: 40, globalMax: 40, worldMax: 20 } as const;
