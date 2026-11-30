<!-- Automatisch erzeugt mit `npm run skill` – nicht von Hand ändern. -->
# Playbook (mitgelieferte Tipps)

# Playbook: mitgelieferte Tipps (nur lesbar)
# Format je Eintrag: „## Titel“, „tags: a, b“, „kind: tip|fehler|rezept“, danach der Text.

## Blender-Achsen: Babylon zu Blender
tags: blender, export, achsen
kind: tip
Der Export spiegelt X nach glTF. In Blender wird aus Cloudparty-Koordinaten (x, y, z) der Punkt (−x, −z, y): Blender-Z ist oben, Cloudparty-Y ist oben. Wer Positionen aus Blender übernimmt, rechnet entsprechend zurück.

## Blender-Export: Was fehlt und wie er läuft
tags: blender, export, glb
kind: tip
Export über Insel-Menü, Diese Insel, Export nach Blender (.glb oder .glb + Skript, auch nur Auswahl). Nicht dabei: Spiegel, Wasser, Partikel, Wetter, Skripte, Logik, Physik, Licht. Knoten tragen cp_id, cp_name und cp_group; Gruppen werden Eltern-Knoten mit dem Gruppennamen.

## Blender-Skript ausführen
tags: blender, skript, export
kind: tip
Das Skript …-blender.py in Blender unter Scripting öffnen und mit Alt+P starten; die .glb muss daneben liegen. Es legt Collections je Gruppe, Sonne, Nishita-Himmel, Insel und Kamera an. In Blender selbst wurde es nie ausgeführt, also Fehler melden statt raten.

## Freiform: Art wählen
tags: freiform, kurven, wand
kind: tip
Freiform speichert nur einen kleinen Parametersatz. Arten: sweep (Wand entlang Pfad), lathe (Drehkörper, z. B. Wanne, Vase), patch (Kontrollpunkt-Fläche). Für Rundungen nie viele Boxen stapeln, sondern add_curved_wall, add_lathe, add_surface oder add_wavy_wall nutzen.

## Freiform: Bogenwand mit bulge
tags: freiform, bulge, wand
kind: rezept
Geschwungene Wand: add_curved_wall mit Pfadpunkten, an jedem Punkt ist bulge die Pfeilhöhe des Bogens zum nächsten Punkt in Metern (positiv = Bogen nach links in Laufrichtung). Türen und Fenster als Öffnungen angeben; sie werden Schnitte und sind mit fit_to_opening nutzbar.

## Freiform: Wanne und Sitzgrube als lathe
tags: freiform, lathe, wanne
kind: rezept
Profil als Punkte [Radius, y] von unten nach oben; ein Punkt mit Radius 0 schließt den Deckel. Mit ellipse (z/x-Verhältnis) wird die Form oval. sweepDeg unter 360 gibt Ausschnitte. Nachträglich ändern geht mit update_freeform statt Neubau.

## Freiform: Grenzen
tags: freiform, limits, fehler
kind: fehler
Grenzen: höchstens 200 Punkte, Gitter 16 × 16, 256 Segmente, 8 Schnitte, 200 m, 60000 Vertices. Der Server klemmt und prüft jeden State. Bei gekrümmten Formen ist die Hülle für Überschneidungen grob; Meldungen kommen erst ab 0,15 m Tiefe.

## Öffnungen speichern Welt-Maße
tags: öffnungen, add_wall, wand
kind: tip
add_wall und fill_bricks speichern jede Öffnung (Tür, Fenster) mit Name, Mitte, Größe und Vorderseite. Die Liste steht im Ergebnis und in get_bounds. Öffnungen sind at (Abstand vom Wandanfang), width, height und sill (Höhe der Unterkante, 0 = Tür).

## fit_to_opening statt Rechnen
tags: öffnungen, fit_to_opening, fenster
kind: rezept
Scheibe oder Tafel in ein Fenster: zuerst Quader oder Medien-Tafel anlegen, dann fit_to_opening mit id, wall und opening (Nummer ab 1 oder Name). Größe, Lage und Drehung berechnet das Werkzeug. Danach verify prüft den Sitz. Nicht von Hand rechnen.

