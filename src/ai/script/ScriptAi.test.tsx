// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ScriptAiBadge, ScriptAiConsentCard } from './ScriptAi';
import { scriptAi } from './service';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
const q = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
beforeEach(() => {
  localStorage.clear();
  document.body.innerHTML = '<div id="r"></div>';
  root = createRoot(document.getElementById('r')!);
  scriptAi.setWorld('lokal|w');
  act(() => root.render(<><ScriptAiBadge /><ScriptAiConsentCard /></>));
});
afterEach(() => act(() => root.unmount()));

describe('Rückfrage der Skript-KI', () => {
  it('erscheint nur, wenn ein Skript die KI nutzt, und danach nicht mehr', () => {
    expect(q('script-ai-card')).toBeNull();
    expect(q('script-ai-badge')).toBeNull();
    act(() => scriptAi.setUsers(1));
    expect(q('script-ai-badge')?.textContent).toContain('aus');
    act(() => q('script-ai-allow')!.click());
    expect(q('script-ai-card')).toBeNull();
    expect(q('script-ai-badge')?.textContent).toContain('0/30');
    act(() => q('script-ai-badge')!.click());
    act(() => q('script-ai-off')!.click());
    expect(scriptAi.store.getState().consent).toBe('off');
    expect(q('script-ai-badge')?.textContent).toContain('aus');
    act(() => scriptAi.setUsers(0));
    expect(q('script-ai-badge')).toBeNull();
  });
});
