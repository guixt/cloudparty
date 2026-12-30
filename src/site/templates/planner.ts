/**
 * Platzsuche für Raumvorlagen: stellt Zusammenstellungen (Suites) an Wände oder frei in den Raum, ohne Überschneidung,
 * mit freien Türen und Bewegungsflächen. Nach jedem Möbel wird geprüft, dass alle Türen und alle Bewegungsflächen
 * zu Fuß erreichbar bleiben (Raster-Flutung mit Personenbreite). Gleicher Startwert = gleiches Ergebnis.
 */
import { pointInPolygon, polygonArea, polygonBounds } from '../../../shared/site';
import type { Vec2 } from '../../../shared/freeform/types';
import { anchorToWorld, doorArea, edgeDistance, rectCorners, rectInPolygon, rectOf, rectsOverlap, roomCenter, wallsOf, windowArea, type DoorArea, type Wall, type WindowArea } from './geometry';
import type { Anchor, Layout, LocalRect, Obstacle, Part, Piece, PlacedPiece, Rect, Room, Suite, SuiteItem } from './types';

/** Halbe Durchgangsbreite (0,7 m), in engen Räumen schrittweise schmaler. */
const PASS_RADII = [0.35, 0.3, 0.25];
/** Unter dieser Fläche (m²) genügen von vornherein 0,6 m. */
const SMALL_ROOM = 5.5;
/** Alles, was höher beginnt, stört beim Gehen nicht. */
export const HEAD = 1.95;
const WALL_GAP = 0.02;

