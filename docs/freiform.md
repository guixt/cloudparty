# Freiform: gekrümmte Flächen

Mit dem Prefab `EntitySpec.freeform` entstehen Rundungen: geschwungene Wände und Decken, Wannen, Sitzgruben, gewellte Lamellenwände. Gespeichert wird nur ein kleiner Parametersatz im `state` der Entity; das Netz baut der Client daraus (`shared/freeform/`, `src/world/entities/freeformMesh.ts`). Das bleibt klein für Netz und Speicher und ist deterministisch.

## Arten (`state.kind`)
- **`sweep`**: Wand bzw. Platte entlang eines Grundriss-Pfades. `path` = Punkte `{ p: [x, z], bulge? }`, `bulge` ist die Pfeilhöhe des Bogens zum nächsten Punkt in Metern (positiv = Bogen nach links in Laufrichtung). Dazu `height`, optional `heightEnd` (Höhenverlauf), `thickness`, `y0`, `closedPath`, `segments`, `wave { amplitude, length }`.
- **`lathe`** (Drehkörper): `profile` = Punkte `[Radius, y]` von unten nach oben, `sweepDeg`, `startDeg`, `segments`, `ellipse` (z/x-Verhältnis für ovale Formen: Wanne, Vase, Sitzgrube). Deckel entstehen über Profilpunkte mit Radius 0.
- **`patch`** (Kontrollpunkt-Fläche): `grid[zeile][spalte]` aus Kontrollpunkten `[x, y, z]`, `degree` 1–3 (B-Spline/Bézier, kein echtes NURBS), `thickness`, `subdivisions`.
- **`extrude`** (Extrusion): geschlossener Umriss `outline` (Punkte wie beim Sweep-Pfad, mit `bulge`), um `height` nach oben gezogen; `holes`, `y0`, `bevel` (runde Ober- und Unterkante), `bevelSegments`, `segments`.
- **`rbox`** (runder Quader): `size` = `[Breite, Höhe, Tiefe]`, `radius`, `segments`; Ursprung = Mitte der Unterseite.
- **`tube`** (Rohr): 3D-Punkte `path`, `radius`, `radiusEnd` (Verjüngung), `inner` (hohl), `closed`, `smooth` (Catmull-Rom statt Gehrung), `sides`, `segments`.
- **`loft`** (Übergang): waagerechte Querschnitte `sections` = `{ at, shape: circle|rect|points, size, points, corner, rotY }`, `smooth`, `caps` (Boden und Deckel), `sides`.
- **`cuts`** (bei allen Arten): boolesche Schnitte (`box`, `cylinder`, `sphere` mit `pos`, `size`, `rotY`), z. B. Türen und Fenster in einer Bogenwand. Umgesetzt mit dem JavaScript-CSG von Babylon (`src/world/entities/freeformCuts.ts`); bei Fehlern bleibt das Netz unverändert.

Grenzen stehen in `FREEFORM_LIMITS` (`shared/freeform/types.ts`): höchstens 200 Punkte, Gitter 16 × 16, 256 Segmente, 8 Schnitte, 200 m, 60000 Vertices. `sanitizeFreeformState` klemmt und prüft jeden State (auch der Server).

## KI-Werkzeuge
`add_curved_wall` (Pfad mit `bulge`, Öffnungen werden zu Schnitten und wie bei `add_wall` gespeichert, also nutzbar mit `fit_to_opening`), `add_lathe`, `add_surface`, `add_wavy_wall` und `update_freeform` (Parameter einer bestehenden Freiform ändern). Der Prompt enthält Rezepte (Kopfwand, Wanne, Sitzgrube, Decke, Lamellenwand, Fensterband).

### Formen: Extrusion, runder Quader, Rohr, Übergang
| Werkzeug | Pflicht | Optional |
|---|---|---|
| `add_extrude` | `outline`, `height`, `position` (Unterkante) | `holes`, `bevel`, `cuts` |
| `add_rounded_box` | `size`, `radius`, `position` (Mitte der Unterseite) | `cuts` |
| `add_tube` | `path`, `radius` und `position` oder `path_in_world` | `radius_end`, `inner`, `closed`, `smooth`, `sides` |
| `add_loft` | `sections` und `position` oder `path_in_world` | `smooth`, `caps`, `sides` |

