/** KI-Werkzeuge (Schemas): Gekrümmte Flächen (Freiform): Bogenwand, Drehkörper, Kontrollpunkt-Fläche, Lamellenwand. Handler: src/ai/core/freeformTools.ts. */
import type { AiToolDefinition } from './types';
import { pathName } from './paths';
import { vec3, quietProp } from './schemaParts';
import { FREEFORM_LIMITS } from '../freeform/types';
import { FREEFORM_MIN_WALL_HEIGHT } from '../freeform/sanitize';

/** Kurzes Material-Schema der Freiform-Werkzeuge (auch shapes.ts). */
export const freeformMaterial = {
  type: 'object',
  description: 'Material wie bei add_entity, z. B. {"preset":"holz"} oder {"color":"#b98a56","alpha":0.6}',
  properties: {
    color: { type: 'string', pattern: '^#[0-9a-fA-F]{6}$' },
    preset: { enum: ['standard', 'metall', 'chrom', 'gold', 'glas', 'spiegel', 'lack', 'holz', 'stein', 'gummi', 'neon', 'hologramm'] },
    alpha: { type: 'number', minimum: 0, maximum: 1 },
    uv_scale: { type: 'number', description: 'Wiederholung von Textur/Muster' },
  },
};
/** Ein boolescher Schnitt (Subtraktion) in lokalen Koordinaten der Freiform. */
const cutSchema = {
  type: 'object',
  properties: {
    shape: { enum: ['box', 'cylinder', 'sphere'] },
    pos: { ...vec3, description: 'Mitte [x,y,z] in m' },
    size: { ...vec3, description: '[Breite, Höhe, Tiefe] in m' },
    rotY: { type: 'number', description: 'Grad' },
  },
  required: ['shape', 'pos', 'size'],
};
export const xz = { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 };
/** Punkt eines Grundriss-Pfades oder Umrisses. */
export const outlinePoint = { type: 'object', properties: { p: xz, bulge: { type: 'number' } }, required: ['p'] };
/** Schnitte direkt beim Anlegen (gleiches Format wie update_freeform). */
export const newCutsProps = {
  cuts: { type: 'array', maxItems: FREEFORM_LIMITS.maxCuts, items: cutSchema, description: 'Löcher (Subtraktion), pos relativ zu position; Format wie bei update_freeform' },
  cuts_in_world: { type: 'boolean', description: 'true = pos der cuts in Weltkoordinaten' },
};
const wallHeight = { type: 'number', minimum: FREEFORM_MIN_WALL_HEIGHT, maximum: 60 };

