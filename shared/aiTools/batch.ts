/** KI-Werkzeuge (Schemas): batch – mehrere Werkzeugaufrufe als eine Transaktion. Handler: src/ai/core/batchTools.ts. */
import { quietProp } from './schemaParts';
import type { AiToolDefinition } from './types';

/** Höchstzahl der Schritte in einem batch-Aufruf. */
export const BATCH_MAX_OPS = 50;

/**
 * Werkzeuge, die in batch nicht erlaubt sind:
 * - batch, recipe_*: keine Verschachtelung (Rekursion, unklare Rücknahme);
 * - ask_user: Rückfragen mitten in einer Transaktion blockieren sie;
 * - plan_*, note_*, tool_wish: ändern Daten außerhalb der Welt-Objekte (Pläne, Erfahrungsbuch), die der Rückbau nicht erfasst;
 * - program_*: laufen selbst als ein Schritt und fassen Tausende Objekte an.
 */
export function isForbiddenBatchTool(name: string): boolean {
  return name === 'batch' || name === 'ask_user' || name === 'tool_wish' || /^(recipe_|plan_|note_|program_)/.test(name);
}

export const batchToolDefs: AiToolDefinition[] = [
  {
    name: 'batch',
    description:
      `Führt bis zu ${BATCH_MAX_OPS} Werkzeugaufrufe nacheinander in EINEM Aufruf aus (spart Runden und Tokens bei Serien wie vielen Möbeln oder Wänden). \`ops\` = Liste {tool, input}; jeder Schritt zählt wie ein eigener Aufruf gegen die Limits des Auftrags. Die automatischen Hinweise der Schritte entfallen; am Ende folgt EINE gebündelte Prüfung (Überschneidungen, unter dem Boden). \`atomic\` (Standard true): scheitert ein Schritt, werden alle Änderungen dieses batch an Objekten, Umgebung und Welt-Erweiterungen zurückgenommen und der Schritt mit seiner Meldung genannt; bei false laufen die übrigen Schritte weiter. Platzhalter: "$N.id" in einer späteren Eingabe wird durch die erste id aus dem Ergebnis von Schritt N ersetzt (N ab 1), "$N.group" durch dessen Gruppen-id; steht der Platzhalter allein im Text, wird nur der Wert eingesetzt. Nicht erlaubt: batch, recipe_*, ask_user, plan_*, note_*, tool_wish, program_*.`,
    mutates: true,
    input_schema: {
      type: 'object',
      properties: {
        ops: {
          type: 'array',
          minItems: 1,
          maxItems: BATCH_MAX_OPS,
          items: {
            type: 'object',
            properties: { tool: { type: 'string' }, input: { type: 'object' } },
            required: ['tool'],
          },
        },
        atomic: { type: 'boolean', description: 'true (Standard) = bei einem Fehler alles zurücknehmen' },
        ...quietProp,
      },
      required: ['ops'],
    },
  },
];
