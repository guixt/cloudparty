import { describe, expect, it } from 'vitest';
import { DOC_FIELDS, PROGRAM_DOCS, PROGRAM_EXAMPLE } from './docs';
import { SAMPLES } from './ui/samples';
import { API_NAMES } from './runtime/api';
import { runProgram } from './runtime/run';

describe('Beschreibung der Bauprogramme', () => {
  it('nennt jede Funktion genau einmal und nichts Erfundenes', () => {
    const named = PROGRAM_DOCS.flatMap((s) => s.fns.map((f) => f.name)).filter((n) => !DOC_FIELDS.includes(n));
    expect(new Set(named).size).toBe(named.length);
    expect([...API_NAMES].filter((n) => n !== 'console').sort()).toEqual([...named].sort());
  });
  it('jede Vorlage läuft ohne Fehler', () => {
    for (const s of SAMPLES) {
      const out = runProgram({ program: 'x', source: s.source, values: {}, seed: 1, pos: [0, 0, 0], rotY: 0 });
      expect(out.ok ? out.result.entities.length : out.error, s.id).toBeGreaterThan(5);
    }
  });
  it('das Beispiel läuft in beiden Stellungen ohne Fehler', () => {
    for (const values of [{}, { kinderzimmer: 1 }] as Record<string, number>[]) {
      const out = runProgram({ program: 'x', source: PROGRAM_EXAMPLE, values, seed: 1, pos: [0, 0, 0], rotY: 0 });
      expect(out.ok ? out.result.warnings.filter((w) => !/kein Platz/.test(w)) : out.error).toEqual([]);
    }
  });
});
