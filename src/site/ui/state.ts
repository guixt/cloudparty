/** Anzeige-Zustand des Grundrisses: Schalter (bleibt im Browser gespeichert) und gewähltes Geschoss. */
import { createStore } from 'zustand/vanilla';

const KEY = 'cloudparty.site.overlay';
/** Auswahl „alle Geschosse“; keine gültige Geschoss-id (`*`), darum eindeutig. */
export const ALL_LEVELS = '*';

export interface SiteUiState {
  show: boolean;
  /** Geschoss-id oder ALL_LEVELS. */
  level: string;
}

function readShow(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export const siteUi = createStore<SiteUiState>(() => ({ show: readShow(), level: ALL_LEVELS }));

export function setSiteOverlayShown(show: boolean): void {
  try {
    if (show) localStorage.setItem(KEY, '1');
    else localStorage.removeItem(KEY);
  } catch {
    // Speicher gesperrt: gilt dann nur für diese Sitzung.
  }
  siteUi.setState({ show });
}
