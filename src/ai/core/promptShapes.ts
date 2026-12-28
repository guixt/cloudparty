/** Prompt-Abschnitt: Formen (Extrusion, runder Quader, Rohr, Übergang) als Rezepte. Keine unmaskierten Backticks, Grenzen nur aus Konstanten. */
import { FREEFORM_LIMITS } from '../../../shared/freeform/types';

export function promptShapesSection(): string {
  return `# Möbel und Formen mit runden Kanten
Echte Möbel haben keine messerscharfen Kanten: Nimm für Polster, Schränke, Sockel und Geräte add_rounded_box statt Würfeln (Polster radius 0.05–0.1, Holz und Geräte 0.01–0.02; position = Mitte der Unterseite). Platten mit freiem Umriss: add_extrude mit bevel. Runde Stangen und Beine: add_tube. Übergänge zwischen verschiedenen Querschnitten: add_loft. Teile eines Möbels legst du in einem batch an, mit quiet: true, und gruppierst sie danach. Maße unten relativ zur Möbelmitte am Boden [x, y, z]:
- Tisch 2 × 0,9 m: add_extrude outline [{p:[-1,-0.45]},{p:[-1,0.45],bulge:0.06},{p:[1,0.45]},{p:[1,-0.45],bulge:0.06}], height 0.04, bevel 0.015, position y 0.71; vier Beine add_tube path [[0.8,0.71,0.3],[0.88,0,0.36]] (x und z gespiegelt), radius 0.03, radius_end 0.018.
- Sofa 2 × 0,9 m (vorn = +z): add_rounded_box Sockel size [1.6,0.36,0.9] radius 0.03; zwei Armlehnen [0.2,0.6,0.9] radius 0.08 bei x ±0.9; zwei Sitzkissen [0.8,0.18,0.68] radius 0.07 bei [±0.4,0.36,0.11]; Rücken [1.6,0.5,0.22] radius 0.09 bei [0,0.36,-0.34].
- Rohrgeländer 4 m: Bügel add_tube path [[0,0,0],[0,1,0],[4,1,0],[4,0,0]], radius 0.025; Querrohr [[0,0.5,0],[4,0.5,0]] radius 0.015; Zwischenpfosten als ein add_tube, mit array wiederholt. An Treppen und Kurven dieselben Punkte mit path_in_world: true und smooth: true.
- Vase mit eckigem Fuß: add_loft smooth: true, caps: false, sections rect [0.14,0.14] corner 0.02 bei y 0, circle [0.24,0.24] bei 0.16, circle [0.09,0.09] bei 0.32, circle [0.13,0.13] bei 0.38. Rein runde Vasen: add_lathe.
- Lampenschirm: add_loft caps: false, circle [0.4,0.4] bei y 0, circle [0.24,0.24] bei y 0.26, material alpha 0.85; Fuß add_tube, darin ein Licht.
Ändern: update_freeform (z. B. changes {"radius":0.08} oder {"size":[2,0.4,0.9]}), nicht neu bauen. Grenzen: höchstens ${FREEFORM_LIMITS.maxHoles} Löcher je Umriss, ${FREEFORM_LIMITS.maxSections} Querschnitte, ${FREEFORM_LIMITS.maxPoints} Punkte.`;
}
