/** KI-Werkzeuge (Schemas): Pfade – Parallelkurven und Wegbänder mit Rändern. Handler: src/ai/core/pathTools.ts. */
import type { AiToolDefinition } from './types';
import { quietProp } from './schemaParts';
import { FREEFORM_LIMITS } from '../freeform/types';

/** Höchstzahl Versätze in einem offset_path-Aufruf. */
export const MAX_PATH_OFFSETS = 8;
/** Höchstzahl gespeicherter Mittellinien je Welt. */
export const MAX_SAVED_PATHS = 50;
/** Ablage der benannten Mittellinien in world.extensions. */
export const PATHS_EXTENSION_KEY = 'cloudparty.ai.paths';

const xz = { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 };
const pathSchema = {
  type: 'array',
  minItems: 2,
  maxItems: FREEFORM_LIMITS.maxPoints,
  description: 'Mittellinie: Punkte [x,z] oder {p:[x,z], bulge} (bulge = Pfeilhöhe zum nächsten Punkt, positiv = links)',
  items: { anyOf: [xz, { type: 'object', properties: { p: xz, bulge: { type: 'number' } }, required: ['p'] }] },
};
/** Benannte Linie statt `path` (auch für array, add_curved_wall, add_railing, add_colonnade). */
export const pathName = { type: 'string', maxLength: 60, description: 'statt path: Name einer mit add_path_band gespeicherten Mittellinie oder Linie aus dem Bauplan (id oder Name)' };
const material = {
  type: 'object',
  description: 'Material wie bei add_entity, z. B. {"preset":"stein"} oder {"color":"#8a8a80"}',
  properties: {
    color: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
    preset: { enum: ['standard', 'metall', 'chrom', 'gold', 'glas', 'spiegel', 'lack', 'holz', 'stein', 'gummi', 'neon', 'hologramm'] },
    alpha: { type: 'number', minimum: 0, maximum: 1 },
    uv_scale: { type: 'number' },
  },
};

export const pathToolDefs: AiToolDefinition[] = [
  {
    name: 'offset_path',
    description: `Parallelkurve(n) zu einem Pfad, nur Rechnung (ändert nichts). \`path\` (oder \`path_name\`), \`offset\` in m (positiv = links in Laufrichtung) oder eine Liste von bis zu ${MAX_PATH_OFFSETS} Werten. Bögen werden konzentrisch versetzt (Radius ± offset), Ecken mit Gehrung, sehr spitze Ecken abgeschnitten. Ergebnis: Punktlisten (2 Nachkommastellen) direkt für add_curved_wall oder array mit pattern path. So passen Weg, Hecke und Randstein zusammen.`,
    input_schema: {
      type: 'object',
      properties: {
        path: pathSchema,
        path_name: pathName,
        offset: { anyOf: [{ type: 'number' }, { type: 'array', items: { type: 'number' }, minItems: 1, maxItems: MAX_PATH_OFFSETS }], description: 'Versatz in m, positiv = links; Liste für mehrere Parallelen' },
        closed: { type: 'boolean' },
        smooth: { type: 'boolean', description: 'erst glatte Kurve durch die Punkte legen (wie add_curved_wall); gespeicherte path_name-Linien sind schon geglättet' },
      },
      required: ['offset'],
    },
    mutates: false,
  },
  {
    name: 'add_path_band',
    description: `Weg/Belag entlang einer Mittellinie als Gruppe: ebenes Band der Breite \`width\` (Höhe \`height\`, Standard 0,03 m) und optional Ränder beidseitig (\`edges\`: Randsteine, Hecken, Mäuerchen) parallel dazu. edges.offset = Abstand zwischen Belagrand und Rand (0 = bündig). Die Mittellinie wird unter \`name\` gespeichert; später \`path_name\` statt \`path\` in offset_path und add_path_band. Höchstens ${FREEFORM_LIMITS.maxPoints} Punkte.`,
    input_schema: {
      type: 'object',
      properties: {
        ...quietProp,
        path: pathSchema,
        path_name: pathName,
        width: { type: 'number', minimum: 0.1, maximum: 50 },
        height: { type: 'number', minimum: 0.01, maximum: 5, description: 'Dicke des Belags in m (Standard 0,03)' },
        y0: { type: 'number', description: 'Unterkante (Standard 0)' },
        closed: { type: 'boolean' },
        smooth: { type: 'boolean' },
        name: { type: 'string', maxLength: 60, description: 'Name von Gruppe und gespeicherter Mittellinie (Standard „Weg“)' },
        material,
        edges: {
          type: 'object',
          description: 'Ränder beidseitig, z. B. {"height":0.15,"thickness":0.12,"material":{"preset":"stein"},"name":"Randstein"}',
          properties: {
            offset: { type: 'number', minimum: 0, maximum: 20 },
            height: { type: 'number', minimum: 0.02, maximum: 10 },
            thickness: { type: 'number', minimum: 0.05, maximum: 5 },
            side: { enum: ['both', 'left', 'right'] },
            material,
            name: { type: 'string', maxLength: 60 },
          },
          required: ['height', 'thickness'],
        },
      },
      required: ['width'],
    },
    mutates: true,
  },
];
