// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { WISH_LIMITS } from '../../../shared/notes';
import { EventBus } from '../../core/events';
import { createWorldStore } from '../../core/store';
import { wishHandlers, wishPromptLine } from '../core/wishTools';
import { executeTool, type RunCounters, type ToolContext } from '../core/tools';
import { addWish, listWishes, removeWish, setWishStatus } from './wishes';

const run = (input: unknown) => {
  const bus = new EventBus();
  const ctx: ToolContext = { store: createWorldStore(bus), bus, getAvatar: () => null, confirm: async () => true };
  const counters: RunCounters = { toolCalls: 0, newEntities: 0, removals: 0 };
  return executeTool('tool_wish', input, ctx, counters);
};

beforeEach(() => localStorage.clear());

describe('Wunschliste', () => {
  it('speichert, dedupliziert, markiert und löscht', () => {
    const a = addWish({ text: 'Ein Kreis-Werkzeug', reason: 'x' });
    expect(addWish({ text: ' ein  kreis-werkzeug ' }).id).toBe(a.id);
    expect(listWishes()).toHaveLength(1);
    expect(setWishStatus(a.id, 'erledigt')?.status).toBe('erledigt');
    expect(listWishes()[0].status).toBe('erledigt');
    expect(removeWish(a.id)).toBe(true);
    expect(listWishes()).toEqual([]);
  });
  it('höchstens openMax offene Wünsche', () => {
    for (let i = 0; i < WISH_LIMITS.openMax; i++) addWish({ text: `Wunsch ${i}` });
    expect(() => addWish({ text: 'zu viel' })).toThrow();
    setWishStatus(listWishes()[0].id, 'erledigt');
    expect(() => addWish({ text: 'jetzt geht es' })).not.toThrow();
  });
  it('tool_wish: Handler und Prüfung', async () => {
    expect(wishHandlers.tool_wish).toBeTypeOf('function');
    const r = await run({ text: 'Mehr Kurven', reason: 'weil', example: 'curve()' });
    expect(r.ok).toBe(true);
    expect(listWishes()[0]).toMatchObject({ text: 'Mehr Kurven', reason: 'weil', example: 'curve()' });
    expect((await run({})).ok).toBe(false);
    expect((await run({ text: 'x'.repeat(WISH_LIMITS.text + 1) })).ok).toBe(false);
  });
  it('tool_wish: volle Liste liefert Fehler', async () => {
    for (let i = 0; i < WISH_LIMITS.openMax; i++) addWish({ text: `W${i}` });
    const r = await run({ text: 'noch einer' });
    expect(r.ok).toBe(false);
    expect(r.content).toContain(String(WISH_LIMITS.openMax));
  });
  it('wishPromptLine nennt Werkzeug und Grenze, keine Backticks', () => {
    const l = wishPromptLine();
    expect(l).toContain('tool_wish');
    expect(l).toContain(String(WISH_LIMITS.openMax));
    expect(l).not.toContain('`');
  });
});
