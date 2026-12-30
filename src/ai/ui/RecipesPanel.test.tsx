// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { beforeEach, describe, expect, it } from 'vitest';
import { EventBus } from '../../core/events';
import { createWorldStore } from '../../core/store';
import { saveRecipe } from '../notes/recipes';
import { RecipesPanel } from './RecipesPanel';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
beforeEach(() => localStorage.clear());

describe('RecipesPanel', () => {
  it('zeigt Rezepte, klappt Schritte auf und löscht', () => {
    const bus = new EventBus();
    const ctx = { store: createWorldStore(bus), bus };
    const el = document.createElement('div');
    document.body.appendChild(el);
    const root = createRoot(el);
    act(() => root.render(<RecipesPanel ctx={ctx} />));
    expect(el.querySelector('[data-testid=recipes-empty]')).not.toBeNull();
    act(() => {
      saveRecipe(ctx, { name: 'Baum', description: 'Ein Baum', steps: [{ tool: 'say', input: { text: 'hi' } }] });
    });
    expect(el.textContent).toContain('Baum');
    act(() => (el.querySelector('[data-testid=recipe-toggle]') as HTMLButtonElement).click());
    expect(el.querySelector('[data-testid=recipe-steps]')?.textContent).toContain('say');
    act(() => (el.querySelector('[data-testid=recipe-remove]') as HTMLButtonElement).click());
    expect(el.querySelector('[data-testid=recipes-empty]')).not.toBeNull();
    act(() => root.unmount());
  });
});
