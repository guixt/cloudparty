/** Übersetzt und führt ein Bauprogramm aus. Läuft im Worker; ohne Worker (Tests) direkt. */
import { PROGRAM_LIMITS } from '../../../shared/program';
import { SHADOWED_NAMES, formatError } from '../../scripting/runtime/sandbox';
import { createApi } from './api';
import { Builder, ProgramError, type ProgramResult, type RunInput } from './builder';

const CompileFunction = Function;
const IMPORT_CALL = /\bimport\s*(?:\/\*[\s\S]*?\*\/\s*|\/\/[^\n]*\n\s*)*\(/;
export type RunOutcome = { ok: true; result: ProgramResult } | { ok: false; error: string; log: string[] };

/** Prüft nur die Schreibweise; null = in Ordnung. */
export function syntaxError(source: string): string | null {
  if (typeof source !== 'string' || !source.trim()) return 'Das Programm ist leer.';
  if (source.length > PROGRAM_LIMITS.source) return `Das Programm ist zu lang (${source.length} Zeichen, höchstens ${PROGRAM_LIMITS.source}).`;
  if (IMPORT_CALL.test(source)) return 'import() ist in Programmen nicht erlaubt.';
  try {
    new CompileFunction(`"use strict";${source}\n`);
    return null;
  } catch (error) {
    return `Schreibfehler im Programm: ${(error as Error).message}`;
  }
}

export function runProgram(input: RunInput): RunOutcome {
  const bad = syntaxError(input.source);
  if (bad) return { ok: false, error: bad, log: [] };
  const b = new Builder(input);
  // Hilfsfunktionen rufen tief ineinander: genug Aufrufe festhalten, damit die Zeile im Programm dabei ist
  (Error as { stackTraceLimit?: number }).stackTraceLimit = 60;
  try {
    const api = createApi(b);
    const names = Object.keys(api);
    const hidden = SHADOWED_NAMES.filter((n) => !names.includes(n));
    // Block um das Programm: So darf es eigene Namen wie `path` oder `box` vergeben
    const fn = new CompileFunction(...names, ...hidden, `"use strict";{${input.source}\n}`);
    fn(...names.map((n) => api[n]));
    if (b.entities.length === 0 && !b.environment && !b.island && b.tours.length === 0) b.warn('Das Programm baut nichts.');
    return { ok: true, result: b.result() };
  } catch (error) {
    const text = error instanceof RangeError && /call stack/i.test(error.message) ? 'Endlose Selbstaufrufe im Programm.' : formatError(error).replace(/^(ProgramError|Fehler): /, '');
    return { ok: false, error: withLine(error, text), log: b.log };
  }
}

/** `formatError` nennt die Zeile nur, wenn der oberste Aufruf im Programm liegt; hier zählt der erste Programmaufruf. */
function withLine(error: unknown, text: string): string {
  if (/\(Zeile \d+\)$/.test(text) || !(error instanceof Error)) return text;
  const m = /(?:<anonymous>|Function):(\d+):\d+/.exec(error.stack ?? '');
  const line = m ? Number(m[1]) - 2 : 0;
  return line >= 1 ? `${text} (Zeile ${line})` : text;
}
export { ProgramError };
