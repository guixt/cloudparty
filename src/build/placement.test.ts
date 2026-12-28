import { describe, expect, it } from 'vitest';
import { EventBus } from '../core/events';
import { USER_AUTHOR, createWorldStore } from '../core/store';
import type { GameContext } from '../core/context';
import { duplicateSelected } from './placement';

describe('Duplizieren', () => {
  it('stempelt Kopien von KI-Objekten als Nutzer und lässt das Original unverändert', () => {
    const bus = new EventBus();
    const store = createWorldStore(bus);
    const meta = { by: 'claude', at: 1 };
    store.getState().addEntity({ id: 'k', ref: 'EntitySpec.box', transform: { pos: [0, 1, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1] }, meta });
    store.getState().select('k');
    const id = duplicateSelected({ store, bus } as unknown as GameContext)!;
    expect(id).not.toBe('k');
    expect(store.getState().entities[id].meta?.by).toBe(USER_AUTHOR);
    expect(store.getState().entities.k.meta).toEqual(meta);
  });
});
