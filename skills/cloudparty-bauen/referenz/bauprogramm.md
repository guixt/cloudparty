<!-- Automatisch erzeugt mit `npm run skill` – nicht von Hand ändern. -->
# Bauprogramme: alle Funktionen

Bezugssystem: Meter, y nach oben, Winkel in Grad. Orte sind [x, z] (auf dem Boden) oder [x, y, z]; bei box, cyl, cone, rbox und den Freiformen ist das die Mitte der UNTERSEITE, bei ball und ring die Mitte. rotY 0 blickt nach +z, 90 nach +x. Möbel, Personen und Häuser zeigen mit der Vorderseite nach +z.
Material: '#rrggbb' oder ein Objekt { color, roughness 0–1, metallic 0–1, clearcoat, alpha, emissive, emissiveIntensity, glass 0–1, pattern: karo|streifen|rauschen|ziegel|holz|wellen, patternColor, uvScale } bzw. { preset: metall|chrom|gold|glas|holz|stein|neon … , color }.
Letzter Parameter o (freiwillig) bei Formen: { rotY, rot: [x, y, z], solid: false (kein Hindernis), physics: 'dynamic', mass, script: 'Objekt-Skript', state, particles }.
Reines JavaScript (const, for, Funktionen, Listen, Math). Zufall nur über rnd, pick … (gleicher Startwert = gleiches Ergebnis); kein Netz, keine Uhr. Eigene Hilfsfunktionen für alles, was öfter vorkommt.

## Haus
Ein ganzes Haus aus Räumen. Räume sind Rechtecke [x0, z0, x1, z1] auf den Wandachsen, stoßen aneinander und überlappen nicht. Wände, Decken, Fenster, Dach, Treppen, Türen, Möbel und Bauplan entstehen daraus.
- house({ name, at?, rotY?, levels, base?, roof?, roofColor?, pitch?, facade?, plinth?, trim?, shutters?, frames?, door?, wall?, style?, accent?, furnish?, curtains?, chimney? }): roof: sattel, walm, pult, flach (nicht rechteckiges Obergeschoss → flach). base = Höhe des Erdgeschossbodens (0.3). shutters = Farbe der Klappläden. style: hell, natur, dunkel, farbig. Ergebnis h: h.size, h.room('Bad') → { center, rect, floorY, height }, h.in('Bad', () => { … }) baut im Raum (Ursprung Raummitte auf dem Boden).
- levels: [{ name, height?, rooms, doors, stairs?, facade? }]: Geschosse von unten nach oben; height = lichte Höhe (2.7).
- rooms: [{ name, use?, rect, open?, roof?, windows?, wall?, floor?, furnish?, accent?, beds?, bath?, curtains? }]: use: wohnzimmer, küche, esszimmer, schlafzimmer, kinderzimmer, bad, flur, büro, ankleide, bibliothek, hauswirtschaft, fitness, musikzimmer, heimkino, garage, terrasse, restaurant, hotelzimmer oder 'leer'. Fehlt use, zählt der Name. open: true = Terrasse/Balkon ohne Wände (im Obergeschoss mit Geländer), roof: true = Pergola darüber. windows: 'auto', 'keine', 'gross', Anzahl oder [{ side: vorn|hinten|links|rechts, at: 0–1, width, sill, height }]. floor: eiche, nussbaum, fliesen, stein, teppich, beton, holzdeck oder Material. beds: double|twin|single, bath: tub|shower.
- doors: [['Raum', 'Raum' | 'aussen', { kind?, side?, at?, width?, height? }]]: kind: tuer (innen), offen (Durchgang), doppel, glas (Schiebetür, Standard zur Terrasse), haustuer (öffnet per Klick), tor (Garage). Jeder Raum braucht eine Tür.
- stairs: { room, kind?, width?, at?, rotY? }: Treppe ins nächste Geschoss; kind gerade (ca. 1 × 5,2 m) oder podest (ca. 2 × 3,8 m). Ohne at sucht das Haus den Platz. Darüber muss ein Raum (Galerie, Flur) liegen.
- furniture(name, [x, z], rotY?, { color?, style?, width?, depth?, height?, seats? }?): Einzelnes Möbelstück, Ursprung Mitte am Boden: bett, einzelbett, kinderbett, etagenbett, nachttisch, kleiderschrank, kleiderregal, kommode, schminktisch, hocker, bettbank, sofa, sessel, couchtisch, beistelltisch, tvboard, regal, stehlampe, deckenlampe, pflanze, teppich, runderteppich, bild, stuhl, buerostuhl, tisch, bistrotisch, schreibtisch, barhocker, aktenschrank, kuechenzeile, kuecheninsel, theke, wc, waschtisch, dusche, badewanne, waschmaschine, garderobe, konsole, schuhschrank, kamin, fluegel, lautsprecher, spielzeugregal, spielzelt, laufband, hantelbank, werkbank, fahrrad, gartenstuhl, gartentisch, loungesofa, sonnenliege, pflanzkasten, grill.

