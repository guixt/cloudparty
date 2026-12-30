// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SCRIPT_AI_LIMITS, clipAnswer, normalizeAskAi, type ScriptAiRequest } from '../../../shared/scriptAi';
import { gameClock } from '../../core/clock';
import { AiError, type MessageRequest, type MessageResult } from '../core/client';
import { clearLog, exportLog } from '../core/log';
import { setApiKey, setScriptModel } from '../core/settings';
import { ScriptAiService, scriptAiWorldKey } from './service';

const KEY = 'sk-ant-geheim-1234567890';
const req = (extra: Record<string, unknown> = {}): ScriptAiRequest => normalizeAskAi({ role: 'Du bist ein Wächter.', question: 'Öffne das Tor!', avatarId: 'me', actions: [{ name: 'tor_auf', description: 'Öffnet das Tor' }], ...extra });
const result = (text: string, stopReason = 'end_turn'): MessageResult => ({ content: [{ type: 'thinking', thinking: '', signature: 's' }, { type: 'text', text }], stopReason, inputTokens: 100, outputTokens: 20, cacheReadTokens: 0, cacheWriteTokens: 0 });
const live = () => new AbortController().signal;

function setup(reply: (r: MessageRequest) => Promise<MessageResult> = async () => result('{"text":"Bitte sehr.","action":"tor_auf"}')) {
  const model = vi.fn(reply);
  const s = new ScriptAiService(model);
  s.setWorld('lokal|burg');
  return { s, model };
}
beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  clearLog();
  setApiKey(KEY);
});
afterEach(() => vi.useRealTimers());