## fit_to_opening: Blickrichtung face
tags: öffnungen, fit_to_opening, tafel
kind: tip
face (north, south, east, west) ist die Richtung, in die die Vorderseite zeigt, also die Seite, von der man das Bild sieht. Tafeln zeigen Inhalt nur vorn (lokale +Z), die Rückseite ist leer. north = kleineres z, south = größeres z, west = kleineres x, east = größeres x.

## Tafeln ausrichten
tags: tafel, medien, vorderseite
kind: fehler
Tafeln erscheinen leer oder spiegelverkehrt, wenn man auf die Rückseite schaut. Mit face_toward ([x, z] oder [x, y, z]) bei add_entity oder update_entity dreht sich die Vorderseite zum Punkt; get_world nennt vorderseite und vorderseite_zur_inselmitte.

## Pläne für große Vorhaben
tags: plan, knoten, aufträge
kind: tip
Große Bauten in einen Plan aus Knoten teilen (Fundament, Wände, Dach …). Maße, Farben und Positionen in die Notizen der Knoten schreiben, damit spätere Knoten sie finden. Jeder Knoten ist ein eigener Auftrag und muss in die Ausgabegrenze passen; zu große Knoten mit plan_add_node teilen.

## Plan-Knoten: Kennungen und Reihenfolge
tags: plan, plan_add_node, key
kind: tip
plan_add_node kennt ein optionales key (z. B. n08); after löst echte id, key und Titelnummer auf, bei Fehlern nennt die Meldung die vorhandenen Knoten. plan_get zeigt die aktuelle Gruppen-id eines Ergebnisses auch nach Umgruppierung. Alle ausführen arbeitet in Abhängigkeitsreihenfolge.

## Modelle: Sparmodus
tags: modell, kosten, plan
kind: tip
Der Sparmodus plant und prüft mit Sonnet und führt mit Haiku aus; das Modell gilt je Auftrag. Ein starkes Modell plant, ein günstiges setzt um: Rezepte (Werkzeugfolgen mit Parametern) sind dafür gedacht, weil das günstige Modell sie nur ausfüllen muss.

## Limits der KI pro Auftrag
tags: limits, aufträge, objekte
kind: tip
Je Auftrag gibt es Grenzen für Runden, Werkzeugaufrufe, neue Objekte (mit Rückfrage), Teile je Aufruf, Screenshots und Koordinaten. Die aktuellen Werte stehen im Prompt (getRunLimits) und können der Nutzer ändern; bei Grenzen die Arbeit auf mehrere Aufträge oder Plan-Knoten teilen, nicht dieselbe Aktion wiederholen.

## Sammelwerkzeuge sparen Aufrufe
tags: limits, add_wall, array
kind: tip
Viele Teile in einem Aufruf: add_wall (Wand mit Öffnungen), array (Kreis, Linie, Raster), clone_group (Gruppe kopieren, drehen, spiegeln), fill_bricks, bricks_profile. Das spart Werkzeugaufrufe und Ausgabe-Tokens und vermeidet abgeschnittene Antworten.

## Ausgabe abgeschnitten
tags: limits, tokens, fehler
kind: fehler
Wird eine Antwort abgeschnitten, in kleineren Schritten weitermachen statt dasselbe noch einmal zu senden. Notizen kurz halten. Der Nutzer kann die Ausgabegrenze in den KI-Einstellungen erhöhen.

## Klemmbaustein-Maße
tags: klemmbausteine, maße, noppen
kind: tip
1 Noppe = 0,25 m; Stein 0,3 m hoch, Platte und Fliese 0,1 m. Stein 2×4, 2×2, 1×2; Platte 4×8, 2×4; Fliese 2×2. Koordinaten bei add_bricks sind Raster-Koordinaten in Noppen mit Auto-Stapeln; Größe und Art stehen im Zustand (w, d, kind).

