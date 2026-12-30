import { beforeEach, describe, expect, it, vi } from 'vitest';
import { installLocalStorage } from './testUtils';
import { ASK_LIMITS } from '../../../shared/aiTools/ask';
import { EventBus } from '../../core/events';
import { createWorldStore } from '../../core/store';
import type { AskAnswer, AskRequest } from '../api';
import { listNotes } from '../notes';
import { promptAskSection } from './promptAsk';
import { ASK_MCP_HINT, ASK_NONE_TEXT } from './askTools';
import { TOOL_TIMEOUT_MS } from './loop';
import { executeTool, type RunCounters } from './tools';

beforeEach(() => {
  installLocalStorage();
});

function setup(ask?: (r: AskRequest) => Promise<AskAnswer | null>) {
  const bus = new EventBus();
  const store = createWorldStore(bus);
  const ctx = { store, bus, getAvatar: () => null, confirm: async () => true, ...(ask ? { ask } : {}) };
  const counters: RunCounters = { toolCalls: 0, newEntities: 0, removals: 0 };
  return { ctx, counters, run: (input: Record<string, unknown>) => executeTool('ask_user', input, ctx, counters) };
}

describe('ask_user', () => {
  it('liefert die Antwort als Nutzerangabe', async () => {
    const ask = vi.fn(async () => ({ text: 'rot', option: 0, remember: false }));
    const s = setup(ask);
    const r = await s.run({ question: 'Welche Farbe?', options: ['rot', 'blau'] });
    expect(r.ok).toBe(true);
    expect(r.content).toContain('rot');
    expect(r.mutated).toBe(false);
    expect(ask).toHaveBeenCalledWith({ question: 'Welche Farbe?', options: ['rot', 'blau'], allowText: true, offerNote: true });
  });
  it('Abbruch liefert „keine Antwort“', async () => {
    const r = await setup(async () => null).run({ question: 'Ort?' });
    expect(r.ok).toBe(true);
    expect(r.content).toBe(ASK_NONE_TEXT);
  });
  it('ohne Rückfragefenster (MCP) kommt der Chat-Hinweis', async () => {
    const r = await setup().run({ question: 'Ort?' });
    expect(r.content).toBe(ASK_MCP_HINT);
    expect(r.content).toContain('frage den Nutzer im Chat');
  });
  it('legt bei „als Tipp merken“ eine Notiz an', async () => {
    const s = setup(async () => ({ text: 'immer Holz', remember: true }));
    const r = await s.run({ question: 'Material für Möbel?' });
    expect(r.content).toContain('als Tipp gemerkt');
    const notes = listNotes({ store: s.ctx.store, bus: s.ctx.bus }, {});
    expect(notes.some((n) => n.tip.includes('immer Holz') && n.source === 'user')).toBe(true);
  });
  it('prüft Eingaben und das Limit pro Auftrag', async () => {
    const s = setup(async () => ({ text: 'a', remember: false }));
    expect((await s.run({})).ok).toBe(false);
    expect((await s.run({ question: 'x', allow_text: false })).ok).toBe(false);
    expect((await s.run({ question: 'x', options: Array(ASK_LIMITS.options + 1).fill('a') })).ok).toBe(false);
    for (let i = 0; i < ASK_LIMITS.perRun; i++) expect((await s.run({ question: `f${i}` })).ok).toBe(true);
    expect((await s.run({ question: 'zu viel' })).ok).toBe(false);
  });
  it('hat keine Werkzeug-Zeitgrenze und der Prompt nennt das Werkzeug', () => {
    expect(TOOL_TIMEOUT_MS.ask_user).toBeUndefined();
    expect(promptAskSection()).toContain('ask_user');
  });
});
