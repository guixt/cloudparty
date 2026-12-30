/** Führt ein Bauprogramm im Worker aus und bricht es nach der Höchstzeit ab. */
import { PROGRAM_LIMITS } from '../../shared/program';
import type { RunInput } from './runtime/builder';
import type { RunOutcome } from './runtime/run';

export async function execute(input: RunInput, timeMs: number = PROGRAM_LIMITS.timeMs): Promise<RunOutcome> {
  if (typeof Worker === 'undefined') return (await import('./runtime/run')).runProgram(input);
  const worker = new Worker(new URL('./runtime/worker.ts', import.meta.url), { type: 'module' });
  try {
    return await new Promise<RunOutcome>((resolve) => {
      const timer = setTimeout(() => resolve({ ok: false, error: `Das Programm lief länger als ${Math.round(timeMs / 1000)} Sekunden und wurde abgebrochen (Endlosschleife?).`, log: [] }), timeMs);
      worker.onmessage = (e: MessageEvent<RunOutcome>) => { clearTimeout(timer); resolve(e.data); };
      worker.onerror = (e) => { clearTimeout(timer); resolve({ ok: false, error: `Der Programmlauf ist abgestürzt: ${e.message || 'unbekannter Fehler'}`, log: [] }); };
      worker.postMessage(input);
    });
  } finally {
    worker.terminate();
  }
}
