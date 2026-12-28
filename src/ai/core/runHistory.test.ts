import { describe, expect, it, vi } from 'vitest';
import { EventBus } from '../../core/events';
import { createWorldStore } from '../../core/store';
import type { AssistantEvent } from '../api';
import { compactRun } from './budget';
import type { ApiMessage } from './client';
import { createAssistant } from './loop';
import { installLocalStorage, mockFetch, textResponse } from './testUtils';

vi.mock('../knowledge', () => ({ PLAYBOOK_NOTES: [] }));

function setup(extra: Record<string, string> = {}) {
  installLocalStorage({ 'cloudparty.ai.key': 'sk-ant-test', ...extra });
  const bus = new EventBus();
  const store = createWorldStore(bus);
  const assistant = createAssistant({ store, bus, getAvatar: () => null, getHistory: () => null });
  const events: AssistantEvent[] = [];
  const run = (p: string, o = {}) => assistant.run(p, { onEvent: (e) => void events.push(e), confirm: async () => true, ...o });
  return { store, events, run };
}
/** Antwort mit Gedankengang (leerer Text, Signatur in zwei Teilen) und einem Werkzeugaufruf. */
const thinkThenTool = (id: string, sig: string, input: unknown = { summary: true }) => ({
  events: [
    { type: 'message_start', message: { usage: { input_tokens: 1, output_tokens: 1 } } },
    { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } },
    { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: sig.slice(0, 2) } },
    { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: sig.slice(2) } },
    { type: 'content_block_start', index: 1, content_block: { type: 'tool_use', id, name: 'get_world', input: {} } },
    { type: 'content_block_delta', index: 1, delta: { type: 'input_json_delta', partial_json: JSON.stringify(input) } },
    { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 5 } },
  ],
});
const bare = (v: unknown) => JSON.parse(JSON.stringify(v, (k, x) => (k === 'cache_control' ? undefined : x)));
/** Text und Blockliste mit einem Textblock sind für die API gleich. */
const norm = (msgs: ApiMessage[]) => bare(msgs).map((m: ApiMessage) => ({ ...m, content: typeof m.content === 'string' ? [{ type: 'text', text: m.content }] : m.content }));

describe('Verlauf innerhalb eines Auftrags', () => {
  it('schickt Gedankengänge unverändert zurück und hängt nur an (System, Werkzeuge und Verlauf bleiben gleich)', async () => {
    const s = setup();
    const req = mockFetch([thinkThenTool('t1', 'SIG1'), () => {
      // Weltänderung mitten im Auftrag darf den Systemprompt nicht verändern
      s.store.getState().setExtension('cloudparty.bricks', { enabled: true });
      return thinkThenTool('t2', 'SIG2');
    }, textResponse('fertig')]);
    await s.run('schau nach');
    expect(req).toHaveLength(3);
    for (let i = 1; i < 3; i++) {
      expect(bare(req[i].body.system)).toEqual(bare(req[i - 1].body.system));
      expect(bare(req[i].body.tools)).toEqual(bare(req[i - 1].body.tools));
      const before = norm(req[i - 1].body.messages);
      expect(norm(req[i].body.messages).slice(0, before.length)).toEqual(before);
    }
    expect(req[2].body.messages[1].content[0]).toEqual({ type: 'thinking', thinking: '', signature: 'SIG1' });
    expect(JSON.stringify(req[2].body.messages[3])).toContain('SIG2');
  });

  it('Ablehnung wird gemeldet, ihre Werkzeugaufrufe laufen nicht', async () => {
    const s = setup();
    const r = thinkThenTool('t1', 'SIG1');
    (r.events[6] as { delta: { stop_reason: string } }).delta.stop_reason = 'refusal';
    const req = mockFetch([r]);
    await s.run('x');
    expect(req).toHaveLength(1);
    expect(s.events.some((e) => e.type === 'tool')).toBe(false);
    expect(s.events.find((e) => e.type === 'error')).toMatchObject({ message: expect.stringContaining('abgelehnt') });
  });

  it('Denktiefe: auto lässt das Modell entscheiden, Planen denkt gründlich, eigene Wahl gilt immer', async () => {
    let s = setup();
    let req = mockFetch([textResponse('a'), textResponse('b')]);
    await s.run('x');
    await s.run('y', { mode: 'plan' });
    expect(req.map((q) => q.body.output_config?.effort)).toEqual([undefined, 'high']);
    s = setup({ 'cloudparty.ai.effort': 'low' });
    req = mockFetch([textResponse('a')]);
    await s.run('x', { mode: 'plan' });
    expect(req[0].body.output_config).toEqual({ effort: 'low' });
  });
});

describe('compactRun', () => {
  const big = 'x'.repeat(30_000);
  const messages: ApiMessage[] = [
    { role: 'user', content: 'alt' },
    { role: 'assistant', content: 'alt' },
    { role: 'user', content: 'Auftrag' },
    { role: 'assistant', content: [{ type: 'thinking', thinking: '', signature: 'S' }, { type: 'tool_use', id: 'a', name: 'get_world', input: {} }] },
    { role: 'user', content: [{ type: 'tool_result', tool_use_id: 'a', content: big }] },
  ];
  it('lässt einen passenden Verlauf unangetastet', () => {
    const r = compactRun({ system: '', tools: [], messages, currentFrom: 2, budget: 50_000 });
    expect(r.messages).toBe(messages);
    expect(r.compacted).toBe(false);
  });
  it('kürzt mit Luft nach oben und entfernt dabei die Gedankengänge', () => {
    const r = compactRun({ system: '', tools: [], messages, currentFrom: 2, budget: 5000 });
    expect(r.compacted).toBe(true);
    expect(r.currentFrom).toBe(0);
    expect(r.messages[0]).toMatchObject({ content: 'Auftrag' });
    expect(JSON.stringify(r.messages)).not.toContain('thinking');
    expect(compactRun({ system: '', tools: [], messages: r.messages, currentFrom: 0, budget: 5000 }).compacted).toBe(false);
  });
});
