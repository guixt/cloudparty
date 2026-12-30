// Gut Lindenhof: großes Haus mit 25 Räumen auf drei Geschossen, Garage und Garten
const fassade = param('fassade', '#e6d9bf', { label: 'Fassade' });
const laeden = param('fensterläden', '#5d7a6e', { label: 'Fensterläden' });
const dach = param('dach', 'walm', { options: ['walm', 'sattel', 'flach'], label: 'Dachform' });
const stil = param('einrichtung', 'natur', { options: ['natur', 'hell', 'dunkel', 'farbig'], label: 'Einrichtung' });
const baeume = param('bäume', 34, { min: 0, max: 80, label: 'Bäume' });
const gaeste = param('gäste', 6, { min: 0, max: 20, label: 'Spaziergänger' });
island({ radius: 52 });
environment({ sky: 'clear', sun: [35, 42], light: 3, warmth: 5200 });

const h = house({ name: 'Gutshaus', at: [0, -6], roof: dach, roofColor: '#8a4b3a', pitch: 28, facade: fassade, shutters: laeden, style: stil, accent: '#8fa88a', levels: [
  { name: 'Erdgeschoss', height: 3, rooms: [
      { name: 'Eingangshalle', use: 'flur', rect: [-3, 0, 3, 7], floor: 'stein' },
      { name: 'Salon', use: 'wohnzimmer', rect: [-12, 0, -3, 7], windows: 'gross' },
      { name: 'Esszimmer', rect: [-12, -7, -5, 0] },
      { name: 'Küche', rect: [-5, -7, 1, 0], floor: 'fliesen' },
      { name: 'Hauswirtschaft', rect: [1, -7, 5, -3] },
      { name: 'Gäste-WC', use: 'bad', rect: [1, -3, 5, 0] },
      { name: 'Bibliothek', rect: [3, 0, 8, 7] },
      { name: 'Arbeitszimmer', rect: [8, 0, 12, 7] },
      { name: 'Musikzimmer', rect: [5, -7, 12, 0] },
      { name: 'Vorbau', use: 'terrasse', open: true, rect: [-3, 7, 3, 9.4], furnish: false },
      { name: 'Terrasse', open: true, roof: true, rect: [-12, -12, 1, -7] }],
    doors: [['Eingangshalle', 'Vorbau', { kind: 'haustuer' }], ['Salon', 'Eingangshalle', { kind: 'doppel' }], ['Esszimmer', 'Salon', { kind: 'offen' }], ['Küche', 'Eingangshalle'], ['Küche', 'Esszimmer', { kind: 'offen' }],
      ['Hauswirtschaft', 'Küche'], ['Gäste-WC', 'Eingangshalle'], ['Bibliothek', 'Eingangshalle', { kind: 'doppel' }], ['Arbeitszimmer', 'Bibliothek'], ['Musikzimmer', 'Bibliothek'], ['Esszimmer', 'Terrasse'], ['Küche', 'Terrasse']],
    stairs: { room: 'Eingangshalle', kind: 'podest' } },
  { name: 'Obergeschoss', height: 2.8, rooms: [
      { name: 'Galerie', use: 'flur', rect: [-3, 0, 3, 7] },
      { name: 'Flur', rect: [-6, -2, 12, 0] },
      { name: 'Elternschlafzimmer', rect: [-12, 0, -3, 7], windows: 'gross' },
      { name: 'Ankleide', rect: [-12, -3.5, -6, 0] },
      { name: 'Elternbad', rect: [-12, -7, -6, -3.5], bath: 'tub' },
      { name: 'Kinderzimmer Mia', use: 'kinderzimmer', rect: [-6, -7, -1, -2], accent: '#d98fa6' },
      { name: 'Kinderbad', use: 'bad', rect: [-1, -7, 2, -2], bath: 'tub' },
      { name: 'Kinderzimmer Ben', use: 'kinderzimmer', rect: [2, -7, 7, -2], accent: '#5f8fc4' },
      { name: 'Fitnessraum', rect: [7, -7, 12, -2] },
      { name: 'Gästezimmer', use: 'schlafzimmer', rect: [3, 0, 8, 7] },
      { name: 'Wäschekammer', use: 'hauswirtschaft', rect: [8, 0, 12, 3.5] },
      { name: 'Gästebad', use: 'bad', rect: [8, 3.5, 12, 7] },
      { name: 'Balkon', open: true, rect: [-3, 7, 3, 9.4] }],
    doors: [['Galerie', 'Flur', { kind: 'offen' }], ['Galerie', 'Balkon'], ['Elternschlafzimmer', 'Galerie'], ['Ankleide', 'Elternschlafzimmer'], ['Elternbad', 'Ankleide'], ['Kinderzimmer Mia', 'Flur'], ['Kinderbad', 'Flur'],
      ['Kinderzimmer Ben', 'Flur'], ['Fitnessraum', 'Flur'], ['Gästezimmer', 'Galerie'], ['Wäschekammer', 'Flur'], ['Gästebad', 'Gästezimmer']],
    stairs: { room: 'Galerie', kind: 'podest' } },
  { name: 'Dachgeschoss', height: 2.6, rooms: [
      { name: 'Oberer Flur', use: 'flur', rect: [-3, -2, 3, 7] },
      { name: 'Heimkino', rect: [-12, 0, -3, 7], windows: 'keine' },
      { name: 'Atelier', use: 'büro', rect: [3, 0, 12, 7], windows: 'gross' },
      { name: 'Leselounge', use: 'bibliothek', rect: [-12, -7, -3, 0] },
      { name: 'Dachbad', use: 'bad', rect: [-3, -7, 3, -2] },
      { name: 'Einliegerzimmer', use: 'hotelzimmer', rect: [3, -7, 12, 0] }],
    doors: [['Heimkino', 'Oberer Flur'], ['Atelier', 'Oberer Flur', { kind: 'doppel' }], ['Leselounge', 'Oberer Flur'], ['Dachbad', 'Oberer Flur'], ['Einliegerzimmer', 'Oberer Flur']] }] });

