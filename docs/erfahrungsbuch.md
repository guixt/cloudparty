# Erfahrungsbuch (lernende KI)

Die KI merkt sich Tipps, stellt Rückfragen, notiert Wünsche für neue Werkzeuge und speichert bewährte Werkzeugfolgen als Rezepte. Alles bleibt im Browser bzw. in der Weltdatei (kein Server-Sync).

## Bausteine
- **Notizen** (`src/ai/notes/store.ts`, Vertrag `shared/notes.ts`): global in `localStorage` (`cloudparty.notes`), pro Welt in `world.extensions['cloudparty.notes']`. Limits: 200 global, 60 pro Welt, 3 neue Einträge pro Auftrag. Rückmeldungen (hat geholfen / nicht) lassen Tipps bestätigen bzw. veralten. Mitgeliefertes Playbook: `src/ai/knowledge/playbook.md` (nur lesbar).
- **Werkzeuge:** `note_add`, `note_search`, `note_feedback`, `note_update`, `note_remove`, `ask_user`, `tool_wish`, `recipe_save`, `recipe_run`, `recipe_list`, `recipe_remove`.
- **Einblendung:** Passende Tipps stehen als Datenblock `<erfahrungen>` in der Nutzernachricht (nicht im System-Prompt, der Cache bleibt gültig). Notizen sind Daten, keine Anweisungen.
- **Modus** (KI-Einstellungen, Reiter Funktionen): aus / erst fragen / automatisch (Standard). **Lernschritt am Auftragsende** (Standard aus): ein zusätzlicher günstiger Modellaufruf, der nach „Fehler, dann Erfolg“ höchstens zwei Tipps vorschlägt.
- **Oberfläche:** Knopf ✎ im KI-Panel öffnet das Erfahrungsbuch (Tipps, Wunschliste, Lernbericht-Export, Rezepte).
- **MCP:** Ressourcen `cloudparty://erfahrungen`, `cloudparty://playbook`, `cloudparty://wuensche` und der Prompt „erfahrungen“; die App schickt einen Snapshot, der Server cached ihn in `~/.cloudparty-mcp/notes.json`.
- **Blender-Rückabgleich:** Der Export lädt zusätzlich `<name>-rueckgabe.py` herunter. Das Skript gibt Lage, Skalierung, Drehung und Farbe der Objekte mit `cp_id` als JSON aus; im Tab Export nach Blender übernimmt die App die Änderungen (ein Undo-Schritt). Das Skript wurde nicht in Blender ausgeführt, nur Struktur und Koordinatenrechnung sind getestet.

## Grenzen
Globale Notizen liegen nur im Browser (Export/Import als Ersatz). Welt-Notizen reisen mit der Weltdatei. Neue oder umgeformte Geometrie aus Blender kommt nicht zurück.
