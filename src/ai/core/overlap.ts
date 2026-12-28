/**
 * Überschneidungsprüfung für gebaute Objekte: orientierte Quader (OBB) mit Trennachsen-Test (SAT).
 * Gemessen werden nur Objekte mit bekannten Maßen (Grundformen, Klemmbausteine, Freiformen). Zusammengesetzte Bausteine (Bank, Baum …)
 * haben keine verlässlichen Maße im Weltformat und werden übersprungen.
 * Freiformen werden nach der groben Hüllprüfung genau über ihre Dreiecke geprüft (`meshCollide.ts`); zusätzlich sucht
 * `findGaps` nach Spalten (Freiform kommt einem Objekt sehr nahe, berührt es aber nicht).
 */
import { BRICK_REF, brickSize, brickState } from '../../../shared/bricks';
import type { EntitySpec, Quat, Vec3 } from '../../../shared/types';
import { FREEFORM_REF, freeformBounds, sanitizeFreeformState } from '../../../shared/freeform';
import { rotateVec } from './buildGeometry';
import { distPointMesh, distPointObb, freeformWorldMesh, meshVsMesh, meshVsObb, obbEdgePoints, probePoints, type MeshHit, type WorldMesh } from './meshCollide';

export interface Obb {
  id: string;
  center: Vec3;
  half: Vec3;
  /** Achsen (Einheitsvektoren) im Weltraum. */
  axes: [Vec3, Vec3, Vec3];
}

const PRIMITIVES = new Set(['EntitySpec.box', 'EntitySpec.sphere', 'EntitySpec.cylinder', 'EntitySpec.cone', 'EntitySpec.torus', 'EntitySpec.plane']);
/** Dinge ohne feste Körper (Zonen, Lichter, Startpunkte). */
const IGNORED_REFS = new Set(['EntitySpec.light', 'EntitySpec.sound', 'EntitySpec.avatar-spawn']);

/**
 * Lokale Hülle einer Freiform in Weltmaßen: Mitte (Welt) und volle Größe (mit Skalierung, ohne Drehung). Null bei unbrauchbarem State.
 * Hinweis: Bei stark gekrümmten Formen ist die Hülle grob; Überschneidungen werden eher zu viel als zu wenig gemeldet.
 */
export function freeformHull(e: EntitySpec): { center: Vec3; size: Vec3 } | null {
  let b: { min: Vec3; max: Vec3 };
  try {
    b = freeformBounds(sanitizeFreeformState(e.state));
  } catch {
    return null;
  }
  const [sx, sy, sz] = e.transform.scale;
  const lc: Vec3 = [((b.min[0] + b.max[0]) / 2) * sx, ((b.min[1] + b.max[1]) / 2) * sy, ((b.min[2] + b.max[2]) / 2) * sz];
  const off = rotateVec(e.transform.rot as Quat, lc);
  const p = e.transform.pos;
  return { center: [p[0] + off[0], p[1] + off[1], p[2] + off[2]], size: [Math.abs((b.max[0] - b.min[0]) * sx), Math.abs((b.max[1] - b.min[1]) * sy), Math.abs((b.max[2] - b.min[2]) * sz)] };
}

/** Freiform-Paare melden erst ab dieser Eindringtiefe, wenn nur die grobe Hülle verfügbar ist (Netz unbrauchbar oder zu groß). */
export const FREEFORM_MIN_DEPTH = 0.15;
/** Mindesttiefe bei der genauen Prüfung über die Dreiecke der Freiform. */
export const FREEFORM_MESH_MIN_DEPTH = 0.02;

