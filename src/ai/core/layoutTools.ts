/** KI-Handler: Platzieren und Möblieren nach Bauplan. PLATZHALTER: die zuständige Einheit ersetzt diese Datei. */
import { fail, type Handler } from './tools';
import { registerHandlers } from './registry';

export const layoutHandlers: Record<string, Handler> = registerHandlers({
  place() {
    return fail('Noch nicht umgesetzt.');
  },
  layout() {
    return fail('Noch nicht umgesetzt.');
  },
});
