# Klang und Bewegung im Takt

Vertrag: `shared/sound.ts`. Code: `src/world/sound/`, Inspektor: `src/build/inspector/sections/SoundSection.tsx`.

## Bedienen

1. Baumodus, Palette „Medien“, Baustein „Klang“ setzen und rechts eine Tondatei hochladen (höchstens 12 MB) oder eine https-Adresse eintragen. Hochgeladene Dateien reisen in der Weltdatei mit.
2. Lautstärke, „Hörbar bis (m)“, „Wiederholen“ und „Läuft“ einstellen. Bis zu einem Viertel der Reichweite ist der Klang voll zu hören, danach wird er leiser.
3. „Ton an / Ton aus“ in der Leiste schaltet nur für dich stumm. Browser geben Ton erst nach dem ersten Klick oder Tastendruck frei.
4. Skripte schalten einen Klang mit `self.setState('playing', true)`; er beginnt dann von vorn.
5. Kamerafahrten und der Video-Export beginnen die Musik von vorn. Das Video bekommt eine Tonspur, so laut wie an der Kamera (AAC, sonst Opus).

## Bewegung

Jedes Objekt schwingt mit `state.motion` um seine Lage (Inspektor, „Zustand“, „Weitere Werte (JSON)“):

```json
{ "motion": { "axis": [1, 0, 0], "angle": 15, "pivot": [0, 0.3, 0], "slide": [0, 0, 0.1], "period": 2, "phase": 0, "sound": "Musik", "active": [[0, 20]] } }
```

- `axis`, `angle` (Grad) und `pivot` (Meter ab Mitte) drehen, `slide` (Meter) schiebt; alles im eigenen Bezugssystem des Objekts.
- `spin` (Grad je Sekunde) dreht dauernd um `axis` und `pivot`, z. B. ein Karussell.
- `path` (3 bis 64 Punkte `[x, y, z]` in Weltkoordinaten) und `speed` (m/s) führen das Objekt auf einem geschlossenen, weichen Rundweg. In Ruhe steht es am ersten Punkt und blickt vom letzten zum zweiten Punkt. Schwingungen kommen dazu, so gehen die Beine beim Laufen. Alle Teile einer Figur bekommen denselben Weg.
- `period` = Sekunden je Schwingung, `phase` = Versatz 0 bis 1.
- `sound` = Name oder id eines Klangs: Die Bewegung folgt dessen Abspielzeit und ruht, wenn er aus ist.
- `active` = Abschnitte in Sekunden, in denen sich etwas bewegt. `hits` = statt zu schwingen zu diesen Zeitpunkten einmal ausschlagen (Pauke).

## Aufbau

- Maßgeblich ist die Spieluhr (`gameClock`). `player.ts` stellt den Ton ab 0,2 s Abweichung nach; die Bewegung läuft deshalb auch ohne freigegebenen Ton und im Export bildgenau.
- `motion.ts` ändert nur die Darstellung, nie den Store. Im Baumodus stehen die Teile still, außer während einer Kamerafahrt.
- `soundtrack.ts` mischt für das Video in Abschnitten von 30 s.

## Grenzen

- Physikkörper bewegen sich nicht mit.
- Besucher hören denselben Klang nicht an derselben Stelle; jede Person beginnt beim Laden.
- Klänge fremder Adressen, die das Auslesen nicht erlauben, spielen in der App, fehlen aber im Video.
- Über 200 kB überträgt der Server ein Objekt nicht live an andere Besucher; gespeichert wird es mit der Welt.
- iPhone und iPad erlauben Webseiten keine eigene Lautstärke: Dort wird der Klang mit dem Abstand nicht leiser.
