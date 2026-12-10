/** KI-Werkzeuge (Schemas): Wunschliste (tool_wish). */
import { WISH_LIMITS } from '../notes';
import type { AiToolDefinition } from './types';

export const wishToolDefs: AiToolDefinition[] = [
  {
    name: 'tool_wish',
    description: `Notiert einen Wunsch für ein neues oder besseres Werkzeug, wenn dir beim Arbeiten etwas fehlt (Wunschliste für den Entwickler; ändert die Welt nicht). Kurz und konkret: was fehlt, warum, ein Beispielaufruf. Höchstens ${WISH_LIMITS.openMax} offene Wünsche; gleiche Wünsche werden nicht doppelt gespeichert.`,
    input_schema: {
      type: 'object',
      properties: {
        text: { type: 'string', maxLength: WISH_LIMITS.text, description: 'Was du dir wünschst' },
        reason: { type: 'string', maxLength: WISH_LIMITS.reason, description: 'Warum es fehlt' },
        example: { type: 'string', maxLength: WISH_LIMITS.example, description: 'Beispielaufruf oder -situation' },
      },
      required: ['text'],
    },
    mutates: false,
  },
];
