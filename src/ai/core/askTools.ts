/** KI-Handler: ask_user. PLATZHALTER des Koordinators: die zuständige Einheit ersetzt diese Datei. */
import { fail, type Handler } from './tools';
import { registerHandlers } from './registry';

export const askHandlers: Record<string, Handler> = registerHandlers({
  ask_user() {
    return fail('Noch nicht umgesetzt.');
  },
});
