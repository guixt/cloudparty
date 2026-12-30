/**
 * Paket 14: Assistent-Oberfläche. Knopf „KI" in der Werkzeugleiste (Taste K) und ein
 * schwebendes Fenster mit Verlauf, Werkzeugschritten, Rückfragen und Einstellungen.
 * Logik nur über `AssistantApi` (src/ai/api.ts); Zustand siehe state.ts.
 *
 * TEST-HOOK: Ist `window.__cloudpartyAiMock` gesetzt (Objekt, das `AssistantApi` umsetzt),
 * nutzt `useAssistant()` es statt des echten Kerns. Ohne Wert ändert sich nichts.
 */
import { useEffect, useMemo, useState, type ComponentProps } from 'react';
import { useStore } from 'zustand';
import type { GameModule } from '../../core/context';
import type { PanelProps } from '../../core/ui';
import type { AssistantApi } from '../api';
import { getAssistant } from '../core';
import { lazyWindow } from '../../ui/lazy';
import type { AssistantPanel, AssistantWindow } from './panel';
import { aiStore, aiWindow, createController, setActiveController, setOpen } from './state';
import { ScriptAiBadge, ScriptAiConsentCard } from '../script/ScriptAi';
import './ui.css';

type WindowProps = Omit<ComponentProps<typeof AssistantWindow>, 'children'> & ComponentProps<typeof AssistantPanel>;

/** Fenster samt Verlauf: ein gemeinsames Paket, damit nur einmal geladen wird. */
const AssistantView = lazyWindow<WindowProps>(
  async () => {
    const { AssistantPanel, AssistantWindow } = await import('./panel');
    return function AssistantView({ title, badge, onClose, onSettings, onBook, ...panel }) {
      return (
        <AssistantWindow title={title} badge={badge} onClose={onClose} onSettings={onSettings} onBook={onBook}>
          <AssistantPanel {...panel} />
        </AssistantWindow>
      );
    };
  },
  (p) => p.onClose(),
);
const NotesBook = lazyWindow(async () => (await import('./NotesPanel')).NotesBook, (p) => p.onClose());
const SettingsDialog = lazyWindow(async () => (await import('./settings')).SettingsDialog, (p) => p.onClose());

export function resolveAssistant(): AssistantApi | null {
  const mock = (globalThis as { __cloudpartyAiMock?: AssistantApi }).__cloudpartyAiMock;
  return mock ?? getAssistant();
}
/** Einziger Zugang der Oberfläche zum Assistenten (Tests können einen falschen einhängen). */
export function useAssistant(): AssistantApi | null {
  return resolveAssistant();
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || !el.tagName) return false;
  return el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable;
}

function ToggleButton() {
  const open = useStore(aiWindow, (s) => s.open);
  return (
    <button type="button" className={`cp-button ${open ? 'cp-button-active' : ''}`} data-testid="ai-toggle" title="KI-Assistent (K)" onClick={() => setOpen(!open)}>
      KI
    </button>
  );
}

function Overlay({ ctx }: PanelProps) {
  const open = useStore(aiWindow, (s) => s.open);
  const canBuild = useStore(ctx.store, (s) => s.canBuild);
  const api = useAssistant();
  const [book, setBook] = useState(false);
  const [settings, setSettings] = useState<{ explain: boolean } | null>(null);
  const controller = useMemo(
    () =>
      createController({
        store: aiStore,
        getApi: resolveAssistant,
        notify: (text, kind) => ctx.bus.emit('ui.toast', { text, kind }),
        needKey: () => setSettings({ explain: true }),
      }),
    [ctx],
  );
  useEffect(() => {
    setActiveController(controller);
    return () => setActiveController(null);
  }, [controller]);
  if (!open) return null;
  return (
    <>
      <AssistantView
        title="KI-Assistent"
        badge={api?.getSettings().approval === 'auto' ? 'Auto' : undefined}
        onClose={() => { setBook(false); setOpen(false); }}
        onSettings={() => setSettings({ explain: false })}
        onBook={() => setBook(true)}
        api={api}
        store={aiStore}
        controller={controller}
        canBuild={canBuild}
        onOpenSettings={() => setSettings({ explain: true })}
      />
      {book && <NotesBook ctx={ctx} onClose={() => setBook(false)} />}
      {settings && api && <SettingsDialog api={api} explain={settings.explain} onClose={() => setSettings(null)} />}
    </>
  );
}

let cleanups: Array<() => void> = [];

const mod: GameModule = {
  id: 'ai-ui',
  init(ctx) {
    cleanups.push(
      ctx.ui.register({ id: 'ai-toggle', slot: 'toolbar', order: 25, component: ToggleButton }),
      ctx.ui.register({ id: 'script-ai-badge', slot: 'top-right', order: 20, component: ScriptAiBadge }),
      ctx.ui.register({ id: 'script-ai-card', slot: 'overlay', order: 55, component: ScriptAiConsentCard }),
      ctx.ui.register({ id: 'ai-window', slot: 'overlay', order: 60, component: Overlay }),
    );
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'k' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat) return;
      if (isTyping(e.target) || isTyping(document.activeElement)) return;
      e.preventDefault();
      setOpen(!aiWindow.getState().open);
    };
    window.addEventListener('keydown', onKey);
    cleanups.push(() => window.removeEventListener('keydown', onKey));
  },
  dispose() {
    for (const c of cleanups) c();
    cleanups = [];
  },
};
export default mod;
