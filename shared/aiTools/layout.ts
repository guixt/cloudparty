/** KI-Werkzeuge (Schemas): Platzieren und Möblieren nach Bauplan. Handler: src/ai/core/layoutTools.ts, Vorlagen: src/site/templates. */
import type { AiToolDefinition } from './types';
import { color, material, quietProp, vec3 } from './schemaParts';

export const layoutToolDefs: AiToolDefinition[] = [
  {
    name: 'place',
    description:
      'Setzt EIN Objekt nach dem Bauplan (site_get) auf den Fußboden eines Raums, ohne dass du Weltkoordinaten oder Höhen rechnest. Was: genau eines von `ref` (Baustein wie bei add_entity), `source` (id, Gruppen-id oder Name von etwas Vorhandenem, wird kopiert) oder `library` (id oder Name eines Bibliotheks-Bausteins). Wo: `zone` und entweder `at` = [u, v] in Metern ab der Ecke der Zone mit kleinstem x und z (Mitte der Grundfläche; ohne `at` Raummitte) oder `wall` = north (kleinstes z) | south | west (kleinstes x) | east: steht mit dem Rücken an der Wand und schaut in den Raum, `offset` = Meter entlang der Wand ab ihrem Ende mit kleinerem x bzw. z bis zur Mitte des Objekts (Standard Wandmitte), `gap` = Abstand zur Wand. Ohne `zone`, nur mit `level`, ist `at` = Welt-[x, z]. `lift` = Höhe der Unterkante über dem Fußboden (Bilder, Hängeschränke). `rotation_degrees` dreht zusätzlich um die Senkrechte (Vorderseite ist +z; bei `source` werden einzelne Objekte und layout-Möbel dafür ausgerichtet, andere Gruppen behalten ihre jetzige Drehung). Warnt, wenn etwas aus dem Raum ragt eine Tür blockiert oder ein Fenster verdeckt.',
    input_schema: {
      type: 'object',
      properties: {
        ref: { type: 'string' },
        source: { type: 'string', description: 'Vorhandenes Objekt oder Gruppe (id oder Name); wird kopiert' },
        library: { type: 'string', description: 'id oder Name aus library_list' },
        level: { type: 'string', description: 'Geschoss (id oder Name); nur nötig ohne zone' },
        zone: { type: 'string', description: 'Raum (id oder Name)' },
        at: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 },
        wall: { enum: ['north', 'south', 'east', 'west'] },
        offset: { type: 'number', minimum: 0, maximum: 400 },
        gap: { type: 'number', minimum: 0, maximum: 20 },
        lift: { type: 'number', minimum: 0, maximum: 60 },
        rotation_degrees: { type: 'number', minimum: -360, maximum: 360 },
        scale: { description: 'Faktor oder [x, y, z] (bei Gruppen nur ein Faktor)', anyOf: [{ type: 'number' }, vec3] },
        material,
        name: { type: 'string', maxLength: 80 },
        ...quietProp,
      },
    },
    mutates: true,
  },
  {
    name: 'layout',
    description:
      'Möbliert einen Raum des Bauplans mit einem Aufruf: kollisionsfrei (auch zu Vorhandenem), Türen samt Schwenkbereich und Laufwege frei, vor Fenstern nichts Hohes, jedes Möbel eine Gruppe. `zone` = id oder Name, `template` = hotelzimmer | bad | wohnzimmer | kueche | buero | restaurant | schlafzimmer | kinderzimmer | esszimmer | flur | ankleide | bibliothek | hauswirtschaft | fitness | musikzimmer | heimkino | garage | terrasse; `recipe:<Name>` führt ein Rezept aus (Parameter, soweit das Rezept sie hat: width, depth, height, x, z = Raummitte, floor_y); `library:<id oder Name>` setzt einen Bibliotheks-Baustein in die Raummitte. `seed` = anderer Startwert, andere Anordnung (gleicher Wert = gleiches Ergebnis). `replace` = true entfernt vorher die Möbel früherer layout-Aufrufe dieses Raums (nicht die aus Rezepten). `options`: style (hell | natur | dunkel | farbig), accent (Farbe), light (Deckenlicht), beds (double | twin | single), bath (shower | tub), max (höchstens so viele Tische bzw. Arbeitsplätze). Was nicht passt, wird weggelassen und genannt.',
    input_schema: {
      type: 'object',
      properties: {
        zone: { type: 'string' },
        template: { type: 'string', maxLength: 120 },
        seed: { type: 'integer', minimum: 0, maximum: 1000000 },
        replace: { type: 'boolean' },
        options: {
          type: 'object',
          properties: {
            style: { enum: ['hell', 'natur', 'dunkel', 'farbig'] },
            accent: color,
            light: { type: 'boolean' },
            beds: { enum: ['double', 'twin', 'single'] },
            bath: { enum: ['shower', 'tub'] },
            max: { type: 'integer', minimum: 1, maximum: 60 },
          },
        },
        ...quietProp,
      },
      required: ['zone', 'template'],
    },
    mutates: true,
  },
];
