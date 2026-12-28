// @vitest-environment jsdom
import { act, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lazyWindow } from './lazy';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

interface P {
  text: string;
}
const Good = ({ text }: P) => <div data-testid="good">{text}</div>;

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
});
const q = (id: string) => host.querySelector<HTMLElement>(`[data-testid="${id}"]`);
const click = (id: string) => act(async () => q(id)!.click());

describe('lazyWindow', () => {
  it('lädt erst beim Anzeigen, zeigt solange einen Hinweis und danach das Fenster', async () => {
    let finish!: (c: ComponentType<P>) => void;
    const load = vi.fn(() => new Promise<ComponentType<P>>((resolve) => { finish = resolve; }));
    const Win = lazyWindow(load, () => undefined);
    expect(load).not.toHaveBeenCalled();
    act(() => root.render(<Win text="Hallo" />));
    expect(q('lazy-loading')).not.toBeNull();
    await act(async () => finish(Good));
    expect(q('good')!.textContent).toBe('Hallo');
    // Zweites Öffnen: ohne Laden und ohne Hinweis.
    act(() => root.render(null));
    act(() => root.render(<Win text="Neu" />));
    expect(q('good')!.textContent).toBe('Neu');
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('zeigt bei einem Ladefehler die Meldung; „Neu laden“ versucht es erneut', async () => {
    const load = vi.fn<() => Promise<ComponentType<P>>>().mockRejectedValueOnce(new Error('weg')).mockRejectedValueOnce(new Error('weg')).mockResolvedValue(Good);
    const Win = lazyWindow(load, () => undefined);
    await act(async () => root.render(<><p data-testid="rest">Rest</p><Win text="da" /></>));
    expect(q('lazy-error')!.textContent).toContain('Dieses Fenster konnte nicht geladen werden');
    expect(q('rest')).not.toBeNull();
    expect(q('lazy-reload-page')).toBeNull();
    await click('lazy-retry');
    expect(q('lazy-reload-page')).not.toBeNull();
    await click('lazy-retry');
    expect(q('good')!.textContent).toBe('da');
    expect(q('lazy-error')).toBeNull();
    expect(load).toHaveBeenCalledTimes(3);
  });

  it('schließt aus der Meldung heraus und lädt beim nächsten Öffnen neu', async () => {
    const load = vi.fn<() => Promise<ComponentType<P>>>().mockRejectedValueOnce(new Error('weg')).mockResolvedValue(Good);
    const close = vi.fn(() => root.render(null));
    const Win = lazyWindow(load, close);
    await act(async () => root.render(<Win text="x" />));
    await click('lazy-close');
    expect(close).toHaveBeenCalledWith({ text: 'x' });
    expect(q('lazy-error')).toBeNull();
    await act(async () => root.render(<Win text="y" />));
    expect(q('good')!.textContent).toBe('y');
  });
});