house({ name: 'Garagenhaus', at: [22, -6], roof: dach === 'flach' ? 'flach' : 'walm', roofColor: '#8a4b3a', pitch: 28, facade: fassade, trim: false, chimney: false, levels: [{ height: 2.7, rooms: [{ name: 'Garage', rect: [-4, -4, 4, 4], windows: 1 }], doors: [['Garage', 'aussen', { kind: 'tor', side: 'vorn', width: 5 }]] }] });

// Vorplatz mit Brunnen, Zufahrt, Rosenbeete
plaza(7, [0, 12]);
fountain([0, 12], { size: 4 });
path([[0, 19], [0, 28], [-3, 38], [-2, 50]], 4);
path([[7, 12], [15, 11], [22, 5], [22, -1]], 4.5);
path([[0, 3.6], [0, 5]], 3);
car([20.5, 6.2], 40, { color: '#7d2f36' });
bothSides((s) => {
  hedge([[s * 3.2, 22], [s * 3.2, 28]], { height: 0.9 });
  flowerbed(rect(6, 1.6, [s * 7.5, 2.6]), { colors: ['#e58fa8', '#ffffff', '#c74f6a'] });
  lamp([s * 3, 19.5], { style: 'klassisch', light: true });
  lamp([s * 3, 30], { style: 'klassisch' });
  bench([s * 5.2, 12], -s * 90, { people: s > 0 ? 1 : 0 });
  tree('zypresse', [s * 13.6, 3]);
});
// Garten hinter dem Haus: Schwimmbad, Teich, Pavillon, Spielwiese
group('Schwimmbad', { at: [9, -25] }, () => {
  const rand = '#d9d2c3';
  const [b, t] = [11, 5];
  extrude('Beckenumrandung', [0, 0, 0], rect(b + 2.4, t + 2.4), 0.45, rand, { holes: [rect(b, t)], bevel: 0.05 });
  extrude('Beckenboden', [0, 0.02, 0], rect(b, t), 0.05, '#4fb3c4');
  water('Wasser', [0, 0.36, 0], [b, t], { color: '#8fe3e8', depth: 0, waves: 0.2 });
  times(4, (i) => at([-4.5 + i * 3, 4.7], 180, () => { rbox('Liege', [0, 0.22, 0], [0.75, 0.12, 1.9], 0.05, '#f2ede2'); beam('Lehne', [0, 0.35, -0.85], [0, 0.72, -1.15], [0.75, 0.08], '#f2ede2'); bothSides((s) => box('Fuß', [s * 0.3, 0], [0.06, 0.22, 1.5], '#8a6b4a')); }));
  parasol([7.6, 3.6], { color: '#d97b5a', chairs: 2 });
});
reserve({ circle: [9, -25, 9] });
pond([-22, -24], [11, 8], { lilies: 8, reeds: 14 });
pavilion([-9, -28], { size: 4.6 });
const runde = path([[-14, -15.5], [-29, -14], [-32, -26], [-22, -34], [-9, -35], [2, -31], [1, -19], [-6, -15.5]], 1.8, { closed: true });
walkers(gaeste, runde, { children: 0.3 });
group('Spielplatz', { at: [28, -24] }, () => { swing([-3, 0], 20, { children: true }); slide([2, 1], -30); sandbox([0, -5], 3); seesaw([4, -4], 40, { children: true }); });
reserve({ circle: [28, -25, 7] });
balloon([-20, 26, 18]);
birds(6, [0, 20, -10], 22);
spawn([0, 22], 180);
tour('Rundgang', [
  { pos: [-28, 17, 38], target: [0, 4, -4] }, { pos: [-9, 6, 27], target: [0, 3.5, -2], seconds: 7 }, { pos: [6, 2.6, 21], target: [0, 3.4, 0], seconds: 5 },
  { pos: [2.4, 2, -0.6], target: [-1.6, 1.5, -4.6], cut: true }, { pos: [1.6, 2, -2], target: [-1.8, 2.1, -4], seconds: 4 },
  { pos: [-4.8, 2, -5], target: [-9.5, 1, -1.5], cut: true }, { pos: [-5.2, 1.9, -3.4], target: [-10, 1, -2.4], seconds: 5 },
  { pos: [7.5, 2, -0.6], target: [4, 1.2, -5], cut: true }, { pos: [6.6, 2, -1.2], target: [3.6, 1.2, -4], seconds: 4 },
  { pos: [-3.7, 8.1, 0.3], target: [-9, 7, -4.5], cut: true }, { pos: [-4.6, 8, -0.2], target: [-9, 7, -4.8], seconds: 4 },
  { pos: [18, 6, -36], target: [0, 2, -16], cut: true }, { pos: [-6, 9, -44], target: [0, 3, -14], seconds: 7 }, { pos: [-34, 15, -34], target: [0, 4, -8], seconds: 7 }]);
scatter(baeume, 2.6, { circle: [0, 0, 48] }, () => tree(['laub', 'laub', 'rund', 'birke', 'bluete']));
scatter(26, 1, { circle: [0, 0, 46] }, () => bush([0, 0], { flowers: pick(['#e58fa8', '#ffffff', '#f2c14e', '#a58ad0']) }));
