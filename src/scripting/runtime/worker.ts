/**
 * Worker-Einstieg: führt genau ein Objekt-Skript aus. Kein DOM, kein Netz:
 * gefährliche Globals werden vor dem Nutzercode entfernt.
 */
import type { HostToWorker, WorkerToHost } from './commands';
import { createSandbox, hardenGlobals, hardenIntrinsics, SandboxCompileError, type Sandbox } from './sandbox';
import { StepTimers } from './stepTimers';

const scope = self as unknown as {
  postMessage(message: unknown): void;
  onmessage: ((event: { data: unknown }) => void) | null;
};
const nativePost = scope.postMessage.bind(scope);
const nativeSetTimeout = globalThis.setTimeout.bind(globalThis);
const nativeClearTimeout = globalThis.clearTimeout.bind(globalThis);
const nativeNow = Date.now.bind(Date);
const timers = new StepTimers({ set: (fn, ms) => nativeSetTimeout(fn, ms), clear: (h) => nativeClearTimeout(h as number), now: nativeNow });

function send(message: WorkerToHost): void {
  try {
    nativePost(message);
  } catch {
    /* nicht klonbar o. ä.: verwerfen */
  }
}

let sandbox: Sandbox | null = null;
let depth = 0;

scope.onmessage = (event) => {
  const msg = event.data as HostToWorker;
  if (!msg || typeof msg !== 'object') return;
  if (msg.type === 'init') {
    if (sandbox) return;
    hardenGlobals(globalThis as unknown as Record<string, unknown>);
    hardenIntrinsics(globalThis as unknown as Record<string, unknown>);
    try {
      sandbox = createSandbox({
        source: msg.source,
        snapshot: msg.snapshot,
        post: (cmd) => send({ type: 'cmd', cmd }),
        log: (level, message) => send({ type: 'log', level, message }),
        timers: {
          setTimeout: timers.setTimeout,
          setInterval: timers.setInterval,
          clearTimeout: timers.clear,
          clearInterval: timers.clear,
        },
        now: timers.now,
        enter: () => {
          if (depth++ === 0) send({ type: 'busy' });
        },
        leave: () => {
          if (--depth === 0) send({ type: 'idle' });
        },
      });
      send({ type: 'ready', handlers: sandbox.handlers });
    } catch (error) {
      const message = error instanceof SandboxCompileError ? error.message : `Fehler: ${(error as Error).message}`;
      send({ type: 'fatal', message });
    }
  } else if (msg.type === 'event') {
    sandbox?.dispatch(String(msg.name), Array.isArray(msg.args) ? msg.args : []);
    send({ type: 'done', seq: msg.seq });
  } else if (msg.type === 'snapshot') {
    sandbox?.updateSnapshot(msg.snapshot);
  } else if (msg.type === 'world') {
    sandbox?.updateWorld(msg.view);
  } else if (msg.type === 'clock') {
    if (msg.op === 'hold') timers.hold();
    else if (msg.op === 'release') timers.release();
    else {
      timers.advance(Number(msg.ms) || 0);
      send({ type: 'stepped' });
    }
  }
};

send({ type: 'booted' });
