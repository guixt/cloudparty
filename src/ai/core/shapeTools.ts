/** KI-Handler: Formen (Extrusion, runder Quader, Rohr, Übergang). PLATZHALTER: die zuständige Einheit ersetzt diese Datei. */
import { fail, type Handler } from './tools';
import { registerHandlers } from './registry';

export const shapeHandlers: Record<string, Handler> = registerHandlers({
  add_extrude() {
    return fail('Noch nicht umgesetzt.');
  },
  add_rounded_box() {
    return fail('Noch nicht umgesetzt.');
  },
  add_tube() {
    return fail('Noch nicht umgesetzt.');
  },
  add_loft() {
    return fail('Noch nicht umgesetzt.');
  },
});
