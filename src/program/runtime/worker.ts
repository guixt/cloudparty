/** Worker-Einstieg: ein Programmlauf je Worker. Kein DOM, kein Netz (wie bei Objekt-Skripten). */
import { hardenGlobals, hardenIntrinsics } from '../../scripting/runtime/sandbox';
import type { RunInput } from './builder';
import { runProgram } from './run';

const scope = self as unknown as { postMessage(message: unknown): void; onmessage: ((event: { data: unknown }) => void) | null };
const post = scope.postMessage.bind(scope);
let done = false;

scope.onmessage = (event) => {
  if (done) return;
  done = true;
  // Vor dem Sperren festhalten: danach ist auch `globalThis` weg. runProgram hält den Function-Konstruktor selbst fest.
  const g = globalThis as unknown as Record<string, unknown>;
  hardenGlobals(g);
  hardenIntrinsics(g);
  post(runProgram(event.data as RunInput));
};