export function obbOf(e: EntitySpec): Obb | null {
  if (IGNORED_REFS.has(e.ref) || e.physics?.mode === 'trigger') return null;
  const rot = e.transform.rot as Quat;
  const axes: [Vec3, Vec3, Vec3] = [rotateVec(rot, [1, 0, 0]), rotateVec(rot, [0, 1, 0]), rotateVec(rot, [0, 0, 1])];
  const [sx, sy, sz] = e.transform.scale;
  if (e.ref === BRICK_REF) {
    const size = brickSize(brickState(e.state));
    const up = axes[1];
    const c: Vec3 = [e.transform.pos[0] + (up[0] * size[1]) / 2, e.transform.pos[1] + (up[1] * size[1]) / 2, e.transform.pos[2] + (up[2] * size[1]) / 2];
    return { id: e.id, center: c, half: [size[0] / 2, size[1] / 2, size[2] / 2], axes };
  }
  if (e.ref === FREEFORM_REF) {
    const h = freeformHull(e);
    return h ? { id: e.id, center: h.center, half: [h.size[0] / 2, h.size[1] / 2, h.size[2] / 2], axes } : null;
  }
  if (!PRIMITIVES.has(e.ref)) return null;
  const thin = e.ref === 'EntitySpec.plane' ? 0.05 : 1;
  return { id: e.id, center: [e.transform.pos[0], e.transform.pos[1], e.transform.pos[2]], half: [Math.abs(sx) / 2, (Math.abs(sy) * thin) / 2, Math.abs(sz) / 2], axes };
}

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

export interface Penetration {
  /** Geringste Eindringtiefe in Metern (kleinste Verschiebung, die die Körper trennt). */
  depth: number;
  /** Achse dieser kleinsten Verschiebung. */
  axis: Vec3;
}

/** Eindringtiefe zweier Quader oder null, wenn sie sich nicht durchdringen. */
export function penetration(a: Obb, b: Obb): Penetration | null {
  const t: Vec3 = [b.center[0] - a.center[0], b.center[1] - a.center[1], b.center[2] - a.center[2]];
  let best = Infinity;
  let bestAxis: Vec3 = [0, 1, 0];
  const test = (axis: Vec3): boolean => {
    const len = Math.hypot(axis[0], axis[1], axis[2]);
    if (len < 1e-6) return true; // parallele Kanten: keine Achse
    const n: Vec3 = [axis[0] / len, axis[1] / len, axis[2] / len];
    const ra = a.half[0] * Math.abs(dot(a.axes[0], n)) + a.half[1] * Math.abs(dot(a.axes[1], n)) + a.half[2] * Math.abs(dot(a.axes[2], n));
    const rb = b.half[0] * Math.abs(dot(b.axes[0], n)) + b.half[1] * Math.abs(dot(b.axes[1], n)) + b.half[2] * Math.abs(dot(b.axes[2], n));
    const overlap = ra + rb - Math.abs(dot(t, n));
    if (overlap <= 0) return false;
    if (overlap < best) {
      best = overlap;
      bestAxis = n;
    }
    return true;
  };
  for (const ax of a.axes) if (!test(ax)) return null;
  for (const ax of b.axes) if (!test(ax)) return null;
  for (const ax of a.axes) for (const bx of b.axes) if (!test(cross(ax, bx))) return null;
  return { depth: best, axis: bestAxis };
}

/** Kleinste Eindringtiefe, die gemeldet wird (kleinere Berührungen sind normal: aufeinander liegende Teile). Zusätzlich gilt: Verbindungen bis zur halben Dicke des dünnsten Teils (höchstens 20 cm) werden nicht gemeldet. */
export const OVERLAP_MIN_DEPTH = 0.06;

export interface Overlap {
  a: string;
  b: string;
  depth: number;
  axis: Vec3;
  /** Ort der tiefsten Stelle (nur bei der genauen Freiform-Prüfung). */
  at?: Vec3;
}

/**
 * Genaue Prüfung, wenn mindestens eine Seite eine Freiform ist. `undefined` = keine Netzprüfung möglich (Hülle verwenden),
 * `null` = keine Durchdringung.
 */
function meshPenetration(ea: EntitySpec, eb: EntitySpec, a: Obb, b: Obb): { hit: MeshHit | null; joint: number } | undefined {
  const ma = ea.ref === FREEFORM_REF ? freeformWorldMesh(ea) : null;
  const mb = eb.ref === FREEFORM_REF ? freeformWorldMesh(eb) : null;
  if ((ea.ref === FREEFORM_REF && !ma) || (eb.ref === FREEFORM_REF && !mb)) return undefined;
  // Verbindungen bis zur halben Dicke des dünneren Teils sind normal (Wandecken, eingesteckte Balken).
  const thick = (m: WorldMesh | null, o: Obb) => (m ? m.thickness : Math.min(...o.half) * 2);
  const joint = Math.min(0.5 * Math.min(thick(ma, a), thick(mb, b)), 0.2);
  if (ma && mb) return { hit: meshVsMesh(ma, mb), joint };
  if (ma) return { hit: meshVsObb(ma, b), joint };
  return { hit: meshVsObb(mb as WorldMesh, a), joint };
}

