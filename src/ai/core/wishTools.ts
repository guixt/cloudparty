/** KI-Handler: Wunschliste (tool_wish). */
import { WISH_LIMITS } from '../../../shared/notes';
import { addWish, listWishes } from '../notes/wishes';
import { registerHandlers } from './registry';
import { fail, ok, type Handler } from './tools';
import { str } from './validate';

export const wishHandlers: Record<string, Handler> = registerHandlers({
  tool_wish(input) {
    const text = str(input.text, 'text', WISH_LIMITS.text);
    const reason = input.reason === undefined ? undefined : str(input.reason, 'reason', WISH_LIMITS.reason, true);
    const example = input.example === undefined ? undefined : str(input.example, 'example', WISH_LIMITS.example, true);
    try {
      const before = listWishes().length;
      const w = addWish({ text, reason, example });
      if (listWishes().length === before) return ok(`Diesen Wunsch gibt es schon (id="${w.id}"); nichts Neues gespeichert.`, 'Wunsch war schon notiert', false);
      return ok(`Wunsch notiert (id="${w.id}"). Er ist nur eine Notiz für den Entwickler; mach mit dem Auftrag mit den vorhandenen Werkzeugen weiter.`, 'Werkzeug-Wunsch notiert', false);
    } catch (e) {
      return fail(e instanceof Error ? e.message : 'Wunsch konnte nicht gespeichert werden.');
    }
  },
});

/** Kurzer Prompt-Hinweis zur Wunschliste; der Koordinator hängt ihn in den Prompt ein. */
export function wishPromptLine(): string {
  return `Fehlt dir ein Werkzeug oder ein Werkzeug kann etwas Wichtiges nicht, notiere es einmal mit tool_wish (Wunsch, Grund, Beispiel; höchstens ${WISH_LIMITS.openMax} offene Wünsche). Das ändert nichts an der Welt: arbeite danach mit den vorhandenen Werkzeugen weiter.`;
}
