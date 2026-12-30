/** Schemas der Generator-Werkzeuge: Treppe, Geländer, Säulengang (Handler: src/ai/core/generatorTools.ts). */
import type { AiToolDefinition } from './types';
import { pathName } from './paths';
import { material, physics, quietProp, vec3 } from './schemaParts';

const pathSchema = {
  type: 'array',
  description: 'Punkte [x, z] oder {p:[x,z], bulge} wie bei add_curved_wall',
  items: { anyOf: [{ type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 }, { type: 'object', properties: { p: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 }, bulge: { type: 'number' } }, required: ['p'] }] },
};

export const generatorToolDefs: AiToolDefinition[] = [
  {
    name: 'add_stair',
    description:
      'Baut eine Treppe als Gruppe: `type` straight (gerade), l (zwei Läufe mit Podest, `turn_degrees` < 0 dreht links statt rechts) oder spiral (Wendeltreppe um eine Spindel, `radius`, `turn_degrees` = Drehwinkel insgesamt, Standard 360). `position` = Fußpunkt (gerade/L: Mitte der Vorderkante der ersten Stufe; spiral: Achse), `from_y`/`to_y` = Geschosshöhen, `direction_degrees` = Laufrichtung (0 = +Z, 90 = +X). Stufenzahl automatisch (Stufenhöhe ≈ 0.17 m, Auftritt ≈ 0.28 m), die oberste Stufe endet genau auf to_y. `railing: true` setzt Handläufe mit Pfosten. `cut_slabs` (Standard true): Decken und Platten (Freiformen und waagerechte Quader bis 0.8 m Dicke) zwischen from_y und to_y über der Treppe bekommen eine Öffnung für 2.1 m Kopffreiheit; das Ergebnis nennt sie. Quader werden dabei in eine Freiform (extrude, gleiche id, Lage und Farbe) umgewandelt; gekippte, schmale (unter 0.5 m) oder solche mit Skript, dynamischer Physik oder Trigger bleiben und werden gemeldet.',
    input_schema: {
      type: 'object',
      properties: {
        ...quietProp,
        type: { enum: ['straight', 'l', 'spiral'] },
        position: vec3,
        from_y: { type: 'number' },
        to_y: { type: 'number' },
        width: { type: 'number', minimum: 0.5, maximum: 6, description: 'Laufbreite in m (Standard 1.2; spiral: ohne Bedeutung, dort zählt radius)' },
        direction_degrees: { type: 'number' },
        radius: { type: 'number', minimum: 0.6, maximum: 6, description: 'spiral: Außenradius (Standard 1.2)' },
        turn_degrees: { type: 'number', minimum: -1080, maximum: 1080 },
        rise: { type: 'number', minimum: 0.12, maximum: 0.25, description: 'Ziel-Stufenhöhe (Standard 0.17)' },
        tread: { type: 'number', minimum: 0.2, maximum: 0.5, description: 'Auftritt gerader Läufe (Standard 0.28)' },
        railing: { type: 'boolean' },
        cut_slabs: { type: 'boolean' },
        name: { type: 'string', maxLength: 80 },
        material,
        physics,
      },
      required: ['type', 'position', 'from_y', 'to_y'],
    },
    mutates: true,
  },
  {
    name: 'add_railing',
    description:
      'Baut ein Geländer als Gruppe entlang `path` oder `path_name` (wie add_curved_wall, `closed` für Rundum): Pfosten höchstens `post_spacing` m auseinander (Standard 1.2, auch an Anfang und Ende), Handlauf als Freiform oben, `height` (Standard 1.0) über `y` (Standard 0). `infill`: none (Standard), glass (Glasscheibe) oder bars (senkrechte Stäbe alle `bar_spacing` m, Standard 0.12).',
    input_schema: {
      type: 'object',
      properties: {
        ...quietProp,
        path: pathSchema,
        path_name: pathName,
        closed: { type: 'boolean' },
        y: { type: 'number', description: 'Unterkante in m (auch y0)' },
        height: { type: 'number', minimum: 0.3, maximum: 3 },
        post_spacing: { type: 'number', minimum: 0.3, maximum: 10 },
        post_thickness: { type: 'number', minimum: 0.02, maximum: 0.5 },
        infill: { enum: ['none', 'glass', 'bars'] },
        bar_spacing: { type: 'number', minimum: 0.08, maximum: 1 },
        name: { type: 'string', maxLength: 80 },
        material,
      },
    },
    mutates: true,
  },
  {
    name: 'add_colonnade',
    description:
      'Baut einen Säulengang als Gruppe: Säulen entlang `path` oder `path_name` (wie add_curved_wall, `closed` für Rundum) mit Abstand ≈ `spacing` (Standard 3, gleichmäßig verteilt, Anfang und Ende inklusive), `height` (Standard 3), `diameter` (Standard 0.4) ab `y` (Standard 0). `column`: cylinder (Standard), box oder lathe (Drehkörper mit Basis und Kapitell). `architrave: true` legt einen Balken (Freiform entlang des Pfades, `architrave_height` Standard 0.4) auf die Säulen.',
    input_schema: {
      type: 'object',
      properties: {
        ...quietProp,
        path: pathSchema,
        path_name: pathName,
        closed: { type: 'boolean' },
        y: { type: 'number', description: 'Unterkante in m (auch y0)' },
        spacing: { type: 'number', minimum: 0.5, maximum: 50 },
        height: { type: 'number', minimum: 0.5, maximum: 30 },
        diameter: { type: 'number', minimum: 0.05, maximum: 5 },
        column: { enum: ['cylinder', 'box', 'lathe'] },
        architrave: { type: 'boolean' },
        architrave_height: { type: 'number', minimum: 0.05, maximum: 3 },
        name: { type: 'string', maxLength: 80 },
        material,
      },
    },
    mutates: true,
  },
];
