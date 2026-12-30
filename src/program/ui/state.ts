import { createStore } from 'zustand/vanilla';

/** Fenster „Programme“: offen? welches Programm? */
export const programUi = createStore<{ open: boolean; id: string | null }>(() => ({ open: false, id: null }));
export const openPrograms = (id?: string): void => programUi.setState((s) => ({ open: true, id: id ?? s.id }));
export const closePrograms = (): void => programUi.setState({ open: false });
