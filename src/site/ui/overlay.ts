/** Grundriss-Overlay im Baumodus. PLATZHALTER: die zuständige Einheit ersetzt diese Datei, Klasse und Methoden bleiben. */
import type { GameContext } from '../../core/context';

export class SiteOverlay {
  constructor(private readonly ctx: GameContext) {}
  attach(): void {
    void this.ctx;
  }
  dispose(): void {}
}
