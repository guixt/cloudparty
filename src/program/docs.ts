/** Beschreibung aller Funktionen eines Bauprogramms: Hilfe für die KI, Referenz und Vorschläge im Editor, Skill. */
import { FURNITURE_NAMES } from './runtime/pieces';

export interface FnDoc {
  name: string;
  /** Aufruf mit Parametern; `?` = freiwillig. */
  sig: string;
  text: string;
}
export interface DocSection {
  id: string;
  title: string;
  /** Allgemeines zum Abschnitt. */
  intro?: string;
  fns: FnDoc[];
}
const f = (sig: string, text: string): FnDoc => ({ name: /^[a-zA-Z]+/.exec(sig)![0], sig, text });

export const PROGRAM_BASICS = `Bezugssystem: Meter, y nach oben, Winkel in Grad. Orte sind [x, z] (auf dem Boden) oder [x, y, z]; bei box, cyl, cone, rbox und den Freiformen ist das die Mitte der UNTERSEITE, bei ball und ring die Mitte. rotY 0 blickt nach +z, 90 nach +x. Möbel, Personen und Häuser zeigen mit der Vorderseite nach +z.
Material: '#rrggbb' oder ein Objekt { color, roughness 0–1, metallic 0–1, clearcoat, alpha, emissive, emissiveIntensity, glass 0–1, pattern: karo|streifen|rauschen|ziegel|holz|wellen, patternColor, uvScale } bzw. { preset: metall|chrom|gold|glas|holz|stein|neon … , color }.
Letzter Parameter o (freiwillig) bei Formen: { rotY, rot: [x, y, z], solid: false (kein Hindernis), physics: 'dynamic', mass, script: 'Objekt-Skript', state, particles }.
Reines JavaScript (const, for, Funktionen, Listen, Math). Zufall nur über rnd, pick … (gleicher Startwert = gleiches Ergebnis); kein Netz, keine Uhr. Eigene Hilfsfunktionen für alles, was öfter vorkommt.`;