## Klemmbausteine: Drehung und Schrägen
tags: klemmbausteine, rot, schräge
kind: tip
add_bricks dreht mit rot 0/90/180/270. Schrägen und Bögen fallen bei 0 nach +z, bei 90 nach +x, bei 180 nach −z, bei 270 nach −x. studs: false blendet Noppen für verdeckte Lagen aus. Arten: bogen, schraeg_um, viertel, bogenlauf, rundplatte, kuppel.

## Klemmbausteine: Wände und Böden
tags: klemmbausteine, fill_bricks, wand
kind: rezept
fill_bricks mauert Wände mit Türen und Fenstern sowie Böden aus großen Platten (bis 16 × 16 Noppen) mit versetzten Fugen, bis 200 Steine je Aufruf. Öffnungen kommen mit Welt-Koordinaten zurück. Für Karosserie und Dachlinie bricks_profile mit Segmenten und edge_before/edge_after (slope oder curve).

## Klemmbausteine: Räder und Leistung
tags: klemmbausteine, räder, leistung
kind: tip
Räder (Achse längs x, Durchmesser 2–8 Noppen) sind starre Bauteile und drehen sich nicht. Steine gleicher Gestalt teilen sich ein Master-Mesh; im Spielmodus werden vollständig umbaute feste Quader-Steine nicht gezeichnet, im Baumodus ist alles sichtbar.

## Gruppen-ids und Namen als Ziel
tags: gruppen, ziele, ids
kind: tip
Viele Werkzeuge akzeptieren Gruppen-ids (grp_…) und eindeutige Objekt- oder Gruppennamen. Mehrdeutige Namen werden mit den ersten ids gemeldet. Bei Werkzeugen ohne Gruppenunterstützung nennt die Fehlermeldung eine Mitglieds-id. get_world fasst Gruppen ab 3 Teilen zusammen; group und name_contains filtern.

## Überschneidungen prüfen
tags: überschneidung, check_overlaps, verify
kind: tip
Nach bauenden Werkzeugen meldet das Ergebnis „ACHTUNG – Überschneidungen“ mit Tiefe und Achse. Nicht gemeldet werden Berührungen unter 6 cm, Wandecken, Paare derselben Gruppe sowie Zonen, Lichter und Startpunkte. check_overlaps prüft Welt, Objekt oder Gruppe. Absichtliche Durchdringungen bleiben möglich.

## Maße vor dem Stapeln abfragen
tags: get_bounds, surface_height_at, stapeln
kind: tip
Vor dem Stapeln oder Anlehnen get_bounds (Maße, Mitte, Öffnungen) und surface_height_at (Höhe der Fläche) abfragen und place_relative nutzen, statt Positionen zu schätzen. Zusammengesetzte Bausteine (Bank, Baum) haben keine verlässlichen Maße.

## Bilder und Texturen
tags: bilder, textur, tafel
kind: tip
search_images ist nur mit eingeschalteter Bildsuche erlaubt (Standard aus) und zählt gegen das Limit je Auftrag. use_image zeigt ein Bild auf einer Tafel, use_texture belegt Objekt oder Gruppe (Grundfarbe und Muster entfallen). Fotos kacheln nicht nahtlos; bei hoher Wiederholung nach „seamless texture“ suchen.

## Prompt-Datei: Backticks maskieren
tags: prompt, template, fehler
kind: fehler
In src/ai/core/prompt.ts sind Prompt-Texte Template-Literale. Ein unmaskierter Backtick beendet den String und bricht den Build. Anführungen als „…“ schreiben oder den Backtick mit Backslash maskieren; Grenzen im Prompt immer aus getRunLimits, nie als feste Zahlen.

## Neues KI-Werkzeug: Reihenfolge
tags: werkzeug, registry, fehler
kind: fehler
Neuer Name in die Union AiToolName und ans Ende von TOOL_ORDER (die Reihenfolge hängt am Prompt-Cache), Schema in die Gruppen-Datei unter shared/aiTools, Handler in src/ai/core, Hinweis im Prompt, Test. registry.test.ts hält einen Hash von AI_TOOLS fest und muss bewusst angepasst werden.
