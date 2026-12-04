// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, describe, expect, it } from 'vitest';
import { EventBus } from '../../core/events';
import { createWorldStore } from '../../core/store';
import { logEvent } from '../core/log';
import { addWish, listWishes } from '../notes/wishes';
import { buildLearnReport, LearnReport } from './LearnReport';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
beforeEach(() => localStorage.clear());

describe('LearnReport', () => {
  it('Bericht enthält Wunschliste, Buch und Protokoll', () => {
    addWish({ text: 'Wunsch A' });
    logEvent('test.eintrag', { x: 1 });
    const bus = new EventBus();
    const r = buildLearnReport({ store: createWorldStore(bus), bus });
    expect(r).toContain('Wunsch A');
    expect(r).toContain('Erfahrungsbuch');
    expect(r).toContain('test.eintrag');
  });
  it('zeigt Wünsche und markiert erledigt', () => {
    addWish({ text: 'Wunsch B' });
    const el = document.createElement('div');
    document.body.appendChild(el);
    const root = createRoot(el);
    act(() => root.render(<LearnReport />));
    expect(el.textContent).toContain('Wunsch B');
    act(() => (el.querySelector('[data-testid="wish-done"]') as HTMLInputElement).click());
    expect(listWishes()[0].status).toBe('erledigt');
    expect(el.querySelector('[data-testid="learn-export"]')).not.toBeNull();
    act(() => root.unmount());
  });
});