export const PROGRAM_DOCS: DocSection[] = [
  {
    id: 'haus',
    title: 'Haus',
    intro: 'Ein ganzes Haus aus Räumen. Räume sind Rechtecke [x0, z0, x1, z1] auf den Wandachsen, stoßen aneinander und überlappen nicht. Wände, Decken, Fenster, Dach, Treppen, Türen, Möbel und Bauplan entstehen daraus.',
    fns: [
      f('house({ name, at?, rotY?, levels, base?, roof?, roofColor?, pitch?, facade?, plinth?, trim?, shutters?, frames?, door?, wall?, style?, accent?, furnish?, curtains?, chimney? })', "roof: sattel, walm, pult, flach (nicht rechteckiges Obergeschoss → flach). base = Höhe des Erdgeschossbodens (0.3). shutters = Farbe der Klappläden. style: hell, natur, dunkel, farbig. Ergebnis h: h.size, h.room('Bad') → { center, rect, floorY, height }, h.in('Bad', () => { … }) baut im Raum (Ursprung Raummitte auf dem Boden)."),
      f('levels: [{ name, height?, rooms, doors, stairs?, facade? }]', 'Geschosse von unten nach oben; height = lichte Höhe (2.7).'),
      f("rooms: [{ name, use?, rect, open?, roof?, windows?, wall?, floor?, furnish?, accent?, beds?, bath?, curtains? }]", "use: wohnzimmer, küche, esszimmer, schlafzimmer, kinderzimmer, bad, flur, büro, ankleide, bibliothek, hauswirtschaft, fitness, musikzimmer, heimkino, garage, terrasse, restaurant, hotelzimmer oder 'leer'. Fehlt use, zählt der Name. open: true = Terrasse/Balkon ohne Wände (im Obergeschoss mit Geländer), roof: true = Pergola darüber. windows: 'auto', 'keine', 'gross', Anzahl oder [{ side: vorn|hinten|links|rechts, at: 0–1, width, sill, height }]. floor: eiche, nussbaum, fliesen, stein, teppich, beton, holzdeck oder Material. beds: double|twin|single, bath: tub|shower."),
      f("doors: [['Raum', 'Raum' | 'aussen', { kind?, side?, at?, width?, height? }]]", 'kind: tuer (innen), offen (Durchgang), doppel, glas (Schiebetür, Standard zur Terrasse), haustuer (öffnet per Klick), tor (Garage). Jeder Raum braucht eine Tür.'),
      f("stairs: { room, kind?, width?, at?, rotY? }", 'Treppe ins nächste Geschoss; kind gerade (ca. 1 × 5,2 m) oder podest (ca. 2 × 3,8 m). Ohne at sucht das Haus den Platz. Darüber muss ein Raum (Galerie, Flur) liegen.'),
      f(`furniture(name, [x, z], rotY?, { color?, style?, width?, depth?, height?, seats? }?)`, `Einzelnes Möbelstück, Ursprung Mitte am Boden: ${FURNITURE_NAMES.join(', ')}.`),
    ],
  },
  {
    id: 'aussen',
    title: 'Garten, Park, Stadt',
    fns: [
      f("tree(art?, [x, z], { height?, color? }?)", 'art: laub, rund, nadel, zypresse, palme, bluete, birke, weide oder eine Liste zum Auswählen.'),
      f('bush([x, z], { size?, color?, flowers? }?)', 'Busch, flowers = Blütenfarbe.'),
      f('hedge([[x, z], …], { height?, width?, closed? }?)', 'Hecke entlang einer Linie.'),
      f('flowerbed(umriss, { colors?, density?, border?, tulips? }?)', 'Beet; Umriss z. B. blob(2, 0.2, 40, [x, z]) oder rect(…).'),
      f('rock([x, z], size?, color?)', 'Findling.'),
      f('path([[x, z], …], breite?, { material?, edge?, closed?, smooth? }?)', 'Weg mit Kanten; belegt seine Fläche (scatter hält Abstand); liefert die geglättete Linie.'),
      f('plaza(radius, [x, z], { material?, edge? }?)', 'Runder Platz.'),
      f('pond([x, z], [breite, tiefe], { lilies?, reeds?, stones?, color? }?)', 'Teich mit Ufer.'),
      f('fountain([x, z], { size? }?)', 'Springbrunnen.'),
      f('bridge([x, z], [x, z], { width?, rise? }?)', 'Bogenbrücke mit Geländer.'),
      f("lamp([x, z], { height?, light?, style? }?)", "Laterne, style modern oder klassisch; light: true = echtes Licht (sparsam)."),
      f('bench([x, z], rotY?, { people?, length? }?)', 'Parkbank, people = Sitzende.'),
      f('bin([x, z])', 'Papierkorb.'),
      f("fence([[x, z], …], { height?, closed?, style? }?)", 'Zaun, style latten oder pfosten.'),
      f('parasol([x, z], { color?, chairs?, people? }?)', 'Tisch mit Schirm.'),
      f('swing([x, z], rotY?, { seats?, children? }?)', 'Schaukel, schwingt.'),
      f('slide([x, z], rotY?, { height?, color? }?)', 'Rutsche.'),
      f('seesaw([x, z], rotY?, { children? }?)', 'Wippe, bewegt sich.'),
      f('sandbox([x, z], size?)', 'Sandkasten.'),
      f('carousel([x, z], { size?, seats?, seconds? }?)', 'Karussell, dreht sich.'),
      f('ferrisWheel([x, z], rotY?, { size?, cabins?, seconds? }?)', 'Riesenrad, dreht sich.'),
      f('pavilion([x, z], { size?, color?, sides? }?)', 'Pavillon.'),
      f('car([x, z], rotY?, { color? }?)', 'Auto; fahrend mit move({ path, speed }, () => car([0, 0])).'),
      f('boat([x, z], rotY?, { sail?, rocking? }?)', 'Boot, schaukelt.'),
      f('balloon([x, y, z], { size?, drift? }?)', 'Heißluftballon, treibt.'),
      f('birds(anzahl, [x, y, z], radius, { speed? }?)', 'Kreisende Vögel.'),
      f("person([x, z], rotY?, { pose?, shirt?, skirt?, height? }?)", 'pose: steht, geht, sitzt, winkt, tanzt.'),
      f('child([x, z], rotY?, { pose? }?)', 'Kind.'),
      f('walkers(anzahl, [[x, z], …], { side?, speed?, children? }?)', 'Spaziergänger, die eine geschlossene Runde gehen; auch auf der Linie eines path.'),
      f('walk(route, { speed?, start?, side? }, () => { … })', 'Bewegt etwas Eigenes entlang einer Runde.'),
      f('cottage([x, z], rotY?, { width?, depth?, floors?, color?, roof? }?)', 'Einfaches Haus als Kulisse (nicht begehbar).'),
      f('tower([x, z], rotY?, { width?, depth?, height?, round?, color?, glass? }?)', 'Hochhaus als Kulisse.'),
    ],
  },
  {
    id: 'formen',
    title: 'Formen',
    intro: 'Erster Parameter ist immer ein sprechender deutscher Name.',
    fns: [
      f("box(name, ort, [breite, höhe, tiefe], material, o?)", 'Quader.'),
      f('cyl(name, ort, durchmesser, höhe, material, o?)', 'Zylinder.'),
      f('cone(name, ort, durchmesser, höhe, material, o?)', 'Kegel.'),
      f('ball(name, mitte, größe | [x, y, z], material, o?)', 'Kugel oder Ellipsoid.'),
      f('ring(name, mitte, durchmesser, material, { thick }?)', 'Liegender Ring.'),
      f('rbox(name, ort, [b, h, t], radius, material, o?)', 'Quader mit runden Kanten.'),
      f('stick(name, [x, y, z], [x, y, z], durchmesser, material)', 'Runder Stab zwischen zwei Punkten.'),
      f('beam(name, [x, y, z], [x, y, z], dicke | [b, h], material)', 'Balken zwischen zwei Punkten.'),
      f('tube(name, [[x, y, z], …], radius, material, { closed?, straight?, radiusEnd? }?)', 'Rohr entlang einer Kurve.'),
      f('strip(name, [[x, z], …], { width, height, y?, closed? }, material)', 'Band oder Mauer entlang einer Linie.'),
      f('extrude(name, ort, umriss, höhe, material, { bevel?, holes?, rot? }?)', 'Umriss hochziehen; rot: [-90, 0, 0] stellt ihn auf (Umriss-z wird Höhe).'),
      f('lathe(name, ort, [[radius, y], …], material, { sweep?, segments? }?)', 'Drehkörper: Vase, Kuppel, Säule.'),
      f("loft(name, ort, [{ at: [x, y, z], shape: 'circle'|'rect', size }], material)", 'Übergang zwischen Querschnitten.'),
      f('surface(name, ort, [[[x, y, z], …], …], material, { thickness? }?)', 'Geschwungene Fläche durch ein Punktraster (Segel, Dach).'),
      f('freeform(name, ort, form, material)', 'Beliebige Freiform-Parameter.'),
      f('model(name, ort, "https://…glb", { scale? }?)', 'glTF-Modell.'),
      f('prefab(art, name, ort, { state? }?)', 'Vorhandener Baustein der Palette.'),
      f('light([x, y, z], { color?, intensity?, range? }?)', 'Punktlicht (sparsam, höchstens etwa 12).'),
      f('water(name, ort, [breite, tiefe], { round?, color?, depth?, waves? }?)', 'Wasserfläche.'),
      f("text(name, [x, y, z], 'Text', { size: [b, h]?, stand? }?)", 'Schild, Vorderseite +z.'),
      f("image(name, [x, y, z], 'https://…', { size? }?)", 'Bildtafel.'),
      f("sound(name, [x, y, z], 'https://…', { volume?, range? }?)", 'Klang an einem Ort.'),
      f('spawn([x, z], rotY?)', 'Startpunkt der Besucher.'),
    ],
  },
  {
    id: 'aufbau',
    title: 'Aufbau, Verteilen, Bewegung',
    fns: [
      f("param(name, standard, { min?, max?, step?, options?, label? }?)", 'Stellschraube, die der Nutzer später mit einem Regler ändert. Typ aus dem Standard: Zahl, true/false, Farbe, Text oder options.'),
      f('group(name, { at?, rotY?, scale? }?, () => { … })', 'Fasst Teile zur Gruppe zusammen; innen gilt das Bezugssystem der Gruppe.'),
      f('at([x, z], rotY?, () => { … })', 'Verschiebt und dreht das Bezugssystem, ohne Gruppe.'),
      f('move({ axis?, angle?, spin?, slide?, period?, phase?, path?, speed?, pivot? }, () => { … })', 'Alles darin bewegt sich: spin (Grad je Sekunde) dreht um axis (ohne Angabe die Hochachse), angle + period schwingt, slide + period pendelt, path + speed läuft eine Runde.'),
      f('times(n, (i, t) => { … })', 'Wiederholt; t läuft 0…1.'),
      f('around(n, radius, (i, grad) => { … }, { start?, sweep?, inward? }?)', 'Im Kreis; +z zeigt nach außen.'),
      f('grid(nx, nz, dx, dz, (i, k) => { … })', 'Raster um die Mitte.'),
      f('along(linie, abstand, (i) => { … }, { side?, rotY?, closed? }?)', 'Entlang einer Linie; +z = Laufrichtung, side = Abstand nach rechts.'),
      f('scatter(n, abstand, { circle: [x, z, r] } | { rect } | { polygon }, (i, [x, z]) => { … }, o?)', 'Streut auf freie Plätze. Bauteile, Wege und Häuser belegen ihre Fläche; deshalb zuletzt streuen.'),
      f('reserve({ circle: [x, z, r] } | { line, width } | { polygon })', 'Hält eine Fläche frei.'),
      f('isFree(x, z, r?)', 'Ist dort Platz?'),
      f('curve([[x, z], …], { closed? }?)', 'Rundet eine Linie.'),
      f('circle(r, n?, [x, z]?)', 'Kreislinie als Punkte.'),
      f('blob(r, unruhe?, n?, [x, z]?)', 'Unregelmäßiger Umriss.'),
      f('rect(breite, tiefe, [x, z]?)', 'Rechteck als Punkte.'),
      f('polar(r, grad)', 'Punkt [x, z] auf dem Kreis.'),
      f('offset(linie, abstand, geschlossen?)', 'Parallele Linie.'),
      f('area(umriss)', 'Flächeninhalt.'),
      f('bothSides((s) => { … })', 'Zweimal mit s = −1 und 1.'),
      f('rnd(von?, bis?)', 'Zufallszahl.'),
      f('int(von, bis)', 'Ganze Zufallszahl.'),
      f('chance(p)', 'Mit Wahrscheinlichkeit p wahr.'),
      f('pick(liste)', 'Zufälliger Eintrag.'),
      f('shuffle(liste)', 'Gemischte Kopie.'),
      f('noise(x, z?)', 'Weicher Zufall −1…1.'),
      f('mix(farbe, farbe, t)', 'Mischt Farben.'),
      f('shade(farbe, −1…1)', 'Dunkler oder heller.'),
      f('lerp(a, b, t)', 'Zwischenwert.'),
      f('clamp(x, min, max)', 'Begrenzen.'),
      f('sin(grad)', 'Sinus in Grad.'),
      f('cos(grad)', 'Kosinus in Grad.'),
      f('seed', 'Startwert des Zufalls (Zahl).'),
      f('log(…)', 'Schreibt ins Protokoll (auch console.log).'),
      f('warn(text)', 'Hinweis im Ergebnis.'),
    ],
  },
  {
    id: 'welt',
    title: 'Umgebung und Kamerafahrt',
    fns: [
      f("environment({ sky?, skyColor?, sun?, light?, warmth?, sea?, seaColor?, look?, weather?, grass? })", "sky: clear, dusk, night, custom; sun: [Himmelsrichtung, Höhe]; light 0–10 (3); warmth in Kelvin; sea: clouds, water. Gilt für die ganze Welt."),
      f('island({ radius?, depth?, seed? })', 'Größe der Insel (10–150 m). Neue Welt oder ausdrücklicher Wunsch; vorhandene Bauten müssen weiter daraufpassen.'),
      f("tour(name, [{ pos: [x, y, z], target: [x, y, z], seconds?, hold?, cut?, fov? }], { curve? }?)", 'Kamerafahrt; curve soft (außen) oder tight (innen).'),
    ],
  },
];
/** Namen, die nicht selbst aufgerufen werden, sondern Teile von house beschreiben. */
export const DOC_FIELDS = ['levels', 'rooms', 'doors', 'stairs'];

