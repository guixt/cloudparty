/** KI-Werkzeuge (Schemas): Kamerafahrten. Handler: src/ai/core/tourTools.ts, Datenmodell: shared/tour.ts. */
import { TOUR_CURVES, TOUR_LIMITS } from '../tour';
import type { AiToolDefinition } from './types';

const L = TOUR_LIMITS;
const vec3 = { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 };
const tour = { type: 'string', description: 'id oder Name der Fahrt' };
const stopFields = {
  pos: { ...vec3, description: 'Standpunkt der Kamera [x, y, z]; Augenhöhe = Fußboden + 1,6' },
  target: { ...vec3, description: 'Blickziel [x, y, z]' },
  yaw: { type: 'number', description: 'Statt target: Blickrichtung in Grad (0 = +Z, 90 = +X)' },
  pitch: { type: 'number', minimum: -89, maximum: 89, description: 'Zu yaw: Neigung in Grad (positiv = nach oben)' },
  fov: { type: 'number', minimum: L.fov.min, maximum: L.fov.max, description: `Bildwinkel, Standard ${L.fov.default}; Innenräume 70–85` },
  seconds: { type: 'number', minimum: L.seconds.min, maximum: L.seconds.max, description: 'Fahrzeit von der vorigen Station; fehlt sie, wird sie aus Weg und Schwenk berechnet' },
  hold: { type: 'number', minimum: L.hold.min, maximum: L.hold.max, description: 'Haltezeit an der Station (s)' },
  cut: { type: 'boolean', description: 'Schnitt: springt hierher, statt zu fahren (neue Einstellung)' },
  name: { type: 'string', maxLength: L.name },
};

export const tourToolDefs: AiToolDefinition[] = [
  {
    name: 'tour_get',
    description: 'Kamerafahrten lesen: ohne `tour` alle mit Länge, mit `tour` alle Stationen (Nummern ab 1) samt Ankunftszeit. Nennt auch den Stand eines Video-Exports.',
    input_schema: { type: 'object', properties: { tour } },
    mutates: false,
  },
  {
    name: 'tour_set',
    description:
      'Kamerafahrt anlegen oder ändern. Neu: `name` und `stops` (mindestens 2). Ändern: `tour` angeben und entweder `stops` (ersetzt alle) oder gezielt `change` (nur genannte Felder einer Station), `insert` (neue Station nach Nummer `after`, 0 = an den Anfang) und `remove_stops`; alle Nummern beziehen sich auf den Stand vor dem Aufruf. `curve`: soft = runde Bögen (außen), tight = kein Überschwingen (innen, durch Türen). `delete: true` löscht die Fahrt. Danach mit tour_check prüfen.',
    input_schema: {
      type: 'object',
      properties: {
        tour,
        name: { type: 'string', maxLength: L.name },
        curve: { enum: TOUR_CURVES },
        speed: { type: 'number', minimum: 0.2, maximum: 10, description: 'Tempo in m/s für Stationen ohne seconds (Standard 1,5; innen 1, Flug außen 4)' },
        stops: { type: 'array', maxItems: L.stops, items: { type: 'object', properties: stopFields, required: ['pos'] } },
        change: { type: 'array', maxItems: L.stops, items: { type: 'object', properties: { stop: { type: 'integer', minimum: 1 }, ...stopFields }, required: ['stop'] } },
        insert: { type: 'array', maxItems: L.stops, items: { type: 'object', properties: { after: { type: 'integer', minimum: 0 }, ...stopFields }, required: ['after', 'pos'] } },
        remove_stops: { type: 'array', maxItems: L.stops, items: { type: 'integer', minimum: 1 } },
        delete: { type: 'boolean' },
      },
    },
    mutates: true,
  },
  {
    name: 'tour_template',
    description:
      'Erzeugt eine fertige Kamerafahrt. kind orbit: Bogen um `target` (Objekt-id, Gruppe oder Punkt), einstellbar mit radius, height, start_degrees (Standort der Kamera, 0 = +Z, 90 = +X), sweep_degrees (360 = ganz herum), seconds. kind rooms: je Raum des Bauplans eine ruhige Einstellung mit Schnitt dazwischen, Standpunkte frei von Möbeln (`zones` wählt Räume und Reihenfolge). Mit `append_to` an eine vorhandene Fahrt anhängen (mit Schnitt).',
    input_schema: {
      type: 'object',
      properties: {
        kind: { enum: ['orbit', 'rooms'] },
        name: { type: 'string', maxLength: L.name },
        append_to: tour,
        target: { description: 'Objekt-id, Gruppen-id oder [x, y, z]', anyOf: [{ type: 'string' }, vec3] },
        radius: { type: 'number', minimum: 1, maximum: 200 },
        height: { type: 'number', minimum: -50, maximum: 150, description: 'Kamerahöhe über der Mitte des Ziels' },
        start_degrees: { type: 'number', minimum: -360, maximum: 360 },
        sweep_degrees: { type: 'number', minimum: -720, maximum: 720 },
        seconds: { type: 'number', minimum: 2, maximum: 120 },
        fov: stopFields.fov,
        zones: { type: 'array', items: { type: 'string' }, minItems: 1, maxItems: 40, description: 'ids der Räume' },
      },
      required: ['kind'],
    },
    mutates: true,
  },
  {
    name: 'tour_check',
    description:
      'Prüft eine Kamerafahrt: fährt sie durch Objekte, zu nah vorbei, ist der Blick verstellt, schwenkt oder fährt sie zu schnell? Dazu ein Bogen mit Vorschaubildern entlang der Fahrt (Zeit und Station im Bild; zählt als ein Screenshot). Sieh ihn an, bessere mit tour_set nach und prüfe erneut, bis Bildausschnitt und Weg stimmen. `images: 0` prüft nur rechnerisch; `from`/`to` (Sekunden) zeigen einen Ausschnitt genauer.',
    input_schema: {
      type: 'object',
      properties: { tour, images: { type: 'integer', minimum: 0, maximum: 12, description: 'Zahl der Vorschaubilder, Standard 9' }, from: { type: 'number', minimum: 0 }, to: { type: 'number', minimum: 0 } },
      required: ['tour'],
    },
    mutates: false,
  },
  {
    name: 'tour_export',
    description: 'Startet den Video-Export einer Kamerafahrt (MP4, je nach Browser WebM) als Download beim Nutzer. Läuft im Hintergrund weiter und sperrt solange die App; Stand mit tour_get. Nur auf Wunsch des Nutzers.',
    input_schema: {
      type: 'object',
      properties: {
        tour,
        width: { type: 'integer', minimum: 160, maximum: 3840, description: 'Standard 1920' },
        height: { type: 'integer', minimum: 160, maximum: 3840, description: 'Standard 1080' },
        fps: { type: 'integer', minimum: 10, maximum: 60, description: 'Bilder pro Sekunde, Standard 30' },
      },
      required: ['tour'],
    },
    mutates: false,
  },
];
