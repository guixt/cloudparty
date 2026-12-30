# Bauprogramme

Ein Bauprogramm beschreibt ein ganzes Projekt (Haus mit vielen Zimmern, Park, Siedlung) in einem kurzen JavaScript-Text. Die App führt ihn aus, baut alles auf einmal und merkt sich, welche Objekte daraus entstanden sind. Ändert man eine Zahl, ersetzt ein Neulauf nur, was anders wird.

## Bedienen
- Baumodus › **Programme**: Vorlage wählen oder die KI bitten. „Einstellungen“ zeigt die Regler (`param`), Lage und Zufall, „Programm“ den Quelltext, „Funktionen“ die Referenz mit Suche. Strg+Eingabe baut.
- Ein Bau ist ein Undo-Schritt. „Prüfen“ rechnet nur und zeigt Fehler (mit Zeile) und Hinweise.
- Von Hand geänderte oder gelöschte Teile bleiben beim Neulauf, wie sie sind; das Häkchen „auch von Hand geänderte Teile ersetzen“ baut sie neu.
- Löschen mit allen Objekten oder nur das Programm; dann bleiben gewöhnliche Objekte stehen.

## Für die KI
`program_run` (neu, `edits`, `params`, `seed`, `at`, `rotY`, `dry`, `overwrite`), `program_get` (Liste, Quelltext, `help`), `program_remove`. Die Funktionen stehen in `src/program/docs.ts`; daraus entstehen Hilfe, Editor-Vorschläge und `referenz/bauprogramm.md` im Skill.

## Aufbau
- `shared/program.ts` – Datenmodell (`extensions['cloudparty.programs']`), Grenzen, Objekt-ids `p_<programm>_<schlüssel>`.
- `src/program/runtime/` – läuft im Worker ohne Netz, Uhr und DOM: `builder` (Bezugssysteme, Gruppen, Bewegung), `basics` (Formen, Verteilen), `parts` (Garten, Park), `pieces` (Möbel), `house`, `api` (Namen, die ein Programm sieht), `run`.
- `src/program/execute.ts` – startet den Worker mit Zeitgrenze.
- `src/program/apply.ts` – vergleicht das Ergebnis mit der Welt und wendet nur Unterschiede an. „Von Hand geändert“ heißt: `meta.by` ist nicht mehr das Programm, und der Inhalt weicht vom gemerkten Hash ab.
- `src/program/ui/` – Fenster, Regler, Vorlagen.
- Neue Funktion: in `runtime/` schreiben, in `api.ts` aufnehmen, in `docs.ts` beschreiben (Test `docs.test.ts`), `npm run skill`.

Gleicher Quelltext, gleiche Werte und gleicher Startwert ergeben immer dasselbe. Schlüssel der Objekte hängen an Name und Reihenfolge; wer mitten in eine Schleife etwas Zufälliges einfügt, verschiebt spätere Zufallszahlen.

## Grenzen
- Die Liste der Programme wird im Mehrspieler nicht live übertragen (wie alle Welt-Erweiterungen), die Objekte schon.
- Häuser bestehen aus rechteckigen Räumen; runde Räume baut man mit Freiformen dazu.

# Bewegungen nach Blender
Menü › Diese Insel › Export nach Blender › „Bewegungen als Animation mitnehmen“: Die Welt läuft Bild für Bild weiter, die Lagen aller bewegten Objekte werden Schlüsselbilder in der `.glb` (`src/world/export/animation.ts`). Das gilt für `motion`, Skripte und Physik (Physik nur im Spielmodus). Mit dem Blender-Skript kommen Bildrate, Zeitbereich und jede Kamerafahrt als bewegte Kamera dazu. Nicht dabei sind Farb- und Sichtbarkeitswechsel, Partikel, Wasser, Klang und Reaktionen auf Klicks oder Tasten.
