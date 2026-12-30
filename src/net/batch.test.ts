import { describe, expect, it, vi } from 'vitest';
import type { ClientMessage } from '../../shared/protocol';
import type { EntitySpec } from '../../shared/types';
import { BatchQueue } from './outgoing';

const ent = (id: string): EntitySpec => ({ id, ref: 'EntitySpec.box', transform: { pos: [0, 0, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1] } });
describe('BatchQueue', () => {
  it('schickt wenige einzeln, viele gesammelt und in Stücken', async () => {
    vi.useFakeTimers();
    const sent: ClientMessage[] = [];
    const q = new BatchQueue((m) => sent.push(m), { items: 100, chars: 1e6, intervalMs: 50 });
    q.upsert(ent('a'));
    q.remove('b');
    await Promise.resolve();
    expect(sent.map((m) => m.type)).toEqual(['entity.upsert', 'entity.remove']);
    sent.length = 0;
    for (let i = 0; i < 230; i++) q.upsert(ent(`e${i}`));
    q.remove('e5');
    await Promise.resolve();
    expect(sent).toHaveLength(1);
    vi.advanceTimersByTime(200);
    const all = sent.flatMap((m) => (m.type === 'entity.batch' ? [...m.upsert.map((e) => e.id), ...m.remove.map((id) => `-${id}`)] : []));
    expect(sent.map((m) => m.type === 'entity.batch' && m.upsert.length + m.remove.length)).toEqual([100, 100, 30]);
    expect(all).toHaveLength(230);
    expect(all.at(-1)).toBe('-e5');
    expect(all).not.toContain('e5');
    vi.useRealTimers();
  });
});