/**
 * Prüft die Objekte `checkIds` gegen alle anderen. Paare in derselben Gruppe werden übersprungen (Werkzeuge setzen die Teile
 * einer Gruppe passend), ebenso Paare, bei denen beide in `checkIds` liegen und zur selben Gruppe gehören.
 */
export function findOverlaps(entities: Record<string, EntitySpec>, order: readonly string[], checkIds: readonly string[], limit = 12): { overlaps: Overlap[]; total: number; all?: Overlap[] } {
  const boxes = new Map<string, Obb>();
  for (const id of order) {
    const e = entities[id];
    const o = e && obbOf(e);
    if (o) boxes.set(id, o);
  }
  const radius = (o: Obb) => Math.hypot(...o.half);
  const seen = new Set<string>();
  const found: Overlap[] = [];
  for (const id of checkIds) {
    const a = boxes.get(id);
    const ea = entities[id];
    if (!a || !ea) continue;
    const ra = radius(a);
    for (const [otherId, b] of boxes) {
      if (otherId === id) continue;
      const key = id < otherId ? `${id}|${otherId}` : `${otherId}|${id}`;
      if (seen.has(key)) continue;
      const eb = entities[otherId];
      if (ea.group && ea.group === eb?.group) continue;
      const freeform = ea.ref === FREEFORM_REF || eb?.ref === FREEFORM_REF;
      // Grobe Vorprüfung über Hüllkugeln
      const d = Math.hypot(a.center[0] - b.center[0], a.center[1] - b.center[1], a.center[2] - b.center[2]);
      if (d > ra + radius(b)) continue;
      seen.add(key);
      const p = penetration(a, b);
      if (freeform && p && eb) {
        const exact = meshPenetration(ea, eb, a, b);
        if (exact !== undefined) {
          const hit = exact.hit;
          // Innenliegende Punkte statt Flächenschnitt (deckungsgleiche oder eingeschlossene Teile): Die Tiefe zur Oberfläche
          // unterschätzt das; die Hüllen-Überlappung gibt die nötige Verschiebung besser wieder.
          const depth = hit && hit.contained !== undefined ? Math.max(hit.depth, p.depth) : hit?.depth ?? 0;
          if (hit && depth >= FREEFORM_MESH_MIN_DEPTH && (hit.contained || depth > exact.joint + 1e-6)) found.push({ a: id, b: otherId, depth, axis: hit.contained !== undefined ? p.axis : hit.axis, at: hit.at });
          continue;
        }
      }
      // Ecken, an denen zwei dünne Wände oder Balken einander um ihre halbe Dicke durchdringen, sind normale Verbindungen.
      const thinnest = Math.min(Math.min(...a.half), Math.min(...b.half)) * 2;
      const joint = Math.min(0.5 * thinnest, 0.2);
      if (p && p.depth >= OVERLAP_MIN_DEPTH && p.depth > joint + 1e-6 && (!freeform || p.depth > FREEFORM_MIN_DEPTH)) found.push({ a: id, b: otherId, depth: p.depth, axis: p.axis });
    }
  }
  found.sort((x, y) => y.depth - x.depth);
  return { overlaps: found.slice(0, limit), total: found.length, all: found.slice(0, 2000) };
}

const r = (n: number) => Math.round(n * 100) / 100;
const axisName = (v: Vec3): string => {
  const i = [Math.abs(v[0]), Math.abs(v[1]), Math.abs(v[2])];
  const k = i.indexOf(Math.max(...i));
  return ['x', 'y', 'z'][k];
};

