/** Knopf „Programme“ (Baumodus) und Fenster; das Fenster samt CodeMirror lädt erst beim Öffnen. */
import { useStore } from 'zustand';
import type { GameContext } from '../../core/context';
import type { PanelProps } from '../../core/ui';
import { lazyWindow } from '../../ui/lazy';
import { closePrograms, openPrograms, programUi } from './state';
import './program.css';

const ProgramWindow = lazyWindow<PanelProps>(async () => (await import('./ProgramWindow')).default, closePrograms);

function ToolbarButton({ ctx }: PanelProps) {
  const mode = useStore(ctx.store, (s) => s.mode);
  const open = useStore(programUi, (s) => s.open);
  if (mode !== 'build') return null;
  return (
    <button type="button" className={`cp-button ${open ? 'cp-button-active' : ''}`} data-testid="program-toggle" title="Bauprogramme: ganze Häuser und Parks aus einem kurzen Programm" onClick={() => (open ? closePrograms() : openPrograms())}>
      Programme
    </button>
  );
}
function Overlay({ ctx }: PanelProps) {
  return useStore(programUi, (s) => s.open) ? <ProgramWindow ctx={ctx} /> : null;
}

export function mountProgramUi(ctx: GameContext): () => void {
  const offs = [
    ctx.bus.on('ui.openPrograms', ({ id }) => openPrograms(id)),
    ctx.ui.register({ id: 'program-button', slot: 'toolbar', order: 37, component: ToolbarButton }),
    ctx.ui.register({ id: 'program-window', slot: 'overlay', order: 54, component: Overlay }),
  ];
  return () => {
    offs.forEach((off) => off());
    closePrograms();
  };
}
