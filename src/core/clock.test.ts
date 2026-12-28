import { describe, expect, it, vi } from 'vitest';
import { GameClock } from './clock';

describe('GameClock', () => {
  it('steht beim Export, geht in festen Schritten und läuft danach ohne Sprung weiter', async () => {
    let real = 1000;
    const clock = new GameClock(() => real, () => real + 5000);
    const member = { hold: vi.fn(), step: vi.fn(), release: vi.fn() };
    clock.join(member);
    clock.hold();
    real += 700;
    expect(clock.now()).toBe(1000);
    await clock.step(40);
    expect([clock.now(), clock.wallNow()]).toEqual([1040, 6040]);
    clock.release();
    expect(clock.now()).toBe(1040);
    expect(clock.wallNow()).toBe(6700);
    real += 10;
    expect(clock.now()).toBe(1050);
    expect([member.hold.mock.calls.length, member.step.mock.calls, member.release.mock.calls.length]).toEqual([1, [[40]], 1]);
  });
});