/** Text für die KI: wer überschneidet sich mit wem und wie tief; Paare derselben Gruppen werden zusammengefasst. */
export function describeOverlaps(
  entities: Record<string, EntitySpec>,
  result: { overlaps: Overlap[]; total: number; all?: Overlap[] },
  options: { maxRows?: number; byCategory?: boolean; hidden?: number } = {},
): string {
  const maxRows = options.maxRows ?? 8;
  const name = (id: string) => entities[id]?.name || entities[id]?.ref.replace('EntitySpec.', '') || id;
  const label = (id: string) => {
    const e = entities[id];
    return e?.group ? `Gruppe „${e.groupName || 'ohne Namen'}“ (${e.group})` : `„${name(id)}“ (${id})`;
  };
  const list = result.all ?? result.overlaps;
  const groups = new Map<string, { a: string; b: string; count: number; depth: number; axis: Vec3; at?: Vec3; category: string }>();
  for (const o of list) {
    const la = label(o.a);
    const lb = label(o.b);
    const key = la < lb ? `${la}|${lb}` : `${lb}|${la}`;
    const g = groups.get(key);
    if (!g) groups.set(key, { a: la, b: lb, count: 1, depth: o.depth, axis: o.axis, at: o.at, category: options.byCategory ? pairCategory(entities, o) : '' });
    else {
      g.count += 1;
      if (o.depth > g.depth) {
        g.depth = o.depth;
        g.axis = o.axis;
        g.at = o.at;
      }
    }
  }
  const rows = [...groups.values()].sort((x, y) => y.depth - x.depth);
  const where = (at?: Vec3) => (at ? `, tiefste Stelle bei [${at.map(r).join(', ')}]` : '');
  const line = (g: (typeof rows)[number]) => `${g.a} ↔ ${g.b}: ${g.count === 1 ? '1 Paar' : `${g.count} Paare`}, bis ${r(g.depth)} m ineinander, kleinste Verschiebung entlang ${axisName(g.axis)}${where(g.at)}`;
  const shown = rows.slice(0, maxRows);
  let lines: string[];
  if (options.byCategory) {
    const byCat = new Map<string, typeof rows>();
    for (const g of shown) byCat.set(g.category, [...(byCat.get(g.category) ?? []), g]);
    lines = [...byCat].flatMap(([cat, gs]) => [`[${cat}]`, ...gs.map(line)]);
  } else lines = shown.map(line);
  const more = rows.length > maxRows ? `\n… und ${rows.length - maxRows} weitere Kombinationen (limit erhöhen, filtern oder format: "json" für die vollständige Liste)` : '';
  const hidden = options.hidden ? `, ${options.hidden} gewollte ausgeblendet` : '';
  return `ACHTUNG – Überschneidungen (${result.total} Paar${result.total === 1 ? '' : 'e'}${hidden}):\n${lines.join('\n')}${more}\nPrüfe, ob das gewollt ist (z. B. Dachbalken, der in einer Wand steckt; gewollte Paare mit check_overlaps mark_intended ausblenden). Sonst verschiebe das neue Teil oder die ganze Gruppe gezielt (update_entity mit move_by, mindestens um die genannte Tiefe entlang der Achse) statt alles zu entfernen und neu zu bauen. Steht eine Wand in der Bodenplatte, hebe sie (origin y) auf die Oberkante der Platte.`;
}

// ---------------------------------------------------------------- Spalten

/** Spalten unter dieser Breite gelten als Berührung. */
export const GAP_MIN = 0.01;
/** Nur Annäherungen bis zu diesem Abstand werden als möglicher Spalt gemeldet (weiter weg = gewollter Abstand). */
export const GAP_MAX = 0.15;

export interface Gap {
  /** Prüfendes Teil (Freiform bzw. das Teil aus `a`). */
  a: string;
  b: string;
  /** Breite des Spalts in Metern. */
  gap: number;
  at: Vec3;
  /** true = liegt nirgends an (kommt nur nahe), false = liegt teilweise an, Lücke an anderer Stelle. */
  nowhere: boolean;
}

/** Abtastpunkte eines Teils: Freiform-Netz (Ränder bzw. alle Punkte) oder Quaderkanten. */
function probesOf(e: EntitySpec): { points: Vec3[]; boundary: boolean } | null {
  if (e.ref === FREEFORM_REF) {
    const m = freeformWorldMesh(e);
    return m ? probePoints(m) : null;
  }
  const o = obbOf(e);
  return o ? { points: obbEdgePoints(o), boundary: true } : null;
}

