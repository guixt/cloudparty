/** KI-Werkzeuge (Schemas): Formen (Extrusion, runder Quader, Rohr, Übergang). Handler: src/ai/core/shapeTools.ts. */
import type { AiToolDefinition } from './types';
import { FREEFORM_LIMITS as L } from '../freeform/types';
import { AI_LIMITS } from './limits';
import { FREEFORM_MIN_WALL_HEIGHT } from '../freeform/sanitize';
import { freeformMaterial, newCutsProps, outlinePoint, xz } from './freeform';
import { quietProp, vec3 } from './schemaParts';

/** Kleinste Kantenlänge eines runden Quaders und kleinster Rohrradius in m. */
export const SHAPE_MIN = { boxSize: 0.02, tubeRadius: 0.002 } as const;

const nameAndMaterial = { name: { type: 'string', maxLength: 80 }, material: freeformMaterial };
const inWorld = (what: string) => ({ type: 'boolean', description: `true = ${what} in Weltkoordinaten (position entfällt)` });
const outline = { type: 'array', minItems: 3, maxItems: L.maxPoints, items: outlinePoint };
const sides = { type: 'integer', minimum: 3, maximum: L.maxSides, description: 'Ecken des Querschnitts' };

export const shapeToolDefs: AiToolDefinition[] = [
  {
    name: 'add_extrude',
    description: `Zieht einen geschlossenen Umriss (x/z) um \`height\` nach oben: Tischplatte, Podest, Buchstabe, Fassadenteil. \`outline\` = Punkte {p:[x,z], bulge?} wie bei add_curved_wall (Paare [x,z] gehen auch), relativ zu \`position\` (Unterkante); im Uhrzeigersinn (von oben, +z oben) wölbt positiver bulge nach außen. \`holes\` = weitere Umrisse, \`bevel\` = Radius der runden Ober- und Unterkante. Platte: outline [[-1,-0.5],[-1,0.5],[1,0.5],[1,-0.5]], height 0.04, bevel 0.015. Aufrecht stellen: danach update_entity.`,
    input_schema: {
      type: 'object',
      properties: {
        ...quietProp,
        outline,
        holes: { type: 'array', maxItems: L.maxHoles, items: outline },
        height: { type: 'number', minimum: FREEFORM_MIN_WALL_HEIGHT, maximum: AI_LIMITS.maxSize },
        bevel: { type: 'number', minimum: 0 },
        position: vec3,
        ...newCutsProps,
        ...nameAndMaterial,
      },
      required: ['outline', 'height', 'position'],
    },
    mutates: true,
  },
  {
    name: 'add_rounded_box',
    description: 'Quader mit runden Kanten und Ecken: Polster, Möbel, Geräte. `size` = [Breite, Höhe, Tiefe], `radius` = Kantenradius (höchstens halbe kleinste Kante), `position` = Mitte der UNTERSEITE. Kissen: size [0.8,0.18,0.7], radius 0.07.',
    input_schema: {
      type: 'object',
      properties: {
        ...quietProp,
        size: vec3,
        radius: { type: 'number', minimum: 0 },
        position: vec3,
        ...newCutsProps,
        ...nameAndMaterial,
      },
      required: ['size', 'radius', 'position'],
    },
    mutates: true,
  },
  {
    name: 'add_tube',
    description: `Rundes Rohr entlang von 3D-Punkten \`path\` [x,y,z] relativ zu \`position\`: Handlauf, Leitung, Bügel, Tischbein, Ast. \`radius_end\` verjüngt, \`inner\` = Innenradius (hohl), \`closed\` = Ring, \`smooth: true\` = glatte Kurve statt Ecken. Bügel: path [[0,0,0],[0,1,0],[2,1,0],[2,0,0]], radius 0.025. Höchstens ${L.maxPoints} Punkte.`,
    input_schema: {
      type: 'object',
      properties: {
        ...quietProp,
        path: { type: 'array', minItems: 2, maxItems: L.maxPoints, items: vec3 },
        path_in_world: inWorld('path'),
        radius: { type: 'number', minimum: SHAPE_MIN.tubeRadius, maximum: 20 },
        radius_end: { type: 'number', minimum: SHAPE_MIN.tubeRadius, maximum: 20 },
        inner: { type: 'number', minimum: 0 },
        closed: { type: 'boolean' },
        smooth: { type: 'boolean' },
        sides,
        position: vec3,
        ...nameAndMaterial,
      },
      required: ['path', 'radius'],
    },
    mutates: true,
  },
  {
    name: 'add_loft',
    description: `Übergang zwischen waagerechten Querschnitten (von unten nach oben): Lampenschirm, Vase mit eckigem Fuß, Haube. \`sections\` = {at:[x,y,z] Mitte relativ zu \`position\`, shape: circle|rect|points, size:[Breite x, Tiefe z], corner = Eckenradius (rect), points = Umriss um at, rotY in Grad}. \`smooth\` = weicher Verlauf, \`caps: false\` = oben und unten offen. Eckig zu rund: sections [{"at":[0,0,0],"shape":"rect","size":[0.4,0.4],"corner":0.03},{"at":[0,0.6,0],"shape":"circle","size":[0.2,0.2]}]. Höchstens ${L.maxSections} Querschnitte.`,
    input_schema: {
      type: 'object',
      properties: {
        ...quietProp,
        sections: {
          type: 'array',
          minItems: 2,
          maxItems: L.maxSections,
          items: {
            type: 'object',
            properties: {
              at: vec3,
              shape: { enum: ['circle', 'rect', 'points'] },
              size: xz,
              points: { type: 'array', minItems: 3, maxItems: L.maxPoints, items: xz },
              corner: { type: 'number', minimum: 0 },
              rotY: { type: 'number' },
            },
            required: ['at', 'shape'],
          },
        },
        path_in_world: inWorld('at'),
        smooth: { type: 'boolean' },
        caps: { type: 'boolean' },
        sides,
        position: vec3,
        ...nameAndMaterial,
      },
      required: ['sections'],
    },
    mutates: true,
  },
];
