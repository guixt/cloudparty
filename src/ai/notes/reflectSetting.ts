/** Einstellung „Lernschritt am Auftragsende“ (Standard aus; nur im Browser gemerkt). */
import { AI_STORAGE_KEYS } from '../../../shared/aiTools';

export function getReflect(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(AI_STORAGE_KEYS.reflect) === '1';
  } catch {
    return false;
  }
}
export function setReflect(on: boolean): void {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(AI_STORAGE_KEYS.reflect, on ? '1' : '0');
  } catch {
    /* ignorieren */
  }
}