/** Abstandsfunktion zur Oberfläche eines Teils (Freiform genau, sonst Quader). */
function distanceTo(e: EntitySpec, radius: number): ((p: Vec3) => number) | null {
  if (e.ref === FREEFORM_REF) {
    const m = freeformWorldMesh(e);
    if (m) return (p) => distPointMesh(p, m, radius);
  }
  const o = obbOf(e);
  return o ? (p) => distPointObb(p, o) : null;
}

/** Misst den Spalt zwischen Teil `a` (abgetastet) und Teil `b`. null = kein relevanter Spalt (berührt, schneidet oder liegt weiter weg). */
export function measureGap(a: EntitySpec, b: EntitySpec, tolerance = GAP_MIN, reach = GAP_MAX): Gap | null {
  const probes = probesOf(a);
  const dist = distanceTo(b, reach);
  if (!probes || !dist) return null;
  const near: { d: number; p: Vec3 }[] = [];
  for (const p of probes.points) {
    const d = dist(p);
    if (d < reach) near.push({ d, p });
  }
  if (near.length === 0) return null;
  near.sort((x, y) => x.d - y.d);
  if (near[0].d > tolerance) return { a: a.id, b: b.id, gap: near[0].d, at: near[0].p, nowhere: true };
  // Liegt an: bei offenen Rändern prüfen, ob ein nennenswerter Teil des nahen Randes trotzdem absteht.
  if (!probes.boundary) return null;
  const off = near.filter((n) => n.d > Math.max(tolerance * 2, 0.02));
  if (off.length < 3 || off.length / near.length < 0.25) return null;
  const worst = off[off.length - 1];
  return { a: a.id, b: b.id, gap: worst.d, at: worst.p, nowhere: false };
}

/** Geringster Abstand der Abtastpunkte von `a` zur Oberfläche von `b` (Infinity, wenn nichts innerhalb `reach` liegt oder nicht messbar). */
export function closestApproach(a: EntitySpec, b: EntitySpec, reach = 5): number {
  const probes = probesOf(a);
  const dist = distanceTo(b, reach);
  if (!probes || !dist) return Infinity;
  let best = Infinity;
  for (const p of probes.points) best = Math.min(best, dist(p));
  return best;
}

/**
 * Sucht mögliche Spalten zwischen Freiformen und ihren Nachbarn (mindestens ein Teil aus `checkIds`, nicht dieselbe Gruppe).
 * Paare, die sich durchdringen, werden übersprungen (das meldet `findOverlaps`).
 */
export function findGaps(entities: Record<string, EntitySpec>, order: readonly string[], checkIds: readonly string[], limit = 8): { gaps: Gap[]; total: number } {
  const check = new Set(checkIds);
  const boxes = new Map<string, Obb>();
  for (const id of order) {
    const e = entities[id];
    const o = e && obbOf(e);
    if (o) boxes.set(id, o);
  }
  const radius = (o: Obb) => Math.hypot(...o.half);
  const found: Gap[] = [];
  const seen = new Set<string>();
  for (const [id, a] of boxes) {
    const ea = entities[id];
    if (ea.ref !== FREEFORM_REF) continue;
    for (const [otherId, b] of boxes) {
      if (otherId === id || (!check.has(id) && !check.has(otherId))) continue;
      const eb = entities[otherId];
      if (ea.group && ea.group === eb.group) continue;
      const key = id < otherId ? `${id}|${otherId}` : `${otherId}|${id}`;
      if (seen.has(key)) continue;
      const d = Math.hypot(a.center[0] - b.center[0], a.center[1] - b.center[1], a.center[2] - b.center[2]);
      if (d > radius(a) + radius(b) + GAP_MAX) continue;
      seen.add(key);
      const exact = meshPenetration(ea, eb, a, b);
      if (exact?.hit && exact.hit.depth > 0.005) continue;
      const g = measureGap(ea, eb);
      if (g) found.push(g);
    }
  }
  found.sort((x, y) => y.gap - x.gap);
  return { gaps: found.slice(0, limit), total: found.length };
}

