# Kamerafahrten und Video

Kamerafahrten gehören zur Welt (`extensions['cloudparty.tours']`) und reisen mit der Weltdatei. Vertrag: `shared/tour.ts`.

## Bedienen

Baumodus, nichts ausgewählt, Abschnitt „Kamerafahrten“ rechts:

1. „Neue Fahrt“ anlegen, Ansicht einstellen, „Station hier setzen“, wiederholen. Oder eine Vorlage nehmen: „Rundflug“ (Bogen um die Bauten), „Alle Räume“ (je Raum des Bauplans eine Einstellung).
2. „Ändern“ an einer Station: Fahrzeit, Haltezeit, Bildwinkel, Schnitt, Reihenfolge, „Aktuelle Ansicht übernehmen“. Klick auf die Station zeigt ihre Ansicht.
3. „Prüfen“ meldet Fahrten durch Wände, enge Stellen, verstellten Blick und zu schnelle Schwenks und zeigt Vorschaubilder.
4. „Als Video speichern“ lädt die Datei herunter. Der Tab muss so lange offen bleiben. Das Video nutzt die eingestellte Grafikstufe; für das beste Bild vorher „Hoch“ oder höher wählen, das Rechnen dauert dann nur länger.

Die KI hat dafür `tour_get`, `tour_set`, `tour_template`, `tour_check` und `tour_export` (auch über Claude Desktop).

## Aufbau

- `shared/tour.ts`: Stationen, Bahn (kubische Hermite-Kurve je Einstellung, `soft` oder `tight`), Tempo-Prüfung. Zieht das Blickziel dicht an der Kamera vorbei, dreht der Blick stattdessen gleichmäßig.
- `src/tour/probe.ts`: Strahlentests gegen die gebauten Objekte. `templates.ts`: freie Standpunkte je Raum.
- `src/tour/render.ts`: Bild für Bild rendern. `video.ts`: Kodieren mit WebCodecs und `mediabunny` (erst beim Export geladen); H.264 als MP4, sonst VP9/AV1/VP8 als WebM.
- `src/core/clock.ts`: Beim Export steht `gameClock` und geht je Bild einen festen Schritt weiter. Was sich bewegt, liest deshalb `gameClock.now()` statt `performance.now()`. Skripte folgen über `src/scripting/runtime/stepTimers.ts`.

## Grenzen

- Ton kommt nur von Klang-Objekten (`docs/klang.md`). Eingebettete Webseiten, YouTube und Namensschilder liegen als HTML über der Szene und fehlen im Video.
- Video-Texturen und Skripte, die selbst `Date.now()` lesen, laufen in Echtzeit statt im Bildtakt.
- Änderungen an Fahrten haben kein Strg+Z.
