/** Modul Bauprogramme: Knopf, Fenster (lazy) und Brücke vom Undo zu Bauplan, Kamerafahrten und Programmliste. */
import { PROGRAMS_EXTENSION_KEY } from '../../shared/program';
import { SITE_EXTENSION_KEY } from '../../shared/site';
import { TOUR_EXTENSION_KEY } from '../../shared/tour';
import type { GameModule } from '../core/context';
import { mountProgramUi } from './ui';

let cleanups: (() => void)[] = [];

const mod: GameModule = {
  id: 'program',
  init(ctx) {
    const { bus } = ctx;
    cleanups.push(bus.on('extension.restored', ({ key }) => {
      if (key === SITE_EXTENSION_KEY) bus.emit('site.changed', {});
      else if (key === TOUR_EXTENSION_KEY) bus.emit('tour.changed', {});
      else if (key === PROGRAMS_EXTENSION_KEY) bus.emit('program.changed', {});
    }), mountProgramUi(ctx));
  },
  dispose() {
    for (const c of cleanups) c();
    cleanups = [];
  },
};
export default mod;
