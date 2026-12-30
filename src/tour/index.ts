/** Kamerafahrten: Bahn im Baumodus, Leiste beim Abspielen und Exportieren. Der Abschnitt im Inspektor steht in ui/TourSection.tsx. */
import type { GameModule } from '../core/context';
import { TourPath } from './path';
import { cancelExport, stopTour } from './service';
import { TourBar } from './ui/TourBar';

const cleanups: (() => void)[] = [];
const mod: GameModule = {
  id: 'tour',
  init(ctx) {
    const path = new TourPath(ctx);
    path.attach();
    cleanups.push(() => path.dispose(), ctx.ui.register({ id: 'tour.bar', slot: 'overlay', order: 900, component: TourBar }));
  },
  dispose() {
    stopTour();
    cancelExport();
    for (const c of cleanups.splice(0)) c();
  },
};
export default mod;
