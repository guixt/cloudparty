// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import type { EntitySpec } from '../../../../shared/types';
import type { GameContext } from '../../../core/context';
import { SoundSection } from './SoundSection';

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

it('zeigt nur bei Klängen Felder, nie die lange Tondatei, und schaltet an und aus', () => {
  const entity: EntitySpec = { id: 's', ref: 'EntitySpec.sound', transform: { pos: [0, 0, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1] }, state: { url: 'data:audio/mpeg;base64,AAAA', volume: 0.5 } };
  const patch = vi.fn();
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  act(() => root.render(<SoundSection ctx={{} as GameContext} entity={entity} patch={patch} />));
  expect((host.querySelector('[data-testid=insp-sound-url]') as HTMLInputElement).value).toBe('(hochgeladene Datei)');
  act(() => (host.querySelector('[data-testid=insp-sound-playing]') as HTMLInputElement).click());
  expect(patch).toHaveBeenCalledWith({ state: { ...entity.state, playing: false } });
  act(() => root.render(<SoundSection ctx={{} as GameContext} entity={{ ...entity, ref: 'EntitySpec.box' }} patch={patch} />));
  expect(host.textContent).toBe('');
  act(() => root.unmount());
});
