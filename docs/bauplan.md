# Bauplan (Geschosse, Räume, Linien)

Der Bauplan beschreibt ein Gebäude als Daten: Geschosse, Räume (Zonen), Linien und Deckenöffnungen. Er baut selbst nichts, sondern ist das gemeinsame Bezugssystem für die KI-Werkzeuge, die Anzeige im Baumodus und den Blender-Export.

## Daten

Vertrag: `shared/site.ts` (`SiteSpec`, Grenzen in `SITE_LIMITS`). Gespeichert unter `world.extensions['cloudparty.site']`, gelesen und geschrieben nur über `src/site/core/api.ts` (`getSite`, `saveSite`, Ereignis `site.changed`). Meter, Weltkoordinaten, Grundriss = [x, z].

- **levels**: `floorY` = Oberkante des fertigen Fußbodens, `height` = lichte Höhe.
- **zones**: Umriss der Wandinnenseite, Geschoss, freie Nutzung (`use`), Türen (`doors`), die frei bleiben müssen.
- **windows** (je Zone): Mitte, Breite, Brüstungshöhe (`sill`), Höhe. Fenster aus `add_wall`, `add_curved_wall` und `fill_bricks` erkennt `src/site/core/windows.ts` bei jedem Lesen selbst (`siteWithWindows`); eingetragen werden nur andere. Gespeichert wird immer über `getSite`/`saveSite`, sonst landen erkannte Fenster in den Daten.
- **lines**: Achsen und Wege, auch mit Bögen (`bulge`). `array`, `add_curved_wall`, `add_railing` und andere nehmen sie über `path_name`.
- **openings**: Löcher im Boden der genannten Geschosse.
- **conventions**: freie Vereinbarungen, z. B. Namenspräfixe.

`normalizeSite` verwirft Unbrauchbares still; `site_set` vergleicht vorher und nachher und nennt Ablehnungen mit Grund.

## Werkzeuge

| Werkzeug | Zweck |
|---|---|
| `site_get` | Plan ganz oder je Geschoss/Zone lesen |
| `site_set` | Teiländerung nach id, `remove` löscht |
| `place` | Teil in einer Zone setzen: `at: [u, v]` ab der Ecke mit kleinstem x/z oder an einer Wand |
| `layout` | Zone nach Vorlage, Rezept oder Bibliotheks-Baustein möblieren |
| `check_zone` | Überschneidungen, Überstand, freie Fläche, Durchgang ab den Türen, verdeckte Fenster |

Vor Fenstern steht nichts Hohes: `layout` prüft jedes Bauteil über 1,2 m, `place` warnt, `check_zone` meldet. Pflanzen, Stehlampen und Glas sind erlaubt. Niedrige Möbel weichen aus, wenn anderswo Platz ist; Spiegel und Fliesenspiegel entfallen vor einem Fenster.

Vorlagen liegen als reine Funktionen in `src/site/templates/`.

## Anzeige

Baumodus → Welt-Einstellungen → „Bauplan“ (`src/site/ui/`): Grundriss ein- und ausblenden, Geschoss wählen, Namen, Höhen und Nutzung ändern, löschen. Umrisse, Linien und Öffnungen ändert nur die KI. Das Overlay ist nicht anklickbar und erscheint weder in `look` noch im Export.

## Grenzen

- Kein Strg+Z und keine Live-Übertragung im Mehrspieler (gilt für alle Extensions); der Plan reist mit der Weltdatei.
- Wird eine Wand nachträglich verschoben oder ein Fenster von Hand zugebaut, bleibt die gemerkte Öffnung am alten Ort.
- Der Bauplan folgt Änderungen an Wänden nicht von selbst.