/** Text für die KI über gefundene Spalten. */
export function describeGaps(entities: Record<string, EntitySpec>, result: { gaps: Gap[]; total: number }): string {
  const name = (id: string) => `„${entities[id]?.name || entities[id]?.ref.replace('EntitySpec.', '') || id}“ (${id})`;
  const cm = (m: number) => `${Math.round(m * 100)} cm`;
  const lines = result.gaps.map((g) => (g.nowhere ? `${name(g.a)} kommt ${name(g.b)} bis auf ${cm(g.gap)} nahe, berührt es aber nirgends` : `${name(g.a)} liegt an ${name(g.b)} nur teilweise an, Lücke bis ${cm(g.gap)}`) + ` (bei [${g.at.map(r).join(', ')}])`);
  const more = result.total > result.gaps.length ? `\n… und ${result.total - result.gaps.length} weitere` : '';
  return `Hinweis – mögliche Spalten/Löcher (${result.total}):\n${lines.join('\n')}${more}\nSoll das Teil anschließen (Bogen an Wand, Kuppel auf Ring, Wandstück an Wandstück), schließe die Lücke gezielt (update_entity mit move_by oder Maße der Freiform anpassen). Gewollte Abstände kannst du ignorieren.`;
}

/** Objekte, deren Unterkante deutlich unter der Inseloberfläche (y = 0) liegt. */
export function belowSurface(entities: Record<string, EntitySpec>, ids: readonly string[], tolerance = 0.1): { id: string; depth: number }[] {
  const out: { id: string; depth: number }[] = [];
  for (const id of ids) {
    const e = entities[id];
    const o = e && obbOf(e);
    if (!o || !e || e.ref === 'EntitySpec.plane') continue;
    const lowest = o.center[1] - (o.half[0] * Math.abs(o.axes[0][1]) + o.half[1] * Math.abs(o.axes[1][1]) + o.half[2] * Math.abs(o.axes[2][1]));
    if (lowest < -tolerance) out.push({ id, depth: -lowest });
  }
  return out.sort((a, b) => b.depth - a.depth);
}

export function describeBelowSurface(entities: Record<string, EntitySpec>, list: { id: string; depth: number }[]): string {
  const name = (id: string) => entities[id]?.name || entities[id]?.ref.replace('EntitySpec.', '') || id;
  const shown = list.slice(0, 5).map((x) => `„${name(x.id)}“ (${x.id}) ${r(x.depth)} m`).join(', ');
  return `Hinweis: Diese Teile stecken unter der Inseloberfläche (y = 0): ${shown}${list.length > 5 ? ` und ${list.length - 5} weitere` : ''}. Grundformen sind um ihre Position zentriert: ein Würfel mit Höhe h steht bei y = h/2 auf dem Boden.`;
}

// ---------------------------------------------------------------- Filter, Kategorien, gewollte Paare (check_overlaps)

export type OverlapCategory = 'Struktur' | 'Möbel' | 'Natur' | 'Sonstiges';
export const OVERLAP_CATEGORIES: readonly OverlapCategory[] = ['Struktur', 'Möbel', 'Natur', 'Sonstiges'];

const CATEGORY_WORDS: Array<[OverlapCategory, RegExp]> = [
  ['Natur', /baum|busch|strauch|pflanze|blume|gras|hecke|fels|teich|tree|bush|plant|flower|rock/],
  ['Möbel', /tisch|stuhl|bett|sofa|couch|schrank|regal|bank|sessel|lampe|kommode|theke|tresen|hocker|teppich|möbel|kissen|vase|spiegel|table|chair|\bbed\b|shelf|desk|lamp/],
  ['Struktur', /wand|mauer|boden|decke|dach|platte|säule|pfeiler|balken|treppe|stufe|geländer|tür|fenster|rahmen|fundament|etage|geschoss|turm|zaun|rampe|brücke|sockel|fassade|spindel|wall|floor|roof|beam|stair|pillar|column/],
];

/** Grobe Kategorie aus Name, Gruppenname und ref (für die Gliederung der Ausgabe). */
export function categoryOf(e: EntitySpec | undefined): OverlapCategory {
  if (!e) return 'Sonstiges';
  const text = `${e.name ?? ''} ${e.groupName ?? ''} ${e.ref.replace('EntitySpec.', '')}`.toLowerCase();
  for (const [cat, re] of CATEGORY_WORDS) if (re.test(text)) return cat;
  if (e.ref === BRICK_REF) return 'Struktur';
  return 'Sonstiges';
}

