/** KI-Handler: Wunschliste. PLATZHALTER des Koordinators: die zuständige Einheit ersetzt diese Datei. */
import { fail, type Handler } from './tools';
import { registerHandlers } from './registry';

export const wishHandlers: Record<string, Handler> = registerHandlers({
  tool_wish() {
    return fail('Noch nicht umgesetzt.');
  },
});
