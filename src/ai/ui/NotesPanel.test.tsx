// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EventBus } from '../../core/events';
import { createWorldStore } from '../../core/store';
import { getNotesMode, getReflect, setNotesMode, setReflect } from '../core/settings';
import { NotesPanel } from './NotesPanel';

vi.mock('../knowledge', () => ({ PLAYBOOK_NOTES: [] }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | null = null;
let host: HTMLElement | null = null;
afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  localStorage.clear();
});

function type(el: HTMLInputElement | HTMLTextAreaElement, value: string) {
  const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  act(() => {
    Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const q = (id: string) => host!.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
const click = (el: Element) => act(() => el.dispatchEvent(new MouseEvent('click', { bubbles: true })));

describe('Einstellungen Erfahrungsbuch', () => {
  it('Standard automatisch, Werte werden gespeichert', () => {
    expect(getNotesMode()).toBe('auto');
    expect(getReflect()).toBe(true);
    setNotesMode('ask');
    setReflect(false);
    expect(getNotesMode()).toBe('ask');
    expect(getReflect()).toBe(false);
    localStorage.setItem('cloudparty.ai.notesMode', 'quatsch');
    expect(getNotesMode()).toBe('auto');
  });
});

describe('NotesPanel', () => {
  it('legt Tipps an, sucht, pinnt und löscht', () => {
    const bus = new EventBus();
    const ctx = { bus, store: createWorldStore(bus) };
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    act(() => root!.render(<NotesPanel ctx={ctx} />));
    click(q('ai-notes-new'));
    type(q('ai-note-title') as HTMLInputElement, 'Wasser zuerst');
    type(q('ai-note-tip') as HTMLTextAreaElement, 'Erst Boden bauen, dann Wasser setzen.');
    click(q('ai-note-save'));
    expect(host.querySelectorAll('[data-testid="ai-note"]').length).toBe(1);
    type(q('ai-notes-search') as HTMLInputElement, 'zzz');
    expect(host.querySelectorAll('[data-testid="ai-note"]').length).toBe(0);
    type(q('ai-notes-search') as HTMLInputElement, 'boden');
    click(q('ai-note-pin'));
    expect(host.textContent).toContain('Lösen');
    click(q('ai-note-remove'));
    expect(host.querySelectorAll('[data-testid="ai-note"]').length).toBe(0);
  });
});
