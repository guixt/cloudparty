/** Wunschliste der KI (Werkzeug-Wünsche). PLATZHALTER des Koordinators (nur im Speicher): Einheit „Wunschliste und Lernbericht“ ersetzt diese Datei, Signaturen bleiben gleich. */
import { WISH_LIMITS, type Wish } from '../../../shared/notes';

const memory: Wish[] = [];
let counter = 0;

export function listWishes(): Wish[] {
  return [...memory];
}
export function addWish(input: { text: string; reason?: string; example?: string }): Wish {
  const wish: Wish = { id: `w_${++counter}`, text: input.text.slice(0, WISH_LIMITS.text), ...(input.reason ? { reason: input.reason.slice(0, WISH_LIMITS.reason) } : {}), ...(input.example ? { example: input.example.slice(0, WISH_LIMITS.example) } : {}), status: 'offen', created: Date.now() };
  memory.push(wish);
  return wish;
}
export function setWishStatus(id: string, status: Wish['status']): Wish | undefined {
  const w = memory.find((x) => x.id === id);
  if (w) w.status = status;
  return w;
}
export function removeWish(id: string): boolean {
  const i = memory.findIndex((x) => x.id === id);
  if (i < 0) return false;
  memory.splice(i, 1);
  return true;
}
