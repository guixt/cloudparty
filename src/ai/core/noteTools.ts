/** KI-Handler: Erfahrungsbuch. PLATZHALTER des Koordinators: die zuständige Einheit ersetzt diese Datei. */
import { fail, type Handler } from './tools';
import { registerHandlers } from './registry';

export const noteHandlers: Record<string, Handler> = registerHandlers({
  note_add() {
    return fail('Noch nicht umgesetzt.');
  },
  note_search() {
    return fail('Noch nicht umgesetzt.');
  },
  note_feedback() {
    return fail('Noch nicht umgesetzt.');
  },
  note_update() {
    return fail('Noch nicht umgesetzt.');
  },
  note_remove() {
    return fail('Noch nicht umgesetzt.');
  },
});
