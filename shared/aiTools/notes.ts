/** KI-Werkzeuge (Schemas): Erfahrungsbuch (note_*). PLATZHALTER des Koordinators: die zuständige Einheit ersetzt diese Datei. */
import type { AiToolDefinition } from './types';

export const notesToolDefs: AiToolDefinition[] = [
  { name: 'note_add', description: 'Noch nicht umgesetzt.', input_schema: { type: 'object', properties: {} }, mutates: false },
  { name: 'note_search', description: 'Noch nicht umgesetzt.', input_schema: { type: 'object', properties: {} }, mutates: false },
  { name: 'note_feedback', description: 'Noch nicht umgesetzt.', input_schema: { type: 'object', properties: {} }, mutates: false },
  { name: 'note_update', description: 'Noch nicht umgesetzt.', input_schema: { type: 'object', properties: {} }, mutates: false },
  { name: 'note_remove', description: 'Noch nicht umgesetzt.', input_schema: { type: 'object', properties: {} }, mutates: false },
];
