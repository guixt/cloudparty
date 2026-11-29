/** KI-Werkzeuge (Schemas): Rezepte (recipe_*). PLATZHALTER des Koordinators: die zuständige Einheit ersetzt diese Datei. */
import type { AiToolDefinition } from './types';

export const recipeToolDefs: AiToolDefinition[] = [
  { name: 'recipe_save', description: 'Noch nicht umgesetzt.', input_schema: { type: 'object', properties: {} }, mutates: false },
  { name: 'recipe_run', description: 'Noch nicht umgesetzt.', input_schema: { type: 'object', properties: {} }, mutates: true },
  { name: 'recipe_list', description: 'Noch nicht umgesetzt.', input_schema: { type: 'object', properties: {} }, mutates: false },
  { name: 'recipe_remove', description: 'Noch nicht umgesetzt.', input_schema: { type: 'object', properties: {} }, mutates: false },
];
