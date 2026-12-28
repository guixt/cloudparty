/** KI-Handler: Bauplan (site_get, site_set, check_zone). PLATZHALTER: die zuständige Einheit ersetzt diese Datei. */
import { fail, type Handler } from './tools';
import { registerHandlers } from './registry';

export const siteHandlers: Record<string, Handler> = registerHandlers({
  site_get() {
    return fail('Noch nicht umgesetzt.');
  },
  site_set() {
    return fail('Noch nicht umgesetzt.');
  },
  check_zone() {
    return fail('Noch nicht umgesetzt.');
  },
});
