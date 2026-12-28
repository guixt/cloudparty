/** KI-Werkzeuge (Schemas): Formen (Extrusion, runder Quader, Rohr, Übergang). PLATZHALTER: die zuständige Einheit ersetzt diese Datei. */
import type { AiToolDefinition } from './types';

export const shapeToolDefs: AiToolDefinition[] = [
  { name: 'add_extrude', description: 'Noch nicht umgesetzt.', input_schema: { type: 'object', properties: {} }, mutates: true },
  { name: 'add_rounded_box', description: 'Noch nicht umgesetzt.', input_schema: { type: 'object', properties: {} }, mutates: true },
  { name: 'add_tube', description: 'Noch nicht umgesetzt.', input_schema: { type: 'object', properties: {} }, mutates: true },
  { name: 'add_loft', description: 'Noch nicht umgesetzt.', input_schema: { type: 'object', properties: {} }, mutates: true },
];
