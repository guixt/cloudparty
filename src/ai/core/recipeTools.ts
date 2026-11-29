/** KI-Handler: Rezepte. PLATZHALTER des Koordinators: die zuständige Einheit ersetzt diese Datei. */
import { fail, type Handler } from './tools';
import { registerHandlers } from './registry';

export const recipeHandlers: Record<string, Handler> = registerHandlers({
  recipe_save() {
    return fail('Noch nicht umgesetzt.');
  },
  recipe_run() {
    return fail('Noch nicht umgesetzt.');
  },
  recipe_list() {
    return fail('Noch nicht umgesetzt.');
  },
  recipe_remove() {
    return fail('Noch nicht umgesetzt.');
  },
});