export const freeformToolDefs: AiToolDefinition[] = [
  {
    name: 'add_curved_wall',
    description: `Gekrümmte Wand/Platte entlang eines Pfades als EIN Objekt. \`path\` = Punkte {p:[x,z], bulge?} (einfache Paare [x,z] gehen auch): bulge = Pfeilhöhe des Bogens zum NÄCHSTEN Punkt in m (positiv = links, 0 = gerade). Bogenwand (0,0) nach (6,0), 1,5 m Pfeilhöhe: path [{p:[0,0],bulge:1.5},{p:[6,0]}]. \`height\`, \`height_end\` (Höhenverlauf), \`thickness\` (Standard 0,3), \`y0\` = Unterkante, \`closed\` schließt den Pfad, \`smooth: true\` legt eine glatte Kurve (Catmull-Rom) durch die Punkte (bulge entfällt). Ab ${FREEFORM_MIN_WALL_HEIGHT} m Höhe, also auch flache Wege/Beläge. \`openings\` wie bei add_wall ({at = Abstand vom Pfadanfang in m, width, height, sill}), als Öffnungen gespeichert. Höchstens ${FREEFORM_LIMITS.maxPoints} Punkte, ${FREEFORM_LIMITS.maxCuts} Öffnungen.`,
    input_schema: {
      type: 'object',
      properties: {
        ...quietProp,
        path: {
          type: 'array',
          minItems: 2,
          maxItems: FREEFORM_LIMITS.maxPoints,
          items: { type: 'object', properties: { p: xz, bulge: { type: 'number', description: 'Pfeilhöhe des Bogens zum nächsten Punkt in m, positiv = links' } }, required: ['p'] },
        },
        path_name: pathName,
        height: wallHeight,
        height_end: wallHeight,
        thickness: { type: 'number', minimum: 0.05, maximum: 5 },
        y0: { type: 'number' },
        closed: { type: 'boolean' },
        smooth: { type: 'boolean', description: 'glatte Kurve durch alle Punkte statt Bögen/Geraden' },
        openings: {
          type: 'array',
          maxItems: FREEFORM_LIMITS.maxCuts,
          items: {
            type: 'object',
            properties: { at: { type: 'number', minimum: 0 }, width: { type: 'number', minimum: 0.1 }, height: { type: 'number', minimum: 0.1 }, sill: { type: 'number', minimum: 0 }, name: { type: 'string', maxLength: 40 } },
            required: ['at', 'width', 'height'],
          },
        },
        name: { type: 'string', maxLength: 80 },
        material: freeformMaterial,
      },
      required: ['height'],
    },
    mutates: true,
  },
  {
    name: 'add_lathe',
    description: `Drehkörper: \`profile\` = Punkte [radius, y] von unten nach oben (relativ zu \`position\` = Fußpunkt), um die Senkrechte gedreht. Schale/Wanne: [[0,0],[1.5,0],[1.5,0.5],[1.7,0.5]]; Säule: [[0,0],[0.4,0],[0.3,0.2],[0.3,3],[0.4,3.2],[0,3.2]]. \`sweep_degrees\` (Standard 360), \`start_degrees\`, \`ellipse\` = Verhältnis z/x (oval). Höchstens ${FREEFORM_LIMITS.maxPoints} Punkte.`,
    input_schema: {
      type: 'object',
      properties: {
        ...quietProp,
        profile: { type: 'array', minItems: 2, maxItems: FREEFORM_LIMITS.maxPoints, items: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 } },
        sweep_degrees: { type: 'number', minimum: 1, maximum: 360 },
        start_degrees: { type: 'number' },
        ellipse: { type: 'number', minimum: 0.1, maximum: 10 },
        position: vec3,
        ...newCutsProps,
        name: { type: 'string', maxLength: 80 },
        material: freeformMaterial,
      },
      required: ['profile', 'position'],
    },
    mutates: true,
  },
  {
    name: 'add_surface',
    description: `Geschwungene Fläche aus Kontrollpunkt-Gitter (Zeilen × Spalten, je [x,y,z] relativ zu \`position\`). Decke 6 × 6 m, Mitte höher: grid [[[0,3,0],[3,3.8,0],[6,3,0]],[[0,3.4,3],[3,4.4,3],[6,3.4,3]],[[0,3,6],[3,3.8,6],[6,3,6]]]. \`degree\` 1–3 (Standard 3), \`thickness\` (0 = einseitig) wächst gegen die Vorderseiten-Normale, bei einer Platte/Decke also nach unten. Loch in Decke/Platte (z. B. Treppenöffnung): \`cuts\` mit box, z. B. [{"shape":"box","pos":[2,0,3],"size":[1.2,1,2.8]}] – EINE Fläche, nicht in Teilflächen zerlegen. Höchstens ${FREEFORM_LIMITS.maxGrid} × ${FREEFORM_LIMITS.maxGrid} Punkte.`,
    input_schema: {
      type: 'object',
      properties: {
        ...quietProp,
        grid: { type: 'array', minItems: 2, maxItems: FREEFORM_LIMITS.maxGrid, items: { type: 'array', minItems: 2, maxItems: FREEFORM_LIMITS.maxGrid, items: vec3 } },
        degree: { enum: [1, 2, 3], description: 'Grad in u (Spalten); ohne degree_v auch in v' },
        degree_v: { enum: [1, 2, 3], description: 'Grad in v (Zeilen)' },
        weights: { type: 'array', description: 'NURBS-Gewichte, gleiche Form wie grid (Zahlen > 0, Standard 1). Gewicht 0,7071 an Eckpunkten macht exakte Kreisbögen.', items: { type: 'array', items: { type: 'number' } } },
        knots_u: { type: 'array', items: { type: 'number' }, description: 'Knotenvektor u (Länge Spalten + degree + 1, nicht fallend); fehlt = geklemmt gleichförmig' },
        knots_v: { type: 'array', items: { type: 'number' }, description: 'Knotenvektor v (Länge Zeilen + degree_v + 1)' },
        thickness: { type: 'number', minimum: 0, maximum: 5 },
        position: vec3,
        ...newCutsProps,
        name: { type: 'string', maxLength: 80 },
        material: freeformMaterial,
      },
      required: ['grid', 'position'],
    },
    mutates: true,
  },
  {
    name: 'add_wavy_wall',
    description: 'Wellen-/Lamellenwand von `from` [x,z] nach `to` [x,z], seitlich sinusförmig: `amplitude` (m), `wave_length` (m je Welle). `thickness` Standard 0,2, `y0` = Unterkante.',
    input_schema: {
      type: 'object',
      properties: {
        from: xz,
        to: xz,
        height: wallHeight,
        thickness: { type: 'number', minimum: 0.05, maximum: 5 },
        amplitude: { type: 'number', minimum: 0.01, maximum: 20 },
        wave_length: { type: 'number', minimum: 0.2, maximum: 100 },
        y0: { type: 'number' },
        name: { type: 'string', maxLength: 80 },
        material: freeformMaterial,
      },
      required: ['from', 'to', 'height', 'amplitude', 'wave_length'],
    },
    mutates: true,
  },
  {
    name: 'add_nurbs_shape',
    description: `Exakt runde Grundform als NURBS-Fläche (rationale Kreise, kein Vieleck): kugel, kuppel, zylinder, kegel, torus, kapsel. \`position\` = Mitte der Unterseite. \`radius\` (Torus: bis zur Rohrmitte), \`radius_z\` für ovale Formen, \`height\` (Zylinder/Kegel/Kapsel; Kugel/Kuppel: Höhe der Wölbung), \`tube_radius\` (Torus), \`top_radius\` (Kegelstumpf), \`thickness\` (Schale), \`cuts\` (Löcher wie bei update_freeform). Ovale Wanne: kuppel mit radius 1, radius_z 0.6, height 0.5, thickness 0.05, danach update_entity rotation 180° um x. Danach mit update_freeform (grid/weights) frei verformbar.`,
    input_schema: {
      type: 'object',
      properties: {
        ...quietProp,
        shape: { enum: ['kugel', 'kuppel', 'zylinder', 'kegel', 'torus', 'kapsel'] },
        radius: { type: 'number', minimum: 0.05, maximum: 100 },
        radius_z: { type: 'number', minimum: 0.05, maximum: 100 },
        height: { type: 'number', minimum: 0.05, maximum: 200 },
        tube_radius: { type: 'number', minimum: 0.01, maximum: 100 },
        top_radius: { type: 'number', minimum: 0, maximum: 100 },
        thickness: { type: 'number', minimum: 0, maximum: 5 },
        position: vec3,
        ...newCutsProps,
        name: { type: 'string', maxLength: 80 },
        material: freeformMaterial,
      },
      required: ['shape', 'radius', 'position'],
    },
    mutates: true,
  },
  {
    name: 'get_freeform',
    description: 'Liest die genauen Parameter einer Freiform (Objekt- oder Gruppen-id): lokaler state und bei Flächen zusätzlich die NURBS-Daten in Blender-Weltkoordinaten (Kontrollpunkte mit Gewicht, Ordnung, Knoten, ob Blender die Knotenart exakt kennt). Gilt für alle Arten (Wand, Drehkörper, Fläche, Extrusion, runder Quader, Rohr, Übergang). Zum Nachbauen in Blender (z. B. per Blender-MCP) oder vor einer Änderung mit update_freeform.',
    input_schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] },
    mutates: false,
  },
  {
    name: 'update_freeform',
    description:
      'Ändert eine Freiform nachträglich (jedes Objekt der Freiform-Werkzeuge, auch add_extrude/add_rounded_box/add_tube/add_loft). `id` = Objekt- oder Gruppen-id. `changes` = nur die Felder, die sich ändern. Schnitte (Türen, Fenster, Loch in Decke/Platte, z. B. Treppenöffnung: cuts mit box): `add_cuts` HÄNGT an die vorhandenen an (empfohlen), `changes.cuts` ERSETZT alle. Schnitt = {"shape":"box","pos":[x,y,z],"size":[Breite,Höhe,Tiefe],"rotY":0}; shape box|cylinder|sphere, pos = Mitte in m relativ zum Fußpunkt der Freiform (mit `cuts_in_world: true` in Weltkoordinaten), size in m (Zylinder: [Durchmesser, Höhe, Durchmesser]). Flächen-\`thickness\` wächst gegen die Vorderseiten-Normale (bei Platten nach unten). Beispiele: add_cuts [{"shape":"box","pos":[1,1.5,0],"size":[1.2,1.2,1]}]; changes {"height":4}. Lage/Farbe/Name: update_entity.',
    input_schema: {
      type: 'object',
      properties: {
        id: { type: 'string' },
        changes: {
          type: 'object',
          description: 'Nur geänderte Felder. Wand: path, height, heightEnd, thickness, y0, closedPath, wave. Drehkörper: profile, sweepDeg, startDeg, ellipse. Fläche: grid, degree, degreeV, weights, knotsU, knotsV, thickness. Extrusion: outline, holes, height, y0, bevel. Runder Quader: size, radius. Rohr: path, radius, radiusEnd, inner, closed, smooth, sides. Übergang: sections, smooth, caps, sides. Alle: cuts.',
          properties: {
            path: { type: 'array', maxItems: FREEFORM_LIMITS.maxPoints, items: { anyOf: [outlinePoint, vec3] }, description: 'Wand: {p:[x,z], bulge?}; Rohr: [x,y,z]' },
            height: { type: 'number' },
            heightEnd: { type: 'number' },
            thickness: { type: 'number' },
            y0: { type: 'number' },
            closedPath: { type: 'boolean' },
            wave: { type: 'object', properties: { amplitude: { type: 'number' }, length: { type: 'number' } }, required: ['amplitude', 'length'] },
            profile: { type: 'array', maxItems: FREEFORM_LIMITS.maxPoints, items: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 }, description: '[radius, y]' },
            sweepDeg: { type: 'number' },
            startDeg: { type: 'number' },
            ellipse: { type: 'number' },
            grid: { type: 'array', maxItems: FREEFORM_LIMITS.maxGrid, items: { type: 'array', items: vec3 }, description: 'Zeilen × Spalten aus [x,y,z]' },
            degree: { type: 'integer', minimum: 1, maximum: 3 },
            degreeV: { type: 'integer', minimum: 1, maximum: 3 },
            weights: { type: 'array', items: { type: 'array', items: { type: 'number' } } },
            knotsU: { type: 'array', items: { type: 'number' } },
            knotsV: { type: 'array', items: { type: 'number' } },
            outline: { type: 'array', maxItems: FREEFORM_LIMITS.maxPoints, items: outlinePoint },
            holes: { type: 'array', maxItems: FREEFORM_LIMITS.maxHoles, items: { type: 'array', items: outlinePoint } },
            bevel: { type: 'number' },
            size: { ...vec3, description: '[Breite, Höhe, Tiefe]' },
            radius: { type: 'number' },
            radiusEnd: { type: 'number' },
            inner: { type: 'number' },
            closed: { type: 'boolean' },
            smooth: { type: 'boolean' },
            caps: { type: 'boolean' },
            sides: { type: 'integer' },
            sections: { type: 'array', maxItems: FREEFORM_LIMITS.maxSections, items: { type: 'object' }, description: 'ERSETZT alle; Format wie add_loft' },
            cuts: { type: 'array', maxItems: FREEFORM_LIMITS.maxCuts, items: cutSchema, description: 'ERSETZT alle; hinzufügen: add_cuts' },
          },
        },
        add_cuts: { type: 'array', minItems: 1, maxItems: FREEFORM_LIMITS.maxCuts, items: cutSchema, description: 'kommen zu den vorhandenen hinzu' },
        cuts_in_world: { type: 'boolean', description: 'true = pos in Weltkoordinaten' },
      },
      required: ['id'],
    },
    mutates: true,
  },
];