export const PROGRAM_EXAMPLE = `const zimmer = param('kinderzimmer', 2, { min: 1, max: 2 });
const farbe = param('fassade', '#e3d6bf');
house({ name: 'Landhaus', at: [0, 0], roof: 'walm', facade: farbe, shutters: '#5f7a72', style: 'natur', levels: [
  { name: 'Erdgeschoss', height: 2.9, rooms: [
      { name: 'Wohnzimmer', rect: [-8, -1, -1.5, 5], windows: 'gross' },
      { name: 'Küche', rect: [-8, -5, -1.5, -1] },
      { name: 'Diele', use: 'flur', rect: [-1.5, -5, 2.5, 5] },
      { name: 'Arbeitszimmer', rect: [2.5, 0, 7, 5] },
      { name: 'Gäste-WC', use: 'bad', rect: [2.5, -2.5, 7, 0] },
      { name: 'Hauswirtschaft', rect: [2.5, -5, 7, -2.5] },
      { name: 'Terrasse', open: true, roof: true, rect: [-8, -9, -1.5, -5] }],
    doors: [['Diele', 'aussen', { side: 'vorn' }], ['Wohnzimmer', 'Diele', { kind: 'doppel' }], ['Küche', 'Wohnzimmer', { kind: 'offen' }],
      ['Küche', 'Terrasse'], ['Arbeitszimmer', 'Diele'], ['Gäste-WC', 'Diele'], ['Hauswirtschaft', 'Diele']],
    stairs: { room: 'Diele', kind: 'podest' } },
  { name: 'Obergeschoss', rooms: [
      { name: 'Schlafzimmer', rect: [-8, -1, -1.5, 5] },
      { name: 'Bad', rect: [-8, -5, -1.5, -1], bath: 'tub' },
      { name: 'Galerie', use: 'flur', rect: [-1.5, -5, 2.5, 5] },
      ...(zimmer === 2 ? [{ name: 'Kinderzimmer 1', rect: [2.5, 0, 7, 5] }, { name: 'Kinderzimmer 2', rect: [2.5, -5, 7, 0] }] : [{ name: 'Kinderzimmer 1', rect: [2.5, -5, 7, 5] }])],
    doors: [['Schlafzimmer', 'Galerie'], ['Bad', 'Galerie'], ['Kinderzimmer 1', 'Galerie'], ...(zimmer === 2 ? [['Kinderzimmer 2', 'Galerie']] : [])] }] });
path([[0.5, 7], [1, 12], [0, 20]], 1.8);
hedge([[-12, 18], [-2.5, 18]]);
scatter(14, 2.2, { circle: [0, 0, 28] }, () => tree(['laub', 'birke', 'bluete']));`;

/** Abschnitt als Text (für die KI). */
export function docsText(id?: string): string {
  const list = id ? PROGRAM_DOCS.filter((s) => s.id === id) : PROGRAM_DOCS;
  return list.map((s) => `## ${s.title}\n${s.intro ? `${s.intro}\n` : ''}${s.fns.map((d) => `- ${d.sig}: ${d.text}`).join('\n')}`).join('\n\n');
}
