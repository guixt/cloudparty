/** Vorlagen für neue Programme. */
import gutshausRaw from './gutshaus.js?raw';
import { PROGRAM_EXAMPLE } from '../docs';

export interface Sample {
  id: string;
  name: string;
  text: string;
  source: string;
}
export const SAMPLES: Sample[] = [
  { id: 'leer', name: 'Leeres Programm', text: 'Ein paar Zeilen zum Anfangen.', source: "// Orte sind [x, z] in Metern, 0/0 ist der Ursprung des Programms\nconst anzahl = param('anzahl', 6, { min: 1, max: 20 });\naround(anzahl, 5, () => tree('laub', [0, 0]));\nbench([0, 0]);\n" },
  { id: 'landhaus', name: 'Landhaus', text: 'Zwei Geschosse, zehn Räume, eingerichtet, mit Garten.', source: `${PROGRAM_EXAMPLE}\n` },
  {
    id: 'bungalow', name: 'Bungalow', text: 'Flachdach, große Fenster, Terrasse mit Pergola.',
    source: `const farbe = param('fassade', '#d9d2c4');
house({ name: 'Bungalow', roof: 'flach', facade: farbe, trim: false, frames: '#2b2f33', levels: [
  { height: 2.8, rooms: [
      { name: 'Wohnzimmer', rect: [-9, -4, -1, 4], windows: 'gross' },
      { name: 'Küche', rect: [-1, 0, 4, 4] },
      { name: 'Flur', rect: [-1, -1.8, 9, 0] },
      { name: 'Bad', rect: [-1, -4, 2.5, -1.8] },
      { name: 'Büro', rect: [2.5, -4, 9, -1.8] },
      { name: 'Schlafzimmer', rect: [4, 0, 9, 4] },
      { name: 'Terrasse', open: true, roof: true, rect: [-9, 4, -1, 8] }],
    doors: [['Flur', 'aussen'], ['Wohnzimmer', 'Terrasse'], ['Wohnzimmer', 'Flur', { kind: 'offen' }], ['Küche', 'Wohnzimmer', { kind: 'offen' }], ['Bad', 'Flur'], ['Büro', 'Flur'], ['Schlafzimmer', 'Flur']] }] });
flowerbed(blob(2, 0.2, 40, [6, 8]));
scatter(10, 2, { circle: [0, 0, 24] }, () => tree(['rund', 'birke', 'zypresse']));
`,
  },
  {
    id: 'park', name: 'Kleiner Park', text: 'Rundweg mit Spaziergängern, Teich, Spielplatz und Karussell.',
    source: `const baeume = param('bäume', 30, { min: 0, max: 80 });
const gaeste = param('spaziergänger', 8, { min: 0, max: 24 });
const runde = path(circle(17, 10), 2.4, { closed: true });
path([[0, 17], [0, 30]], 2.4);
plaza(4, [0, 0]);
fountain([0, 0], { size: 3 });
pond([-9, 3], [7, 5]);
carousel([9, 2]);
group('Spielplatz', { at: [1, -10] }, () => { swing([-3, 0], 0, { children: true }); slide([2, 0]); sandbox([5, 2]); });
around(8, 19.2, () => bench([0, 0], 0, { people: int(0, 2) }), { inward: true });
around(8, 19, () => lamp([0, 0], { style: 'klassisch' }), { start: 22.5 });
walkers(gaeste, runde, { children: 0.3 });
birds(5, [0, 11, 0], 12);
scatter(baeume, 1.9, { circle: [0, 0, 32] }, () => tree(['laub', 'bluete', 'rund', 'birke']));
scatter(30, 0.8, { circle: [0, 0, 30] }, () => bush([0, 0], { flowers: pick(['#e58fa8', '#ffffff', '#f2c14e']) }));
`,
  },
  {
    id: 'gutshaus', name: 'Gutshaus mit Garten', text: 'Drei Geschosse, 27 Räume, Pool, Teich, Spielplatz und Kamerafahrt; rund 5.000 Objekte.',
    source: gutshausRaw,
  },
];
