/** KI-Werkzeuge (Schemas): Bauprogramme. Handler: src/ai/core/programTools.ts, Datenmodell: shared/program.ts. */
import { PROGRAM_LIMITS } from '../program';
import type { AiToolDefinition } from './types';

const program = { type: 'string', description: 'id oder Name des Programms' };

export const programToolDefs: AiToolDefinition[] = [
  {
    name: 'program_run',
    description:
      'Baut etwas Großes (Haus mit vielen Zimmern, Park, Siedlung, Platz) mit einem kurzen JavaScript-Programm auf einmal; ein Undo-Schritt für alles. Neu: `name` und `source`. Ändern: `program` und dazu `edits` (Textstellen ersetzen, spart Tokens), `source` (ganz neu), `params` (Stellschrauben), `seed`, `at` oder `rotY`; der Neulauf ersetzt nur, was anders wird. Von Hand Geändertes und Gelöschtes bleibt, außer mit `overwrite: true`. `dry: true` rechnet nur und meldet Anzahl und Hinweise. Vor dem ersten Programm program_get mit help lesen.',
    input_schema: {
      type: 'object',
      properties: {
        program,
        name: { type: 'string', maxLength: PROGRAM_LIMITS.name },
        source: { type: 'string', maxLength: PROGRAM_LIMITS.source, description: 'JavaScript mit house(…), tree(…), box(…) usw.' },
        edits: { type: 'array', maxItems: 40, description: 'Ersetzungen im gespeicherten Quelltext, der Reihe nach', items: { type: 'object', properties: { find: { type: 'string', description: 'Textstelle, genau einmal vorhanden' }, replace: { type: 'string' } }, required: ['find', 'replace'] } },
        params: { type: 'object', description: 'Werte für param(…): {name: wert}; null = Standard' },
        seed: { type: 'integer', description: 'Startwert des Zufalls' },
        at: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 3, description: 'Lage des Ursprungs [x, z] oder [x, y, z]' },
        rotY: { type: 'number', description: 'Drehung des Ganzen in Grad' },
        dry: { type: 'boolean' },
        overwrite: { type: 'boolean' },
      },
    },
    mutates: true,
  },
  {
    name: 'program_get',
    description: 'Bauprogramme lesen: ohne Angaben alle Programme der Welt, mit `program` Quelltext und Stellschrauben. `help` liefert die Funktionen: start (Regeln und Beispiel), haus, aussen, formen, aufbau, welt oder alles.',
    input_schema: { type: 'object', properties: { program, help: { enum: ['start', 'haus', 'aussen', 'formen', 'aufbau', 'welt', 'alles'] } } },
    mutates: false,
  },
  {
    name: 'program_remove',
    description: 'Entfernt ein Bauprogramm und alles, was es gebaut hat (von Hand Geändertes bleibt, außer mit `overwrite`). `keep_objects: true` löscht nur das Programm; die Objekte werden gewöhnliche Objekte.',
    input_schema: { type: 'object', properties: { program, keep_objects: { type: 'boolean' }, overwrite: { type: 'boolean' } }, required: ['program'] },
    mutates: true,
  },
];
