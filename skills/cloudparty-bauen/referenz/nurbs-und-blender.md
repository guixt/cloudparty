# NURBS in Cloudparty und der Weg nach Blender

## Flächen (add_surface)
- `grid[zeile][spalte]` = Kontrollpunkte [x, y, z] relativ zu `position`; Spalten = u, Zeilen = v.
- `degree` (u) und `degree_v` (v): 1–3. Ohne Knoten: geklemmte, gleichförmige B-Spline (bei Grad = Punkte − 1 eine Bézier-Fläche).
- `weights`: gleiche Form wie `grid`, Zahlen > 0. Kreisbogen (Viertel): drei Punkte Start, Ecke, Ende; Ecke mit Gewicht √2⁄2 ≈ 0,7071, Grad 2.
- `knots_u`/`knots_v`: Länge = Punkte + Grad + 1, nicht fallend, innen höchstens Grad-fach. Vollkreis: 9 Punkte, Knoten `[0,0,0,0.25,0.25,0.5,0.5,0.75,0.75,1,1,1]`.
- `thickness` > 0 macht aus der Fläche einen Körper (Rückseite + Rand). Ändern mit `update_freeform` (`grid`, `weights`, `knotsU`, `knotsV`, `degree`, `degreeV`, `thickness`).

## Fertige Grundformen (add_nurbs_shape)
kugel, kuppel (Halbschale, Standard mit dünner Wand), zylinder und kegel (mit Boden/Deckel, `top_radius` für Stumpf), torus (`tube_radius`), kapsel. `position` = Mitte der Unterseite; `radius_z` macht die Form oval. Mit `get_freeform` lassen sich die erzeugten Kontrollpunkte lesen und mit `update_freeform` verformen.

## Koordinaten Cloudparty → Blender
Cloudparty (Babylon) ist y-oben und links-händig. Blender-Welt = (−x, −z, y). Rückweg: x = −Bx, y = Bz, z = −By. Durch die Spiegelung kehrt sich die Umlaufrichtung um: in Blender ggf. Normalen umdrehen.

## NURBS in Blender nachbauen (mit get_freeform)
`get_freeform` liefert unter `blender`: `points[v][u] = [x, y, z, w]` (Weltkoordinaten), `order_u`/`order_v` (= Grad + 1), `knots_u`/`knots_v`, `knot_mode_u`/`knot_mode_v`.
- `knot_mode = endpoint` → in Blender `use_endpoint_u/v = True`.
- `knot_mode = bezier` → `use_bezier_u/v = True` (exakte Kreise der Grundformen).
- `knot_mode = nicht_darstellbar` → Blender kann diese Knoten nicht abbilden; das Netz aus der .glb verwenden.
- Blender erwartet die Punkte zeilenweise (u läuft innen). Gewichte stehen in der vierten Koordinate.
- Erst im Blender-Python prüfen, ob die Flächen-Erstellung in der vorhandenen Blender-Version klappt (NURBS-Flächen lassen sich nicht in jeder Version direkt per API mit beliebiger Punktzahl anlegen); sonst Ersatz: aus den Punkten ein Netz erzeugen oder die .glb importieren.

## Rückweg Blender → Cloudparty
Der Export lädt zusätzlich `<name>-rueckgabe.py`. In Blender ausführen: es gibt Lage, Drehung, Skalierung und Farbe aller Objekte mit `cp_id` als JSON aus; in der App unter Export nach Blender „Änderungen aus Blender übernehmen“ wählen. Neue oder umgeformte Geometrie kommt nicht zurück.