- Parameter sind lokal zu `position`. Mit `path_in_world: true` stehen Rohrpunkte bzw. `at` der Querschnitte in Weltkoordinaten; ohne `position` ist der Bezugspunkt dann die Mitte der Punkte auf Höhe des tiefsten Punktes.
- `update_freeform` ändert alle Felder dieser Arten (camelCase wie im `state`: `radiusEnd`, `caps` …) und meldet Felder, die es bei der Art nicht gibt. In einer Gruppe mit mehreren Arten gilt ein Feld nur für die passenden Objekte. Schnitte gehen bei allen Arten, bei Rohr und Übergang nur über `add_cuts`.
- Rezepte für Tisch, Sofa, Rohrgeländer, Vase und Lampenschirm stehen im Prompt (`src/ai/core/promptShapes.ts`).

## Bearbeiten im Baumodus
- Inspector-Abschnitt „Freiform“: Tabellen für Pfad, Profil, Gitter und Schnitte, jede Änderung wird geprüft und ist ein Undo-Schritt.
- Griffe: Bei ausgewählter Freiform erscheinen Kugeln an den Kontrollpunkten (nur im Baumodus, nicht exportiert); Ziehen verschiebt den Punkt (Raster-Einrasten wie die Gizmos, Fläche: Shift wechselt die Ziehebene).

## Weiteres
- Physik: statisch Mesh-Collider, dynamisch konvexe Hülle (`src/engine/physics/helpers.ts`).
- Maße und Überschneidungen: `get_bounds`, `check_overlaps`, `place_relative`, `verify` nutzen die Hülle aus `freeformBounds`; bei gekrümmten Formen ist sie grob, deshalb melden Überschneidungen mit Freiformen erst ab 0,15 m Tiefe.
- Export nach Blender: Das Netz kommt als normales Mesh in die `.glb` (kein NURBS).
- Grenzen: Die KI muss Kurven in Zahlen beschreiben; hohe Werkzeuge („Pfad mit Pfeilhöhe“) helfen dabei. Der Look bleibt Echtzeit-PBR.

## NURBS (rationale Flächen)

Kontrollpunkt-Flächen (`kind: 'patch'`) sind echte NURBS: neben `grid` und `degree` gibt es `degreeV`, `weights` (Gewichte je Punkt) und `knotsU`/`knotsV` (Knotenvektoren, Länge Punkte + Grad + 1). Ohne Gewichte/Knoten bleibt alles wie bisher (geklemmte B-Spline).

- **Exakte runde Grundformen:** KI-Werkzeug `add_nurbs_shape` (kugel, kuppel, zylinder, kegel, torus, kapsel; oval über `radius_z`). Kreise aus 9 Kontrollpunkten, Grad 2, Gewichte 1 / √2⁄2, Knoten `[0,0,0,¼,¼,½,½,¾,¾,1,1,1]` – mathematisch exakt, nicht vieleckig. Rechnung: `shared/freeform/nurbsShapes.ts`.
- **Lesen / Blender:** `get_freeform` liefert den lokalen `state` und für Flächen die NURBS-Daten in Blender-Weltkoordinaten (`points[v][u] = [x, y, z, w]`, `order_u/v`, Knoten, `knot_mode_u/v`: `endpoint` oder `bezier`, wenn Blender die Knoten exakt darstellen kann). Claude Desktop kann damit per Blender-MCP eine echte NURBS-Fläche nachbauen.
- **Export:** Die .glb enthält weiter das Netz; zusätzlich steht der Parametersatz als JSON in der Knoteneigenschaft `cp_freeform` (in Blender: Objekteigenschaften › Benutzerdefiniert).
- **Grenzen:** Blender kennt keine beliebigen Knotenvektoren (nur gleichförmig, Endpunkt, Bézier); `knot_mode = nicht_darstellbar` heißt: dort das Netz verwenden. Der Nachbau in Blender ist nicht automatisiert getestet.
