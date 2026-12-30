import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { StepTimers } from './stepTimers';

describe('StepTimers', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const make = () => new StepTimers({ set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as never), now: () => Date.now() });

  it('läuft normal in Echtzeit', () => {
    const t = make();
    const log: string[] = [];
    t.setTimeout(() => log.push('einmal'), 50);
    const id = t.setInterval(() => log.push('takt'), 20);
    vi.advanceTimersByTime(65);
    expect(log).toEqual(['takt', 'takt', 'einmal', 'takt']);
    t.clear(id);
    vi.advanceTimersByTime(100);
    expect(log).toHaveLength(4);
  });

  it('steht beim Anhalten und feuert beim Weiterstellen in richtiger Reihenfolge und Zeit', () => {
    const t = make();
    const log: [string, number][] = [];
    const start = t.now();
    t.setInterval(() => log.push(['takt', t.now() - start]), 20);
    t.setTimeout(() => log.push(['einmal', t.now() - start]), 30);
    t.hold();
    vi.advanceTimersByTime(500);
    expect(log).toEqual([]);
    t.advance(45);
    expect(log).toEqual([['takt', 20], ['einmal', 30], ['takt', 40]]);
    t.release();
    vi.advanceTimersByTime(14);
    expect(log).toHaveLength(3);
    vi.advanceTimersByTime(1);
    expect(log[3]).toEqual(['takt', 60]);
  });
});
