/**
 * Raumvorlagen: Datenformen. Alles hier ist rein (kein Store, keine Szene) und damit gut testbar.
 * Koordinaten der Möbelteile: lokal zum Möbel, x = rechts, z = nach vorn (Vorderseite +z, Rücken −z), y ab Fußboden;
 * Ursprung = Mitte der Grundfläche. Meter, Grad.
 */
import type { PathPoint, Vec2, Vec3 } from '../../../shared/freeform/types';
import type { SiteDoor, SiteWindow } from '../../../shared/site';
import type { MaterialSpec } from '../../../shared/types';

export type PartShape =
  | { kind: 'box'; size: Vec3 }
  | { kind: 'cylinder'; size: Vec3 }
  | { kind: 'sphere'; size: Vec3 }
  | { kind: 'rbox'; size: Vec3; radius: number }
  | { kind: 'extrude'; outline: PathPoint[]; holes?: PathPoint[][]; height: number; bevel?: number }
  /** Hochkant stehender Umriss [z, y], in x-Richtung `height` dick (Seitenwangen, Stuhlgestelle). */
  | { kind: 'profile'; outline: Vec2[]; height: number }
  | { kind: 'lathe'; profile: Vec2[] }
  | { kind: 'light'; intensity: number; range: number };

export interface Part {
  name: string;
  shape: PartShape;
  /** Mitte der Unterseite (bei `profile`: x = Mitte, y und z = Nullpunkt des Umrisses; bei `light`: Ort). */
  pos: Vec3;
  /** Zusätzliche Drehung um die Senkrechte. */
  yaw?: number;
  material?: MaterialSpec;
  /** Kleinteil ohne Kollision. */
  soft?: boolean;
  /** Fällt weg, wenn es ein Fenster verdecken würde (Fliesenspiegel, Spiegel). */
  notAtWindow?: boolean;
}

/** Rechteck in lokalen Koordinaten eines Möbels. */
export interface LocalRect {
  x: number;
  z: number;
  w: number;
  d: number;
}

/** Ein Möbelstück (wird eine Gruppe in der Welt). */
export interface Piece {
  name: string;
  /** Grundfläche Breite × Tiefe und Höhenbereich. */
  w: number;
  d: number;
  y0: number;
  y1: number;
  parts: Part[];
  /** Bewegungsflächen, die frei bleiben und erreichbar sein müssen. */
  clear?: LocalRect[];
  /** Liegt flach auf dem Boden (Teppich): stört nichts und wird von nichts gestört. */
  flat?: boolean;
  /** Darf trotz seiner Höhe vor einem Fenster stehen (Pflanze, Stehlampe). */
  airy?: boolean;
}

/** Möbel innerhalb einer Zusammenstellung: Lage relativ zum Anker (Wandpunkt bzw. Mitte). */
export interface SuiteItem {
  piece: Piece;
  x: number;
  z: number;
  yaw?: number;
  /** Darf entfallen, wenn es nicht passt. */
  optional?: boolean;
}
export interface Suite {
  items: SuiteItem[];
  /** Muss mit der linken (start) bzw. rechten (end) Seite in einer Raumecke stehen. */
  corner?: 'start' | 'end';
  /** Nur an Wänden, vor denen der Raum genau so tief ist (Sitzgruppen, die zwei Wände nutzen). */
  depth?: number;
}

export interface Anchor {
  x: number;
  z: number;
  yaw: number;
}

/** Hindernis, das schon im Raum steht (Weltkoordinaten). */
export interface Obstacle {
  rect: Rect;
  y0: number;
  y1: number;
}
/** Gedrehtes Rechteck im Grundriss (Welt). */
export interface Rect {
  x: number;
  z: number;
  /** Halbe Maße entlang der eigenen Achsen. */
  hw: number;
  hd: number;
  yaw: number;
}

export interface Room {
  polygon: Vec2[];
  doors: SiteDoor[];
  windows?: SiteWindow[];
  height: number;
  /** Höhen der Hindernisse relativ zum Fußboden. */
  obstacles?: Obstacle[];
}

export interface PlacedPiece {
  piece: Piece;
  anchor: Anchor;
  rect: Rect;
}
export interface Layout {
  pieces: PlacedPiece[];
  /** Weggelassenes (Name, warum). */
  skipped: string[];
  notes: string[];
}

export const LAYOUT_STYLES = ['hell', 'natur', 'dunkel', 'farbig'] as const;
export type LayoutStyle = (typeof LAYOUT_STYLES)[number];

export interface TemplateOptions {
  style?: LayoutStyle;
  /** Akzentfarbe #RRGGBB. */
  accent?: string;
  /** Deckenlampe mit Licht (Standard true). */
  light?: boolean;
  /** Hotelzimmer: double | twin | single. */
  beds?: 'double' | 'twin' | 'single';
  /** Bad: Dusche oder Wanne bevorzugen. */
  bath?: 'shower' | 'tub';
  /** Höchstzahl Tische (Restaurant) bzw. Arbeitsplätze (Büro). */
  max?: number;
}
