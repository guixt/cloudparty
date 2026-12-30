/**
 * Freiform: gekrümmte Flächen (Drehkörper, Sweep entlang Bogen-/Bézier-Pfad, Kontrollpunkt-Fläche) mit optionalen
 * booleschen Schnitten. Gespeichert wird nur ein kleiner Parametersatz im `state` der Entity (EntitySpec.freeform);
 * das Netz entsteht im Client (und in Tests) aus diesen Parametern.
 * VERTRAG: nur der Koordinator ändert diese Datei. Koordinaten lokal zur Entity, Ursprung am Boden (y = 0), Meter.
 */
export const FREEFORM_REF = 'EntitySpec.freeform';

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];

/** Punkt eines Grundriss-Pfades. `bulge` = Pfeilhöhe (Sagitta) des Bogens zum NÄCHSTEN Punkt in Metern; 0 = gerade, positiv = Bogen nach links (in Laufrichtung, von oben gesehen). */
export interface PathPoint {
  p: Vec2;
  bulge?: number;
}

/** Drehkörper: `profile` = Punkte [Radius, Höhe y] von unten nach oben, wird um die Y-Achse gedreht. */
export interface LatheParams {
  kind: 'lathe';
  profile: Vec2[];
  /** Überstrichener Winkel in Grad (Standard 360). */
  sweepDeg?: number;
  /** Startwinkel in Grad (Standard 0). */
  startDeg?: number;
  /** Segmente über den Winkel (Standard 48). */
  segments?: number;
  /** Verhältnis z/x für ovale Formen (Standard 1). */
  ellipse?: number;
}

/** Sweep: eine Wand bzw. Platte (Rechteck-Querschnitt Dicke × Höhe) entlang des Pfades. */
export interface SweepParams {
  kind: 'sweep';
  path: PathPoint[];
  closedPath?: boolean;
  /** Höhe am Anfang des Pfades. */
  height: number;
  /** Höhe am Ende (Standard = height; ergibt Verlauf, z. B. schwingende Decke). */
  heightEnd?: number;
  thickness: number;
  /** Höhe der Unterkante (Standard 0). */
  y0?: number;
  /** Segmente je Bogen (Standard 12). */
  segments?: number;
  /** Sinus-Welle seitlich zum Pfad (Lamellen, gewellte Wand). */
  wave?: { amplitude: number; length: number };
}

/**
 * Kontrollpunkt-Fläche (NURBS): Gitter `grid[zeile][spalte]` aus Kontrollpunkten. Spalte = u, Zeile = v.
 * Ohne `weights`/`knots*` eine B-Spline mit geklemmten, gleichförmigen Knoten (bei Grad = n−1 eine Bézier-Fläche);
 * mit Gewichten rational (exakte Kreise, Kugeln, Tori). Knotenvektoren haben die Länge n + Grad + 1, nicht fallend.
 */
export interface PatchParams {
  kind: 'patch';
  grid: Vec3[][];
  /** Grad in u (Spalten) und – ohne `degreeV` – auch in v. */
  degree?: 1 | 2 | 3;
  /** Grad in v (Zeilen), Standard = degree. */
  degreeV?: 1 | 2 | 3;
  /** Gewichte je Kontrollpunkt (gleiche Form wie grid, > 0); fehlt = alle 1. */
  weights?: number[][];
  /** Knotenvektor in u (Länge Spalten + degree + 1); fehlt = geklemmt gleichförmig. */
  knotsU?: number[];
  /** Knotenvektor in v (Länge Zeilen + degreeV + 1). */
  knotsV?: number[];
  /** Dicke (Rückseite + Rand); 0 = einseitige Fläche. */
  thickness?: number;
  /** Unterteilung [u, v] des Ergebnisnetzes (Standard [24, 24]). */
  subdivisions?: [number, number];
}

/**
 * Extrusion: geschlossener Umriss im Grundriss (x/z, Bögen über `bulge` wie beim Sweep), nach oben (+y) gezogen.
 * Für Tischplatten, Podeste, Buchstaben, Fassadenteile; Löcher als weitere geschlossene Umrisse.
 */
