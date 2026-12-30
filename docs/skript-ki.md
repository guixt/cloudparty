# Skripte fragen die KI

Ein Objekt-Skript stellt mit `world.askAi` eine Frage und bekommt die Antwort als Ereignis `onAi`. Die KI redet nur: Sie hat keine Werkzeuge und kann höchstens eine Aktion aus der Liste des Skripts vorschlagen. Beispiele stehen im Skript-Editor („KI-Museumsführer“, „Lampe auf Zuruf“).

```js
function onChat(text, avatar) {
  if (!/^museum/i.test(text)) return;
  world.askAi({ role: 'Du bist ein Museumsführer.', question: text, avatarId: avatar.id, actions: [{ name: 'licht_an', description: 'Beleuchtet das Schiff' }] });
}
function onAi(result) {
  if (!result.ok) { self.say('Einen Moment bitte.'); return; }
  self.say(result.text);
  if (result.action === 'licht_an') world.send('Scheinwerfer', 'an');
}
```

## Anfrage

| Feld | Bedeutung | Grenze |
|---|---|---|
| `role` (Pflicht) | Wer die KI ist, wie sie spricht | 4000 Zeichen |
| `question` (Pflicht) | Text der Person; zu lange Fragen werden gekürzt | 500 Zeichen |
| `avatarId` (Pflicht) | Wer fragt (`avatar.id` aus dem Ereignis) | |
| `context` | Was gerade gilt (Text oder JSON) | 4000 Zeichen |
| `history` | `[{ question, answer }]`, die letzten 10 zählen | je 600 Zeichen |
| `actions` | `[{ name, description }]` | 12 Aktionen |

`askAi` gibt eine Nummer zurück, die als `result.id` wiederkommt. Fehlerhafte Angaben werfen im Skript einen Fehler mit Zeilennummer.

## Antwort

Erfolg: `{ ok: true, text, action }`, `action` ist ein erlaubter Name oder `null`. Sonst `{ ok: false, reason, message }`:

- `off` – in dieser Welt nicht erlaubt, noch nicht entschieden oder Videoaufnahme
- `no_key` – kein API-Schlüssel
- `limit` – Höchstzahl der Sitzung erreicht
- `busy` – die letzte Frage ist offen oder keine 3 Sekunden her
- `timeout` – nach 20 Sekunden abgebrochen
- `error` – alles andere

Immer dabei: `id`, `question`, `avatarId`.

## Regeln

- **Erlaubnis je Welt:** Läuft ein Skript mit `askAi`, fragt eine Karte einmal nach: Erlauben, nur Testantworten oder nein. Sie gilt für Server und Welt-id in diesem Browser. Eine importierte Datei erbt keine Erlaubnis. Auf einer gemeinsamen Insel gilt sie auch für Skripte, die andere dort später einbauen; die Höchstzahl begrenzt den Schaden. Ändern: Knopf „Skript-KI“ oben rechts oder KI-Einstellungen › Funktionen.
- **Kosten:** eigenes Modell (Standard: das günstigste), 30 Anfragen je Browser-Tab (einstellbar), Zähler oben rechts.
- **Schlüssel:** Der Worker hat kein Netz und bekommt den Schlüssel nie. Anfragen stellt `src/ai/script/service.ts`.
- **Mehrspieler:** Dasselbe Skript läuft in jedem Browser. Nur der Browser der fragenden Person schickt die Anfrage und bekommt `onAi`, bezahlt also auch. Was das Skript danach an Objekten ändert (z. B. `setText`), sehen alle, sofern die Person Baurecht hat; `self.say` erscheint nur bei ihr.
- **Eingaben sind Daten:** Rolle und feste Regeln stehen im Systemteil, Lage, Verlauf und Frage als JSON in der Nachricht. Ein Restrisiko bleibt: Spielregeln prüft das Skript, nicht die KI, und in die Rolle gehört kein echtes Geheimnis.
- **Ende:** Beim Verlassen des Spielmodus, Weltwechsel, Löschen oder Ändern des Skripts bricht die offene Anfrage ab.

## Testen ohne Kosten

- `script_test` beantwortet jede Frage aus `ai_answers` (`{ text, action }` oder `{ error }`), sonst mit einer Standardantwort, und listet unter `ki_fragen`, was gefragt wurde. Während eines Tests geht keine Anfrage hinaus.
- „Nur Testantworten“ macht dasselbe beim normalen Spielen. Steht der Name einer Aktion in der Frage, wird sie vorgeschlagen.

## Aufbau

`shared/scriptAi.ts` (Vertrag, Prüfung) → `sandbox.ts` (`world.askAi`) → `host.ts` (`askAi`: wer fragt, Abstand, Abbruch) → `src/ai/script/service.ts` (Erlaubnis, Limit, Aufruf, Prüfung der Aktion) → Ereignis `onAi`. Oberfläche: `src/ai/script/ScriptAi.tsx`.