/** Kategorie eines Paares, z. B. „Struktur ↔ Möbel“ (feste Reihenfolge). */
export function pairCategory(entities: Record<string, EntitySpec>, o: { a: string; b: string }): string {
  const ca = categoryOf(entities[o.a]);
  const cb = categoryOf(entities[o.b]);
  if (ca === cb) return ca;
  return OVERLAP_CATEGORIES.indexOf(ca) < OVERLAP_CATEGORIES.indexOf(cb) ? `${ca} ↔ ${cb}` : `${cb} ↔ ${ca}`;
}

/** Ablage gewollter Durchdringungen: world.extensions['cloudparty.ai.intended']. */
export const INTENDED_KEY = 'cloudparty.ai.intended';
export const MAX_INTENDED = 2000;

export interface IntendedOverlaps {
  /** Paare als „idA|idB“ (sortiert). */
  pairs: string[];
  /** Objekt- oder Gruppen-ids, deren Überschneidungen alle gewollt sind. */
  ids: string[];
}

export const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

export function readIntended(raw: unknown): IntendedOverlaps {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  return { pairs: list(o.pairs), ids: list(o.ids) };
}

/** Fügt gewollte Paare/ids hinzu (ohne Doppelte; bei Überlauf fallen die ältesten weg). */
export function mergeIntended(base: IntendedOverlaps, pairs: ReadonlyArray<readonly [string, string]>, ids: readonly string[]): IntendedOverlaps {
  const p = new Set(base.pairs);
  for (const [a, b] of pairs) p.add(pairKey(a, b));
  const i = new Set([...base.ids, ...ids]);
  return { pairs: [...p].slice(-MAX_INTENDED), ids: [...i].slice(-MAX_INTENDED) };
}

/** Ist das Paar als gewollt markiert (direkt, über ein Objekt oder über dessen Gruppe)? */
export function isIntended(entities: Record<string, EntitySpec>, intended: IntendedOverlaps, o: { a: string; b: string }): boolean {
  if (intended.pairs.length === 0 && intended.ids.length === 0) return false;
  // Jede Seite zählt als Objekt-id und, falls vorhanden, als Gruppen-id.
  const keys = (id: string) => (entities[id]?.group ? [id, entities[id].group as string] : [id]);
  const ids = new Set(intended.ids);
  if (keys(o.a).some((k) => ids.has(k)) || keys(o.b).some((k) => ids.has(k))) return true;
  const pairs = new Set(intended.pairs);
  return keys(o.a).some((ka) => keys(o.b).some((kb) => pairs.has(pairKey(ka, kb))));
}

export interface OverlapRow {
  a: string;
  b: string;
  nameA: string;
  nameB: string;
  groupA?: string;
  groupB?: string;
  depth: number;
  axis: string;
  category: string;
  at?: Vec3;
}

/** Vollständige Liste für die JSON-Ausgabe. */
export function overlapRows(entities: Record<string, EntitySpec>, list: readonly Overlap[]): OverlapRow[] {
  const name = (id: string) => entities[id]?.name || entities[id]?.ref.replace('EntitySpec.', '') || id;
  return list.map((o) => ({
    a: o.a,
    b: o.b,
    nameA: name(o.a),
    nameB: name(o.b),
    ...(entities[o.a]?.group ? { groupA: entities[o.a].group } : {}),
    ...(entities[o.b]?.group ? { groupB: entities[o.b].group } : {}),
    depth: r(o.depth),
    axis: axisName(o.axis),
    category: pairCategory(entities, o),
    ...(o.at ? { at: [r(o.at[0]), r(o.at[1]), r(o.at[2])] as Vec3 } : {}),
  }));
}

/** Liegt die Mitte des Objekts in der Box [[min], [max]]? */
export function insideBox(e: EntitySpec, box: readonly [Vec3, Vec3]): boolean {
  const c = obbOf(e)?.center ?? e.transform.pos;
  return c.every((v, i) => v >= box[0][i] && v <= box[1][i]);
}