export function makeRng(seed: number): () => number {
  let s = (Math.floor(seed) ^ 0x9e3779b9) >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Candidate {
  anchor: Anchor;
  wall: Wall | null;
  /** Lage entlang der Wand (Mitte der Zusammenstellung), 0…1. */
  along: number;
}
export type Score = (c: Candidate) => number;

interface Solid {
  rect: Rect;
  y0: number;
  y1: number;
}
/** Bis zu dieser Höhe dürfen Teile vor einem Fenster stehen (wie LOW_FURNITURE in src/site/core/windows.ts). */
const LOW = 1.2;
/** Grundfläche und Höhe eines Möbelteils, lokal zum Möbel (Bögen und Lampenlicht vernachlässigt). */
function partBox(p: Part): (LocalRect & { y0: number; y1: number }) | null {
  const s = p.shape;
  const span = (list: number[]) => [Math.min(...list), Math.max(...list)];
  const make = (x: number[], z: number[], h: number[]) => ({ x: p.pos[0] + (x[0] + x[1]) / 2, z: p.pos[2] + (z[0] + z[1]) / 2, w: x[1] - x[0], d: z[1] - z[0], y0: p.pos[1] + h[0], y1: p.pos[1] + h[1] });
  if (s.kind === 'light') return null;
  if (s.kind === 'extrude') return make(span(s.outline.map((q) => q.p[0])), span(s.outline.map((q) => q.p[1])), [0, s.height]);
  if (s.kind === 'profile') return make([-s.height / 2, s.height / 2], span(s.outline.map((q) => q[0])), span(s.outline.map((q) => q[1])));
  if (s.kind === 'lathe') {
    const r = Math.max(...s.profile.map((q) => q[0]));
    return make([-r, r], [-r, r], span(s.profile.map((q) => q[1])));
  }
  const [w, h, d] = s.size;
  return make([-w / 2, w / 2], [-d / 2, d / 2], [0, h]);
}
const isThin = (p: Piece) => p.d <= 0.12 && p.y0 > 0.3;
const walkable = (s: Solid) => s.y0 >= HEAD || s.y1 <= 0.05;

export class Planner {
  readonly walls: Wall[];
  readonly doors: DoorArea[];
  private readonly windows: WindowArea[];
  readonly center: Vec2;
  readonly area: number;
  readonly pieces: PlacedPiece[] = [];
  readonly skipped: string[] = [];
  readonly notes: string[] = [];
  readonly rng: () => number;
  private solids: Solid[];
  private clears: Rect[] = [];
  private grid: { x0: number; z0: number; step: number; nx: number; nz: number; free: Uint8Array } | null = null;
  private radius = PASS_RADII[0];
  private seeds: number[] = [];
  private needDoors: number[][] = [];

  constructor(readonly room: Room, seed: number) {
    this.rng = makeRng(seed);
    this.walls = wallsOf(room.polygon);
    this.doors = room.doors.flatMap((d) => doorArea(d, this.walls) ?? []);
    this.windows = (room.windows ?? []).flatMap((w) => windowArea(w, this.walls) ?? []);
    this.center = roomCenter(room.polygon);
    this.area = Math.abs(polygonArea(room.polygon));
    this.solids = (room.obstacles ?? []).map((o: Obstacle) => ({ rect: o.rect, y0: o.y0, y1: o.y1 }));
    this.initGrid();
  }

  /** Abstand zur nächsten Tür (ohne Türen: groß). */
  doorDistance(p: Vec2): number {
    return Math.min(10, ...this.doors.map((d) => Math.hypot(p[0] - d.at[0], p[1] - d.at[1])));
  }

  // ---------------------------------------------------------------- Erreichbarkeit

  /** Halbe Breite abzüglich einer halben Zelle, damit ein genau passender Gang im Raster nicht verloren geht. */
  private margin(step: number): number {
    return this.radius - step / 2 - 0.01;
  }
  private initGrid(): void {
    const { polygon } = this.room;
    const { min, max } = polygonBounds(polygon);
    const w = max[0] - min[0];
    const d = max[1] - min[1];
    const step = Math.max(0.08, Math.min(0.3, Math.sqrt(w * d) / 90));
    const nx = Math.ceil(w / step);
    const nz = Math.ceil(d / step);
    for (const radius of PASS_RADII.slice(this.area < SMALL_ROOM ? 1 : 0)) {
      this.radius = radius;
      const free = new Uint8Array(nx * nz);
      let any = false;
      for (let k = 0; k < nz; k++)
        for (let i = 0; i < nx; i++) {
          const p: Vec2 = [min[0] + (i + 0.5) * step, min[1] + (k + 0.5) * step];
          if (pointInPolygon(p, polygon) && edgeDistance(p, polygon) >= this.margin(step)) {
            free[k * nx + i] = 1;
            any = true;
          }
        }
      this.grid = any ? { x0: min[0], z0: min[1], step, nx, nz, free } : null;
      if (!this.grid) continue;
      for (const s of this.solids) if (!walkable(s)) this.block(this.grid.free, s.rect);
      const reach = this.doors.map((dr) => this.cellsIn({ ...dr.rect, hw: Math.max(0.1, dr.rect.hw), hd: dr.rect.hd + 0.1 }, this.grid!.free));
      this.seeds = reach.find((r) => r.length > 0) ?? [];
      if (this.seeds.length > 0 || this.doors.length === 0) {
        // Nur Türen verlangen, die schon im leeren Raum erreichbar sind.
        const seen = this.flood(this.grid.free);
        this.needDoors = reach.filter((r) => r.some((c) => seen?.[c]));
        return;
      }
    }
  }
  private eachCell(r: Rect, grow: number, visit: (index: number) => void): void {
    const g = this.grid;
    if (!g) return;
    const c = rectCorners(r, grow);
    const i0 = Math.max(0, Math.floor((Math.min(...c.map((p) => p[0])) - g.x0) / g.step));
    const i1 = Math.min(g.nx - 1, Math.floor((Math.max(...c.map((p) => p[0])) - g.x0) / g.step));
    const k0 = Math.max(0, Math.floor((Math.min(...c.map((p) => p[1])) - g.z0) / g.step));
    const k1 = Math.min(g.nz - 1, Math.floor((Math.max(...c.map((p) => p[1])) - g.z0) / g.step));
    const cos = Math.cos((r.yaw * Math.PI) / 180);
    const sin = Math.sin((r.yaw * Math.PI) / 180);
    for (let k = k0; k <= k1; k++)
      for (let i = i0; i <= i1; i++) {
        const dx = g.x0 + (i + 0.5) * g.step - r.x;
        const dz = g.z0 + (k + 0.5) * g.step - r.z;
        if (Math.abs(dx * cos - dz * sin) <= r.hw + grow && Math.abs(dx * sin + dz * cos) <= r.hd + grow) visit(k * g.nx + i);
      }
  }
  private block(free: Uint8Array, r: Rect): void {
    this.eachCell(r, this.margin(this.grid?.step ?? 0), (c) => {
      free[c] = 0;
    });
  }
  private cellsIn(r: Rect, free: Uint8Array): number[] {
    const out: number[] = [];
    this.eachCell(r, 0, (c) => {
      if (free[c]) out.push(c);
    });
    return out;
  }
  private flood(free: Uint8Array, start = this.seeds): Uint8Array | null {
    const g = this.grid;
    const queue = start.filter((c) => free[c]);
    if (!g || queue.length === 0) return null;
    const seen = new Uint8Array(free.length);
    for (const c of queue) seen[c] = 1;
    for (let head = 0; head < queue.length; head++) {
      const c = queue[head];
      const i = c % g.nx;
      const next = [i > 0 ? c - 1 : -1, i < g.nx - 1 ? c + 1 : -1, c - g.nx, c + g.nx];
      for (const n of next) {
        if (n < 0 || n >= free.length || seen[n] || !free[n]) continue;
        seen[n] = 1;
        queue.push(n);
      }
    }
    return seen;
  }
  /** Bleiben Türen und alle Bewegungsflächen (alte und neue) erreichbar, wenn die neuen Rechtecke dazukommen? */
  private reachable(solids: Solid[], clears: Rect[]): boolean {
    const g = this.grid;
    if (!g) return true;
    const blocking = solids.filter((s) => !walkable(s));
    const free = g.free.slice();
    for (const s of blocking) this.block(free, s.rect);
    const all = [...this.clears, ...clears].map((r) => {
      const cells: number[] = [];
      this.eachCell(r, 0.12, (c) => {
        if (free[c]) cells.push(c);
      });
      return cells;
    });
    // Ohne Türen genügt es, dass alle Bewegungsflächen miteinander verbunden sind.
    const seen = this.flood(free, this.doors.length > 0 ? this.seeds : (all[0] ?? []));
    if (!seen) return this.doors.length > 0 ? this.needDoors.length === 0 : all.length === 0;
    const ok = (cells: number[]) => cells.some((c) => seen[c]);
    return this.needDoors.every(ok) && all.every(ok);
  }

  // ---------------------------------------------------------------- Prüfen und Setzen

  private itemAnchor(a: Anchor, it: SuiteItem): Anchor {
    const [x, z] = anchorToWorld(a, it.x, it.z);
    return { x, z, yaw: a.yaw + (it.yaw ?? 0) };
  }
  /** Teile, die vor einem Fenster über dessen Unterkante ragen. */
  private atWindow(piece: Piece, a: Anchor): Part[] {
    if (this.windows.length === 0 || piece.airy || piece.flat) return [];
    const whole = rectOf(a, { x: 0, z: 0, w: piece.w, d: piece.d });
    const wins = this.windows.filter((w) => piece.y1 > w.y0 + 0.05 && piece.y0 < w.y1 && rectsOverlap(whole, w.rect));
    if (wins.length === 0) return [];
    return piece.parts.filter((p) => {
      const b = partBox(p);
      return !!b && wins.some((w) => b.y1 > w.y0 + 0.05 && b.y0 < w.y1 - 0.05 && rectsOverlap(rectOf(a, b), w.rect));
    });
  }
  /** Verdeckt ein Teil das Fenster wirklich? Niedriges, Dünnes (Armatur, Stange) und Glas nicht. */
  private covers(p: Part): boolean {
    const b = partBox(p);
    return !!b && !p.notAtWindow && b.y1 > LOW && Math.max(b.w, b.d) >= 0.1 && (p.material?.alpha ?? 1) > 0.5;
  }
  private fits(piece: Piece, a: Anchor): boolean {
    const rect = rectOf(a, { x: 0, z: 0, w: piece.w, d: piece.d });
    if (piece.y1 > this.room.height - 0.02 || !rectInPolygon(rect, this.room.polygon)) return false;
    if (piece.flat) return !this.doors.some((d) => rectsOverlap(rect, d.rect));
    if (piece.y0 < 2.1 && this.doors.some((d) => rectsOverlap(rect, d.rect))) return false;
    if (this.atWindow(piece, a).some((p) => this.covers(p))) return false;
    if (this.solids.some((s) => piece.y0 < s.y1 - 0.01 && piece.y1 > s.y0 + 0.01 && rectsOverlap(rect, s.rect))) return false;
    if (piece.y0 < HEAD && !isThin(piece) && this.clears.some((c) => rectsOverlap(rect, c))) return false;
    return (piece.clear ?? []).every((c) => {
      const r = rectOf(a, c);
      return rectInPolygon(r, this.room.polygon) && !this.solids.some((s) => !walkable(s) && !(s.rect.hd <= 0.06 && s.y0 > 0.3) && rectsOverlap(r, s.rect));
    });
  }
  /** Welche Möbel der Zusammenstellung passen hier? null = ein Pflichtteil passt nicht. */
  private trial(suite: Suite, anchor: Anchor): PlacedPiece[] | null {
    const out: PlacedPiece[] = [];
    for (const it of suite.items) {
      const a = this.itemAnchor(anchor, it);
      if (this.fits(it.piece, a)) out.push({ piece: it.piece, anchor: a, rect: rectOf(a, { x: 0, z: 0, w: it.piece.w, d: it.piece.d }) });
      else if (!it.optional) return null;
    }
    return out;
  }
  private commit(list: PlacedPiece[]): boolean {
    const solids = list.filter((p) => !p.piece.flat).map((p) => ({ rect: p.rect, y0: p.piece.y0, y1: p.piece.y1 }));
    const clears = list.flatMap((p) => (p.piece.clear ?? []).map((c) => rectOf(p.anchor, c)));
    if (!this.reachable(solids, clears)) return false;
    this.solids.push(...solids);
    this.clears.push(...clears);
    if (this.grid) for (const s of solids) if (!walkable(s)) this.block(this.grid.free, s.rect);
    this.pieces.push(...list);
    return true;
  }
  private extents(suite: Suite, all: boolean): { x0: number; x1: number } {
    const ext = suite.items.filter((it) => all || !it.optional).map((it) => {
      const a = ((it.yaw ?? 0) * Math.PI) / 180;
      const h = (Math.abs(Math.cos(a)) * it.piece.w + Math.abs(Math.sin(a)) * it.piece.d) / 2;
      return [it.x - h, it.x + h];
    });
    return { x0: Math.min(...ext.map((e) => e[0])), x1: Math.max(...ext.map((e) => e[1])) };
  }
  private wallCandidates(suite: Suite): Candidate[] {
    const out: Candidate[] = [];
    const must = this.extents(suite, false);
    const full = this.extents(suite, true);
    for (const wall of this.walls) {
      if (suite.depth !== undefined && Math.abs(this.depthOf(wall) - suite.depth) > 0.02) continue;
      const at = (t: number, gap = WALL_GAP): Candidate => ({ anchor: { x: wall.a[0] + wall.u[0] * t + wall.n[0] * gap, z: wall.a[1] + wall.u[1] * t + wall.n[1] * gap, yaw: wall.yaw }, wall, along: wall.len > 0 ? t / wall.len : 0.5 });
      const t0 = -must.x0 + WALL_GAP;
      const t1 = wall.len - must.x1 - WALL_GAP;
      if (suite.corner) {
        if (t1 < t0) continue;
        if (suite.corner === 'start' && wall.startCorner) out.push(at(t0));
        if (suite.corner === 'end' && wall.endCorner) out.push(at(t1));
        continue;
      }
      if (t1 < t0) {
        // Kurze Wandstücke (runde Räume): so weit in den Raum rücken, bis es passt.
        for (let gap = 0.05; gap <= 0.8; gap += 0.05) {
          const c = at(wall.len / 2, gap);
          if (!this.trial(suite, c.anchor)) continue;
          out.push(c);
          break;
        }
        continue;
      }
      const ts = new Set([t0, t1, (t0 + t1) / 2, wall.len / 2]);
      for (const t of [-full.x0 + WALL_GAP, wall.len - full.x1 - WALL_GAP]) ts.add(t);
      const step = Math.max(0.1, (t1 - t0) / 120);
      for (let t = t0 + step; t < t1; t += step) ts.add(t);
      for (const t of ts) if (t >= t0 - 1e-6 && t <= t1 + 1e-6) out.push(at(t));
    }
    return out;
  }
  /** Steht etwas auf einem schon liegenden Teppich? Sieht zufällig aus, deshalb schlechter bewertet. */
  private onRug(list: PlacedPiece[]): boolean {
    return this.pieces.some((r) => r.piece.flat && list.some((q) => q.piece.y0 < 0.05 && rectsOverlap(q.rect, r.rect)));
  }
  private tryCandidates(suite: Suite, cands: Candidate[], score: Score): PlacedPiece[] | null {
    const list = cands
      .flatMap((c) => {
        const pieces = this.trial(suite, c.anchor);
        return pieces ? [{ pieces, s: score(c) + pieces.length * 1.5 - (this.onRug(pieces) ? 4 : 0) - (pieces.some((q) => this.atWindow(q.piece, q.anchor).length > 0) ? 2 : 0) + this.rng() * 0.4 }] : [];
      })
      .sort((a, b) => b.s - a.s);
    for (const c of list.slice(0, 60)) if (this.commit(c.pieces)) return c.pieces;
    return null;
  }
  private report(name: string, suites: Suite[], got: PlacedPiece[] | null, extra: boolean): void {
    if (got) {
      const used = suites.find((s) => got.every((g) => s.items.some((i) => i.piece === g.piece)));
      for (const it of used?.items ?? []) if (it.optional && !it.piece.flat && !got.some((g) => g.piece === it.piece)) this.skipped.push(it.piece.name);
    } else if (!extra) this.skipped.push(name);
  }

  /** Stellt die erste passende Variante an eine Wand (beste Bewertung zuerst). `extra` = Beiwerk, Fehlen wird nicht gemeldet. */
  atWall(name: string, variants: Suite[], score: Score, extra = false): PlacedPiece[] | null {
    let got: PlacedPiece[] | null = null;
    for (const s of variants) if ((got = this.tryCandidates(s, this.wallCandidates(s), score))) break;
    this.report(name, variants, got, extra);
    return got;
  }
  /** Stellt die erste passende Variante frei in den Raum (Raster, ausgerichtet an der längsten Wand). */
  inRoom(name: string, variants: Suite[], score: Score, extra = false): PlacedPiece[] | null {
    const { min, max } = polygonBounds(this.room.polygon);
    const step = Math.max(0.15, Math.max(max[0] - min[0], max[1] - min[1]) / 45);
    const base = this.mainWall().yaw;
    let got: PlacedPiece[] | null = null;
    for (const s of variants) {
      const cands: Candidate[] = [];
      for (const yaw of [base, base + 90]) {
        cands.push({ anchor: { x: this.center[0], z: this.center[1], yaw }, wall: null, along: 0.5 });
        for (let x = min[0] + step / 2; x < max[0]; x += step) for (let z = min[1] + step / 2; z < max[1]; z += step) cands.push({ anchor: { x, z, yaw }, wall: null, along: 0.5 });
      }
      if ((got = this.tryCandidates(s, cands, score))) break;
    }
    this.report(name, variants, got, extra);
    return got;
  }
  /** Stellt eine Zusammenstellung an einen der genannten Orte. */
  atSpots(suite: Suite, spots: Anchor[]): PlacedPiece[] | null {
    return this.tryCandidates(suite, spots.map((anchor) => ({ anchor, wall: null, along: 0.5 })), () => 0);
  }
  /** Raumtiefe vor der Mitte einer Wand. */
  depthOf(wall: Wall): number {
    const m: Vec2 = [wall.a[0] + (wall.u[0] * wall.len) / 2, wall.a[1] + (wall.u[1] * wall.len) / 2];
    let best = Infinity;
    for (const w of this.walls) {
      const facing = wall.n[0] * w.n[0] + wall.n[1] * w.n[1];
      if (w === wall || facing > -1e-6) continue;
      const s = -((m[0] - w.a[0]) * w.n[0] + (m[1] - w.a[1]) * w.n[1]) / facing;
      const t = (m[0] + wall.n[0] * s - w.a[0]) * w.u[0] + (m[1] + wall.n[1] * s - w.a[1]) * w.u[1];
      if (s > 0.01 && t >= -1e-6 && t <= w.len + 1e-6) best = Math.min(best, s);
    }
    return best;
  }
  /** Ein Möbel genau an einen Punkt (nur wenn es passt). */
  exact(piece: Piece, anchor: Anchor): PlacedPiece[] | null {
    const t = this.trial({ items: [{ piece, x: 0, z: 0 }] }, anchor);
    return t && this.commit(t) ? t : null;
  }
  mainWall(): Wall {
    return this.walls.reduce((a, b) => (b.len > a.len + 1e-6 ? b : a));
  }
  /** Füllt den Raum mit gleichen Zusammenstellungen im Raster; probiert Versätze und beide Ausrichtungen. Gibt die Anzahl zurück. */
  fill(make: (index: number) => Suite, pitch: Vec2, max: number, keep?: (a: Anchor) => boolean): number {
    if (max <= 0) return 0;
    const { min, max: hi } = polygonBounds(this.room.polygon);
    const reach = Math.hypot(hi[0] - min[0], hi[1] - min[1]) / 2;
    const mid: Anchor = { x: (min[0] + hi[0]) / 2, z: (min[1] + hi[1]) / 2, yaw: 0 };
    const probe = make(0);
    let best: Anchor[] = [];
    for (const turn of [0, 90]) {
      const frame = { ...mid, yaw: this.mainWall().yaw + turn };
      const nu = Math.ceil(reach / pitch[0]) + 1;
      const nv = Math.ceil(reach / pitch[1]) + 1;
      for (let ou = 0; ou < 6; ou++)
        for (let ov = 0; ov < 6; ov++) {
          const list: Anchor[] = [];
          for (let k = -nv; k <= nv; k++)
            for (let i = -nu; i <= nu; i++) {
              const [x, z] = anchorToWorld(frame, (i + ou / 6) * pitch[0], (k + ov / 6) * pitch[1]);
              const a = { x, z, yaw: frame.yaw };
              if ((!keep || keep(a)) && this.trial(probe, a)) list.push(a);
            }
          if (list.length > best.length) best = list;
        }
    }
    best.sort((a, b) => Math.hypot(a.x - this.center[0], a.z - this.center[1]) - Math.hypot(b.x - this.center[0], b.z - this.center[1]));
    let n = 0;
    for (const a of best) {
      if (n >= max) break;
      const t = this.trial(make(n), a);
      if (t && this.commit(t)) n += 1;
    }
    return n;
  }
  result(): Layout {
    const count = new Map<string, number>();
    for (const s of this.skipped) count.set(s, (count.get(s) ?? 0) + 1);
    const pieces = this.pieces.map((q) => {
      const drop = new Set(this.atWindow(q.piece, q.anchor).filter((p) => p.notAtWindow));
      return drop.size > 0 ? { ...q, piece: { ...q.piece, parts: q.piece.parts.filter((p) => !drop.has(p)) } } : q;
    });
    return { pieces, skipped: [...count].map(([s, n]) => (n > 1 ? `${n}× ${s}` : s)), notes: this.notes };
  }
}
