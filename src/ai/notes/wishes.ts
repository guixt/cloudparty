/** Wunschliste der KI (Werkzeug-Wünsche): localStorage unter AI_STORAGE_KEYS.wishes, kein Server-Sync. */
import { AI_STORAGE_KEYS } from '../../../shared/aiTools/limits';
import { WISH_LIMITS, type Wish } from '../../../shared/notes';

const MAX_STORED = 100;

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
function load(): Wish[] {
  try {
    const parsed = JSON.parse(storage()?.getItem(AI_STORAGE_KEYS.wishes) ?? '[]') as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((w): w is Wish => !!w && typeof w === 'object' && typeof (w as Wish).id === 'string' && typeof (w as Wish).text === 'string')
      .map((w) => ({ ...w, status: w.status === 'erledigt' ? ('erledigt' as const) : ('offen' as const) }));
  } catch {
    return [];
  }
}
function save(list: Wish[]): void {
  try {
    let keep = list;
    if (keep.length > MAX_STORED) {
      // Erst erledigte Wünsche (älteste zuerst) verwerfen, offene nur im Notfall.
      let excess = keep.length - MAX_STORED;
      keep = keep.filter((w) => (w.status === 'erledigt' && excess > 0 ? (excess--, false) : true)).slice(-MAX_STORED);
    }
    storage()?.setItem(AI_STORAGE_KEYS.wishes, JSON.stringify(keep));
  } catch {
    /* Speicher voll oder gesperrt: ignorieren */
  }
}
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

export function listWishes(): Wish[] {
  return load();
}
export function openWishCount(): number {
  return load().filter((w) => w.status === 'offen').length;
}
/** Legt einen Wunsch an. Ein gleicher offener Wunsch wird nicht doppelt gespeichert (der vorhandene kommt zurück). Wirft bei voller Liste. */
export function addWish(input: { text: string; reason?: string; example?: string }): Wish {
  const list = load();
  const text = input.text.trim().slice(0, WISH_LIMITS.text);
  const same = list.find((w) => w.status === 'offen' && norm(w.text) === norm(text));
  if (same) return same;
  if (list.filter((w) => w.status === 'offen').length >= WISH_LIMITS.openMax) throw new Error(`Wunschliste voll (höchstens ${WISH_LIMITS.openMax} offene Wünsche).`);
  const reason = input.reason?.trim().slice(0, WISH_LIMITS.reason);
  const example = input.example?.trim().slice(0, WISH_LIMITS.example);
  const wish: Wish = { id: `w_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, text, ...(reason ? { reason } : {}), ...(example ? { example } : {}), status: 'offen', created: Date.now() };
  list.push(wish);
  save(list);
  return wish;
}
export function setWishStatus(id: string, status: Wish['status']): Wish | undefined {
  const list = load();
  const w = list.find((x) => x.id === id);
  if (!w) return undefined;
  w.status = status;
  save(list);
  return w;
}
export function removeWish(id: string): boolean {
  const list = load();
  const next = list.filter((x) => x.id !== id);
  if (next.length === list.length) return false;
  save(next);
  return true;
}
/** Wunschliste als Text (für den Lernbericht). */
export function wishesToText(list: Wish[] = listWishes()): string {
  if (!list.length) return '(keine Wünsche)';
  return list.map((w) => `- [${w.status}] ${w.text}${w.reason ? `\n  Grund: ${w.reason}` : ''}${w.example ? `\n  Beispiel: ${w.example}` : ''}`).join('\n');
}
