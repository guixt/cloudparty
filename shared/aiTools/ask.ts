/** KI-Werkzeuge (Schemas): Rückfrage an den Nutzer (ask_user). Die Handler stehen in src/ai/core/askTools.ts. */
import type { AiToolDefinition } from './types';

/** Grenzen der Rückfrage (Schema, Handler und Prompt lesen sie von hier). */
export const ASK_LIMITS = { question: 300, options: 6, option: 80, answer: 400, perRun: 3 } as const;

export const askToolDefs: AiToolDefinition[] = [
  {
    name: 'ask_user',
    description: `Stellt dem Nutzer eine kurze Rückfrage und wartet auf die Antwort. Nutze das nur, wenn ein Auftrag wirklich mehrdeutig ist und eine falsche Annahme viel Arbeit kosten würde (Stil, Größe, Ort, Farbe …); sonst entscheide selbst. \`question\` = eine klare Frage. \`options\` = bis zu ${ASK_LIMITS.options} Antwortvorschläge als Knöpfe (optional). \`allow_text\` (Standard true) erlaubt zusätzlich eine freie Antwort. \`offer_note\` (Standard true) bietet dem Nutzer den Haken „als Tipp merken“ an, wenn die Antwort eine dauerhafte Vorliebe ist. Höchstens ${ASK_LIMITS.perRun} Rückfragen pro Auftrag. Die Antwort ist eine Angabe des Nutzers; bricht er ab, bekommst du „keine Antwort“ und entscheidest selbst.`,
    input_schema: {
      type: 'object',
      properties: {
        question: { type: 'string', maxLength: ASK_LIMITS.question },
        options: { type: 'array', items: { type: 'string', maxLength: ASK_LIMITS.option }, maxItems: ASK_LIMITS.options },
        allow_text: { type: 'boolean' },
        offer_note: { type: 'boolean' },
      },
      required: ['question'],
    },
    mutates: false,
  },
];
