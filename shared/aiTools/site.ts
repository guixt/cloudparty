/** KI-Werkzeuge (Schemas): Bauplan (site_get, site_set, check_zone). Handler: src/ai/core/siteTools.ts, Datenmodell: shared/site.ts. */
import type { AiToolDefinition } from './types';
import { SITE_LIMITS } from '../site';

/** Türen und Wege: verlangte Durchgangsbreite in m (check_zone). */
export const PASSAGE_LIMITS = { default: 0.8, min: 0.4, max: 3 } as const;

const vec2 = { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 };
const id = { type: 'string', pattern: '^[A-Za-z0-9_-]{1,40}$' };
const name = { type: 'string', maxLength: SITE_LIMITS.name };
const pathSchema = {
  type: 'array',
  description: 'Punkte [x, z] oder {p:[x,z], bulge} wie bei add_curved_wall',
  minItems: 2,
  maxItems: SITE_LIMITS.polygon,
  items: { anyOf: [vec2, { type: 'object', properties: { p: vec2, bulge: { type: 'number' } }, required: ['p'] }] },
};

export const siteToolDefs: AiToolDefinition[] = [
  {
    name: 'site_get',
    description:
      'Liest den Bauplan der Welt: Geschosse (floorY = Oberkante Fußboden, height = lichte Höhe), Zonen/Räume mit Umriss, Türen, Fenstern (auch mit add_wall gebauten), Fläche (m²) und Maßen, benannte Linien, Deckenöffnungen und Vereinbarungen. Grundriss = [x, z] in Weltmetern. `level` oder `zone` (id oder Name) liefert nur diesen Ausschnitt.',
    input_schema: {
      type: 'object',
      properties: {
        level: { type: 'string', description: 'Nur dieses Geschoss (id oder Name)' },
        zone: { type: 'string', description: 'Nur diese Zone (id oder Name) mit ihrem Geschoss' },
      },
    },
    mutates: false,
  },
  {
    name: 'site_set',
    description:
      'Legt den Bauplan an oder ändert ihn teilweise. Einträge werden nach `id` zusammengeführt: eine bekannte id ändert nur die genannten Felder, eine neue id legt einen Eintrag an, alles andere bleibt. `remove` löscht nach id (kommt dieselbe id mehrfach vor: „zones:id“, „levels:id“, „lines:id“ oder „openings:id“; mit einem Geschoss fallen seine Zonen und Linien weg). Der Bauplan baut nichts und kennt kein Undo. Ungültige Einträge werden einzeln abgelehnt und mit Grund genannt, der Rest wird gespeichert.',
    input_schema: {
      type: 'object',
      properties: {
        levels: {
          type: 'array',
          maxItems: SITE_LIMITS.levels,
          description: 'Geschosse; neu braucht id und floorY',
          items: { type: 'object', properties: { id, name, floorY: { type: 'number', description: 'Oberkante des fertigen Fußbodens (Welt-y)' }, height: { type: 'number', exclusiveMinimum: 0, maximum: 60, description: 'Lichte Höhe (Standard 3)' } }, required: ['id'] },
        },
        zones: {
          type: 'array',
          maxItems: SITE_LIMITS.zones,
          description: 'Räume; neu braucht id, level und polygon',
          items: {
            type: 'object',
            properties: {
              id,
              name,
              level: { type: 'string', description: 'id des Geschosses' },
              polygon: { type: 'array', items: vec2, minItems: 3, maxItems: SITE_LIMITS.polygon, description: 'Umriss INNEN (Wandinnenseite) als Punkte [x, z], ohne Wiederholung des ersten' },
              use: { type: 'string', maxLength: SITE_LIMITS.use, description: 'Nutzung, z. B. hotelzimmer, bad, flur' },
              doors: { type: 'array', maxItems: SITE_LIMITS.doors, items: { type: 'object', properties: { at: { ...vec2, description: 'Mitte der Tür [x, z] am Rand der Zone' }, width: { type: 'number', exclusiveMinimum: 0, maximum: 20, description: 'Lichte Breite (Standard 1)' } }, required: ['at'] }, description: 'Türen, die frei bleiben müssen (ersetzt die ganze Liste)' },
              windows: { type: 'array', maxItems: SITE_LIMITS.windows, items: { type: 'object', properties: { at: { ...vec2, description: 'Mitte des Fensters [x, z] am Rand der Zone' }, width: { type: 'number', exclusiveMinimum: 0, maximum: 20, description: 'Standard 1,2' }, sill: { type: 'number', minimum: 0, maximum: 20, description: 'Unterkante über dem Fußboden (Standard 0,9)' }, height: { type: 'number', exclusiveMinimum: 0, maximum: 20, description: 'Standard 1,3' } }, required: ['at'] }, description: 'Nur Fenster, die NICHT mit add_wall, add_curved_wall oder fill_bricks gebaut sind; diese erkennt der Bauplan selbst (ersetzt die ganze Liste)' },
            },
            required: ['id'],
          },
        },
        lines: {
          type: 'array',
          maxItems: SITE_LIMITS.lines,
          description: 'Benannte Linien (Achsen, Wege, Fassaden); neu braucht id und path',
          items: { type: 'object', properties: { id, name, level: { type: 'string' }, path: pathSchema, closed: { type: 'boolean' } }, required: ['id'] },
        },
        openings: {
          type: 'array',
          maxItems: SITE_LIMITS.openings,
          description: 'Deckenöffnungen (Treppenauge, Atrium); neu braucht id, levels, center, size',
          items: { type: 'object', properties: { id, name, levels: { type: 'array', items: { type: 'string' }, description: 'Geschosse, deren BODEN hier offen ist' }, center: vec2, size: vec2, shape: { enum: ['rect', 'round'] } }, required: ['id'] },
        },
        conventions: { type: 'object', additionalProperties: { type: 'string', maxLength: SITE_LIMITS.convention }, description: 'Freie Vereinbarungen, z. B. {"praefix": "HL_"}; leerer Text löscht den Eintrag' },
        remove: { type: 'array', items: { type: 'string' }, description: 'ids, die gelöscht werden (vor dem Zusammenführen)' },
      },
    },
    mutates: false,
  },
  {
    name: 'check_zone',
    description:
      `Prüft einen Raum des Bauplans (\`zone\`) oder alle Räume eines Geschosses (\`level\`): Objekte darin mit Maßen (auch Möbel-Bausteine), Überschneidungen untereinander und mit Wänden (gewollte ausgeblendet), Teile, die aus der Zone ragen, belegte und freie Fläche, und ob man von jeder Tür in den Raum kommt (\`min_passage\`, Standard ${PASSAGE_LIMITS.default} m) samt engster Stelle und dem Objekt, das dort steht, dazu von hohen Möbeln oder Bildern verdeckte Fenster. Nach dem Möblieren aufrufen. Boden, Decke, Teppiche bis 5 cm und Teile über Kopfhöhe zählen nicht als Hindernis.`,
    input_schema: {
      type: 'object',
      properties: {
        zone: { type: 'string', description: 'id oder Name der Zone' },
        level: { type: 'string', description: 'id oder Name des Geschosses (alle Zonen darauf)' },
        min_passage: { type: 'number', minimum: PASSAGE_LIMITS.min, maximum: PASSAGE_LIMITS.max, description: `Verlangte Durchgangsbreite in m (Standard ${PASSAGE_LIMITS.default})` },
      },
    },
    mutates: false,
  },
];
