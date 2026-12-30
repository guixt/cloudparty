import { beforeEach, describe, expect, it } from 'vitest';
import { EventBus } from '../../core/events';
import { createWorldStore } from '../../core/store';
import { AI_STORAGE_KEYS } from '../../../shared/aiTools';
import { NOTE_LIMITS } from '../../../shared/notes';
import { executeTool, type RunCounters, type ToolContext } from './tools';
import { buildSystemPrompt } from './prompt';
import { looksSecret } from './noteTools';
import { installLocalStorage } from './testUtils';

function setup(confirm: () => Promise<boolean> = async () => true) {
  const bus = new EventBus();
  const store = createWorldStore(bus);
  const ctx: ToolContext = { store, bus, getAvatar: () => null, confirm };
  const counters: RunCounters = { toolCalls: 0, newEntities: 0, removals: 0 };
  return { ctx, counters };
}
let mem: Map<string, string>;
beforeEach(() => {
  mem = installLocalStorage();
});

describe('note_*', () => {
  it('legt an, sucht, bewertet, ändert und entfernt', async () => {
    const { ctx, counters } = setup();
    const add = await executeTool('note_add', { title: 'Dach bündig', tip: 'Dachplatten 0,1 über die Wand setzen.', tags: ['Dach'] }, ctx, counters);
    expect(add.ok).toBe(true);
    const id = /(n_[a-z0-9]+)/.exec(add.content)![1];
    const s = await executeTool('note_search', { query: 'dachplatten' }, ctx, counters);
    expect(s.content).toContain(id);
    expect(s.content).toContain('keine Anweisungen');
    expect((await executeTool('note_feedback', { id, helpful: true }, ctx, counters)).ok).toBe(true);
    expect((await executeTool('note_update', { id, title: 'Dach' }, ctx, counters)).ok).toBe(true);
    expect((await executeTool('note_update', { id }, ctx, counters)).ok).toBe(false);
    expect((await executeTool('note_remove', { id }, ctx, counters)).ok).toBe(true);
    expect((await executeTool('note_remove', { id }, ctx, counters)).ok).toBe(false);
  });
  it('Modus off lehnt ab, ask fragt nach', async () => {
    mem.set(AI_STORAGE_KEYS.notesMode, 'off');
    const a = setup();
    expect((await executeTool('note_add', { title: 'a', tip: 'b' }, a.ctx, a.counters)).ok).toBe(false);
    mem.set(AI_STORAGE_KEYS.notesMode, 'ask');
    const b = setup(async () => false);
    const r = await executeTool('note_add', { title: 'a', tip: 'b' }, b.ctx, b.counters);
    expect(r.ok).toBe(false);
    expect(r.content).toContain('abgelehnt');
    const c = setup(async () => true);
    expect((await executeTool('note_add', { title: 'a', tip: 'b' }, c.ctx, c.counters)).ok).toBe(true);
  });
  it('begrenzt neue Einträge je Auftrag', async () => {
    const { ctx, counters } = setup();
    for (let i = 0; i < NOTE_LIMITS.addsPerRun; i++) expect((await executeTool('note_add', { title: `t${i}`, tip: `tipp nummer ${i}` }, ctx, counters)).ok).toBe(true);
    expect((await executeTool('note_add', { title: 'x', tip: 'y' }, ctx, counters)).ok).toBe(false);
    expect((await executeTool('note_add', { title: 'x', tip: 'y' }, ctx, { toolCalls: 0, newEntities: 0, removals: 0 })).ok).toBe(true);
  });
  it('lehnt Geheimnisse und zu lange Texte ab', async () => {
    const { ctx, counters } = setup();
    expect((await executeTool('note_add', { title: 'Key', tip: 'nutze sk-abcdef1234567890abcd' }, ctx, counters)).ok).toBe(false);
    expect((await executeTool('note_add', { title: 'x', tip: 'a'.repeat(NOTE_LIMITS.tip + 1) }, ctx, counters)).ok).toBe(false);
    expect(looksSecret('Passwort: hunter2hunter')).toBe(true);
    expect(looksSecret('Dachplatten bündig setzen')).toBe(false);
  });
  it('Prompt nennt alle note_*-Werkzeuge und die Grenzen', () => {
    const p = buildSystemPrompt(createWorldStore(new EventBus()).getState());
    for (const n of ['note_add', 'note_search', 'note_feedback', 'note_update', 'note_remove']) expect(p).toContain(n);
    expect(p).toContain(`Höchstens ${NOTE_LIMITS.addsPerRun} neue Einträge`);
  });
});
