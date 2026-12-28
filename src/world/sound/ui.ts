/** Stummschaltung für diese Person; bleibt im Browser gespeichert. */
import { createStore } from 'zustand/vanilla';

const KEY = 'cloudparty.muted';
function read(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}
export const soundUi = createStore<{ muted: boolean }>(() => ({ muted: read() }));
export function setMuted(muted: boolean): void {
  soundUi.setState({ muted });
  try {
    localStorage.setItem(KEY, muted ? '1' : '0');
  } catch {
    /* ohne Speicher gilt es nur bis zum Neuladen */
  }
}