## Garten, Park, Stadt
- tree(art?, [x, z], { height?, color? }?): art: laub, rund, nadel, zypresse, palme, bluete, birke, weide oder eine Liste zum Auswählen.
- bush([x, z], { size?, color?, flowers? }?): Busch, flowers = Blütenfarbe.
- hedge([[x, z], …], { height?, width?, closed? }?): Hecke entlang einer Linie.
- flowerbed(umriss, { colors?, density?, border?, tulips? }?): Beet; Umriss z. B. blob(2, 0.2, 40, [x, z]) oder rect(…).
- rock([x, z], size?, color?): Findling.
- path([[x, z], …], breite?, { material?, edge?, closed?, smooth? }?): Weg mit Kanten; belegt seine Fläche (scatter hält Abstand); liefert die geglättete Linie.
- plaza(radius, [x, z], { material?, edge? }?): Runder Platz.
- pond([x, z], [breite, tiefe], { lilies?, reeds?, stones?, color? }?): Teich mit Ufer.
- fountain([x, z], { size? }?): Springbrunnen.
- bridge([x, z], [x, z], { width?, rise? }?): Bogenbrücke mit Geländer.
- lamp([x, z], { height?, light?, style? }?): Laterne, style modern oder klassisch; light: true = echtes Licht (sparsam).
- bench([x, z], rotY?, { people?, length? }?): Parkbank, people = Sitzende.
- bin([x, z]): Papierkorb.
- fence([[x, z], …], { height?, closed?, style? }?): Zaun, style latten oder pfosten.
- parasol([x, z], { color?, chairs?, people? }?): Tisch mit Schirm.
- swing([x, z], rotY?, { seats?, children? }?): Schaukel, schwingt.
- slide([x, z], rotY?, { height?, color? }?): Rutsche.
- seesaw([x, z], rotY?, { children? }?): Wippe, bewegt sich.
- sandbox([x, z], size?): Sandkasten.
- carousel([x, z], { size?, seats?, seconds? }?): Karussell, dreht sich.
- ferrisWheel([x, z], rotY?, { size?, cabins?, seconds? }?): Riesenrad, dreht sich.
- pavilion([x, z], { size?, color?, sides? }?): Pavillon.
- car([x, z], rotY?, { color? }?): Auto; fahrend mit move({ path, speed }, () => car([0, 0])).
- boat([x, z], rotY?, { sail?, rocking? }?): Boot, schaukelt.
- balloon([x, y, z], { size?, drift? }?): Heißluftballon, treibt.
- birds(anzahl, [x, y, z], radius, { speed? }?): Kreisende Vögel.
- person([x, z], rotY?, { pose?, shirt?, skirt?, height? }?): pose: steht, geht, sitzt, winkt, tanzt.
- child([x, z], rotY?, { pose? }?): Kind.
- walkers(anzahl, [[x, z], …], { side?, speed?, children? }?): Spaziergänger, die eine geschlossene Runde gehen; auch auf der Linie eines path.
- walk(route, { speed?, start?, side? }, () => { … }): Bewegt etwas Eigenes entlang einer Runde.
- cottage([x, z], rotY?, { width?, depth?, floors?, color?, roof? }?): Einfaches Haus als Kulisse (nicht begehbar).
- tower([x, z], rotY?, { width?, depth?, height?, round?, color?, glass? }?): Hochhaus als Kulisse.

## Formen
Erster Parameter ist immer ein sprechender deutscher Name.
- box(name, ort, [breite, höhe, tiefe], material, o?): Quader.
- cyl(name, ort, durchmesser, höhe, material, o?): Zylinder.
- cone(name, ort, durchmesser, höhe, material, o?): Kegel.
- ball(name, mitte, größe | [x, y, z], material, o?): Kugel oder Ellipsoid.
- ring(name, mitte, durchmesser, material, { thick }?): Liegender Ring.
- rbox(name, ort, [b, h, t], radius, material, o?): Quader mit runden Kanten.
- stick(name, [x, y, z], [x, y, z], durchmesser, material): Runder Stab zwischen zwei Punkten.
- beam(name, [x, y, z], [x, y, z], dicke | [b, h], material): Balken zwischen zwei Punkten.
- tube(name, [[x, y, z], …], radius, material, { closed?, straight?, radiusEnd? }?): Rohr entlang einer Kurve.
- strip(name, [[x, z], …], { width, height, y?, closed? }, material): Band oder Mauer entlang einer Linie.
- extrude(name, ort, umriss, höhe, material, { bevel?, holes?, rot? }?): Umriss hochziehen; rot: [-90, 0, 0] stellt ihn auf (Umriss-z wird Höhe).
- lathe(name, ort, [[radius, y], …], material, { sweep?, segments? }?): Drehkörper: Vase, Kuppel, Säule.
- loft(name, ort, [{ at: [x, y, z], shape: 'circle'|'rect', size }], material): Übergang zwischen Querschnitten.
- surface(name, ort, [[[x, y, z], …], …], material, { thickness? }?): Geschwungene Fläche durch ein Punktraster (Segel, Dach).
- freeform(name, ort, form, material): Beliebige Freiform-Parameter.
- model(name, ort, "https://…glb", { scale? }?): glTF-Modell.
- prefab(art, name, ort, { state? }?): Vorhandener Baustein der Palette.
- light([x, y, z], { color?, intensity?, range? }?): Punktlicht (sparsam, höchstens etwa 12).
- water(name, ort, [breite, tiefe], { round?, color?, depth?, waves? }?): Wasserfläche.
- text(name, [x, y, z], 'Text', { size: [b, h]?, stand? }?): Schild, Vorderseite +z.
- image(name, [x, y, z], 'https://…', { size? }?): Bildtafel.
- sound(name, [x, y, z], 'https://…', { volume?, range? }?): Klang an einem Ort.
- spawn([x, z], rotY?): Startpunkt der Besucher.