export interface ExtrudeParams {
  kind: 'extrude';
  /** Umriss, ohne den ersten Punkt am Ende zu wiederholen; Umlaufrichtung beliebig. */
  outline: PathPoint[];
  holes?: PathPoint[][];
  height: number;
  /** Höhe der Unterkante (Standard 0). */
  y0?: number;
  /** Radius der gerundeten Ober- und Unterkante in m (0 = scharf); wird auf die Hälfte der Höhe begrenzt. */
  bevel?: number;
  /** Stufen der Rundung (1 = gerade Fase, Standard 4). */
  bevelSegments?: number;
  /** Segmente je Bogen (Standard 12). */
  segments?: number;
}

/** Quader mit gerundeten Kanten und Ecken (Polster, Geräte, Möbel). Ursprung = Mitte der Unterseite. */
export interface RboxParams {
  kind: 'rbox';
  /** Breite x, Höhe y, Tiefe z. */
  size: Vec3;
  /** Kantenradius; wird auf die halbe kleinste Kante begrenzt. */
  radius: number;
  /** Stufen je Viertelkreis (Standard 4). */
  segments?: number;
}

/** Rohr mit rundem Querschnitt entlang einer 3D-Kurve (Handläufe, Leitungen, Bügel, Äste). */
export interface TubeParams {
  kind: 'tube';
  path: Vec3[];
  radius: number;
  /** Radius am Ende (Standard = radius), linear verjüngt. */
  radiusEnd?: number;
  /** Innenradius eines Hohlrohrs (0 bzw. weggelassen = voll). */
  inner?: number;
  closed?: boolean;
  /** Glatte Kurve (Catmull-Rom) durch die Punkte statt gerader Stücke mit Gehrung. */
  smooth?: boolean;
  /** Ecken des Querschnitts (Standard 16). */
  sides?: number;
  /** Unterteilungen je Punktabstand bei smooth (Standard 8). */
  segments?: number;
}

/** Querschnitt eines Übergangs: liegt waagerecht (Ebene x/z) mit Mitte `at`. */
export interface LoftSection {
  at: Vec3;
  shape: 'circle' | 'rect' | 'points';
  /** [Breite x, Tiefe z] für circle (oval möglich) und rect. */
  size?: Vec2;
  /** Umriss relativ zu `at` für shape = points. */
  points?: Vec2[];
  /** Eckenradius für rect. */
  corner?: number;
  /** Drehung um Y in Grad. */
  rotY?: number;
}
/** Übergang (Loft) zwischen mindestens zwei Querschnitten (Vasen mit eckigem Fuß, Lampenschirme, Karosserien). */
export interface LoftParams {
  kind: 'loft';
  sections: LoftSection[];
  /** Weicher Verlauf (Catmull-Rom) zwischen den Querschnitten statt gerader Übergänge. */
  smooth?: boolean;
  /** Boden und Deckel schließen (Standard true). */
  caps?: boolean;
  /** Ecken je Querschnitt (Standard 32). */
  sides?: number;
}

/** Boolescher Schnitt (Subtraktion) in lokalen Koordinaten der Freiform. */
export interface CutOp {
  shape: 'box' | 'cylinder' | 'sphere';
  pos: Vec3;
  /** Box: Breite/Höhe/Tiefe; Zylinder: [Durchmesser, Höhe, Durchmesser]; Kugel: Durchmesser je Achse. */
  size: Vec3;
  /** Drehung um Y in Grad. */
  rotY?: number;
}

export type FreeformShape = LatheParams | SweepParams | PatchParams | ExtrudeParams | RboxParams | TubeParams | LoftParams;
export type FreeformKind = FreeformShape['kind'];
export const FREEFORM_KINDS: readonly FreeformKind[] = ['lathe', 'sweep', 'patch', 'extrude', 'rbox', 'tube', 'loft'];
export type FreeformState = FreeformShape & { cuts?: CutOp[] };

/** Fertiges Netz (Arrays flach: positions/normals je 3, uvs je 2 pro Vertex; indices = Dreiecke). */
export interface MeshData {
  positions: number[];
  normals: number[];
  uvs: number[];
  indices: number[];
}

export const FREEFORM_LIMITS = {
  maxPoints: 200,
  maxGrid: 16,
  maxSegments: 256,
  maxCuts: 8,
  /** Löcher einer Extrusion, Querschnitte eines Übergangs, Ecken eines Rohr-/Loft-Querschnitts. */
  maxHoles: 8,
  maxSections: 24,
  maxSides: 48,
  maxSize: 200,
  maxVertices: 60000,
} as const;