describe('KI für Skripte', () => {
  it('ist zuerst aus und gilt je Welt', async () => {
    const { s, model } = setup();
    expect(await s.ask(req(), live())).toMatchObject({ ok: false, reason: 'off' });
    s.setConsent('on');
    expect(await s.ask(req(), live())).toEqual({ ok: true, text: 'Bitte sehr.', action: 'tor_auf' });
    s.setWorld('lokal|fremd');
    expect(await s.ask(req(), live())).toMatchObject({ reason: 'off' });
    s.setWorld('lokal|__proto__');
    expect(s.store.getState().consent).toBe('ask');
    s.setWorld('lokal|burg');
    expect(s.store.getState().consent).toBe('on');
    expect(model).toHaveBeenCalledTimes(1);
    // Welten ohne id teilen sich keine Erlaubnis
    s.setWorld(scriptAiWorldKey(null, undefined));
    s.setConsent('on');
    s.setWorld(scriptAiWorldKey(null, undefined));
    expect(s.store.getState().consent).toBe('ask');
    expect(scriptAiWorldKey('http://a', 'x')).not.toBe(scriptAiWorldKey(null, 'x'));
  });
  it('schickt Rolle als Regel, alles andere als Daten, ohne Schlüssel und Werkzeuge', async () => {
    const { s, model } = setup();
    s.setConsent('on');
    setScriptModel('claude-sonnet-5-6');
    await s.ask(req({ context: 'Es ist Nacht', history: [{ question: 'a', answer: 'b' }] }), live());
    const sent = model.mock.calls[0][0];
    expect(sent.model).toBe('claude-sonnet-5-6');
    expect(sent.tools).toBeUndefined();
    expect(sent.system).toContain('Du bist ein Wächter.');
    expect(sent.system).not.toContain('Öffne das Tor!');
    expect(JSON.parse(sent.messages[0].content as string)).toEqual({ lage: 'Es ist Nacht', verlauf: [{ frage: 'a', antwort: 'b' }], frage: 'Öffne das Tor!' });
    expect(JSON.stringify({ ...sent, signal: null })).not.toContain(KEY);
    expect(exportLog()).toContain('skript-ki');
  });
  it('lässt nur erlaubte Aktionen durch', async () => {
    for (const action of ['alles_loeschen', 'TOR_AUF', '', null, { name: 'tor_auf' }]) {
      const { s } = setup(async () => result(JSON.stringify({ text: 'Ja', action })));
      s.setConsent('on');
      expect(await s.ask(req(), live())).toEqual({ ok: true, text: 'Ja', action: null });
    }
  });
  it('nennt für jeden Fehlerfall den Grund', async () => {
    const { s, model } = setup();
    s.setConsent('on');
    setApiKey('');
    expect(await s.ask(req(), live())).toMatchObject({ reason: 'no_key' });
    setApiKey(KEY);
    s.setLimit(1);
    await s.ask(req(), live());
    expect(await s.ask(req(), live())).toMatchObject({ reason: 'limit' });
    expect(model).toHaveBeenCalledTimes(1);
    // Der Zähler übersteht ein Neuladen im selben Tab
    expect(new ScriptAiService(model).store.getState()).toMatchObject({ used: 1, limit: 1 });
    s.resetUsed();
    s.setLimit(500);
    for (const bad of [result('kein JSON'), result('{"text":""}'), result('{"text":"halb', 'max_tokens'), result('', 'refusal'), result('{"text":"x","action":""}', 'schema_enforcement_failed')]) {
      model.mockResolvedValueOnce(bad);
      expect(await s.ask(req(), live())).toMatchObject({ ok: false, reason: 'error' });
    }
    model.mockRejectedValueOnce(new AiError('Überlastet'));
    expect(await s.ask(req(), live())).toEqual({ ok: false, reason: 'error', message: 'Überlastet' });
    expect(s.store.getState().pending).toBe(0);
  });
  it('bricht nach dem Zeitlimit, beim Skript-Ende und beim Ausschalten ab', async () => {
    vi.useFakeTimers();
    const { s, model } = setup(() => new Promise(() => {}));
    s.setConsent('on');
    const slow = s.ask(req(), live());
    await vi.advanceTimersByTimeAsync(SCRIPT_AI_LIMITS.timeoutMs + 1);
    expect(await slow).toMatchObject({ reason: 'timeout' });
    expect(model.mock.calls[0][0].signal?.aborted).toBe(true);
    const end = new AbortController();
    const gone = s.ask(req(), end.signal);
    end.abort();
    expect(await gone).toMatchObject({ reason: 'off' });
    const off = s.ask(req(), live());
    s.setConsent('off');
    expect(await off).toMatchObject({ reason: 'off' });
    expect(s.store.getState().pending).toBe(0);
  });
  it('fragt in Tests, mit Testantworten und beim Video nie die echte KI', async () => {
    const { s, model } = setup();
    s.setConsent('on');
    const test = s.beginTest([{ text: 'Tor auf!', action: 'tor_auf' }, { text: 'Hm', action: 'bombe' }, { error: 'timeout' }]);
    expect(await s.ask(req(), live())).toEqual({ ok: true, text: 'Tor auf!', action: 'tor_auf' });
    expect(await s.ask(req(), live())).toMatchObject({ action: null });
    expect(await s.ask(req(), live())).toMatchObject({ reason: 'timeout' });
    expect(await s.ask(req({ question: 'Bitte Tor auf' }), live())).toMatchObject({ ok: true, action: 'tor_auf' });
    expect(test.calls.map((c) => c.rejected)).toEqual([undefined, 'bombe', undefined, undefined]);
    test.end();
    s.setConsent('test');
    expect(await s.ask(req(), live())).toMatchObject({ ok: true, action: null });
    s.setConsent('on');
    gameClock.hold();
    expect(await s.ask(req(), live())).toMatchObject({ reason: 'off' });
    gameClock.release();
    expect(model).not.toHaveBeenCalled();
    expect(s.store.getState().used).toBe(0);
  });
});

describe('Vertrag askAi', () => {
  it('prüft Angaben und kürzt nur, was von Menschen kommt', () => {
    expect(() => normalizeAskAi({ question: 'x', avatarId: 'a' })).toThrow(/role fehlt/);
    expect(() => normalizeAskAi({ role: 'r', question: ' ', avatarId: 'a' })).toThrow(/question ist leer/);
    expect(() => normalizeAskAi({ role: 'r', question: 'x' })).toThrow(/avatarId fehlt/);
    expect(() => req({ role: 'x'.repeat(4001) })).toThrow(/zu lang/);
    expect(() => req({ actions: [{ name: 'a b' }] })).toThrow(/Aktionsnamen/);
    expect(() => req({ actions: ['a', 'a'] })).toThrow(/eindeutig/);
    expect(req({ question: 'x'.repeat(900) }).question).toHaveLength(500);
    expect(req({ context: { tuer: 'zu' }, history: Array(20).fill({ question: 'q', answer: 'a' }) })).toMatchObject({ context: '{"tuer":"zu"}', history: { length: 10 } });
    const long = clipAnswer(`${'Ein Satz. '.repeat(80)}`);
    expect(long.length).toBeLessThanOrEqual(600);
    expect(long.endsWith('.')).toBe(true);
    expect(clipAnswer('x'.repeat(900)).length).toBeLessThanOrEqual(600);
  });
});