## Aufbau, Verteilen, Bewegung
- param(name, standard, { min?, max?, step?, options?, label? }?): Stellschraube, die der Nutzer später mit einem Regler ändert. Typ aus dem Standard: Zahl, true/false, Farbe, Text oder options.
- group(name, { at?, rotY?, scale? }?, () => { … }): Fasst Teile zur Gruppe zusammen; innen gilt das Bezugssystem der Gruppe.
- at([x, z], rotY?, () => { … }): Verschiebt und dreht das Bezugssystem, ohne Gruppe.
- move({ axis?, angle?, spin?, slide?, period?, phase?, path?, speed?, pivot? }, () => { … }): Alles darin bewegt sich: spin (Grad je Sekunde) dreht um axis (ohne Angabe die Hochachse), angle + period schwingt, slide + period pendelt, path + speed läuft eine Runde.
- times(n, (i, t) => { … }): Wiederholt; t läuft 0…1.
- around(n, radius, (i, grad) => { … }, { start?, sweep?, inward? }?): Im Kreis; +z zeigt nach außen.
- grid(nx, nz, dx, dz, (i, k) => { … }): Raster um die Mitte.
- along(linie, abstand, (i) => { … }, { side?, rotY?, closed? }?): Entlang einer Linie; +z = Laufrichtung, side = Abstand nach rechts.
- scatter(n, abstand, { circle: [x, z, r] } | { rect } | { polygon }, (i, [x, z]) => { … }, o?): Streut auf freie Plätze. Bauteile, Wege und Häuser belegen ihre Fläche; deshalb zuletzt streuen.
- reserve({ circle: [x, z, r] } | { line, width } | { polygon }): Hält eine Fläche frei.
- isFree(x, z, r?): Ist dort Platz?
- curve([[x, z], …], { closed? }?): Rundet eine Linie.
- circle(r, n?, [x, z]?): Kreislinie als Punkte.
- blob(r, unruhe?, n?, [x, z]?): Unregelmäßiger Umriss.
- rect(breite, tiefe, [x, z]?): Rechteck als Punkte.
- polar(r, grad): Punkt [x, z] auf dem Kreis.
- offset(linie, abstand, geschlossen?): Parallele Linie.
- area(umriss): Flächeninhalt.
- bothSides((s) => { … }): Zweimal mit s = −1 und 1.
- rnd(von?, bis?): Zufallszahl.
- int(von, bis): Ganze Zufallszahl.
- chance(p): Mit Wahrscheinlichkeit p wahr.
- pick(liste): Zufälliger Eintrag.
- shuffle(liste): Gemischte Kopie.
- noise(x, z?): Weicher Zufall −1…1.
- mix(farbe, farbe, t): Mischt Farben.
- shade(farbe, −1…1): Dunkler oder heller.
- lerp(a, b, t): Zwischenwert.
- clamp(x, min, max): Begrenzen.
- sin(grad): Sinus in Grad.
- cos(grad): Kosinus in Grad.
- seed: Startwert des Zufalls (Zahl).
- log(…): Schreibt ins Protokoll (auch console.log).
- warn(text): Hinweis im Ergebnis.

## Umgebung und Kamerafahrt
- environment({ sky?, skyColor?, sun?, light?, warmth?, sea?, seaColor?, look?, weather?, grass? }): sky: clear, dusk, night, custom; sun: [Himmelsrichtung, Höhe]; light 0–10 (3); warmth in Kelvin; sea: clouds, water. Gilt für die ganze Welt.
- island({ radius?, depth?, seed? }): Größe der Insel (10–150 m). Neue Welt oder ausdrücklicher Wunsch; vorhandene Bauten müssen weiter daraufpassen.
- tour(name, [{ pos: [x, y, z], target: [x, y, z], seconds?, hold?, cut?, fov? }], { curve? }?): Kamerafahrt; curve soft (außen) oder tight (innen).

## Beispiel

```js
const zimmer = param('kinderzimmer', 2, { min: 1, max: 2 });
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
scatter(14, 2.2, { circle: [0, 0, 28] }, () => tree(['laub', 'birke', 'bluete']));
```
