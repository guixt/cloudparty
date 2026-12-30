/**
 * Parallelkurven von Grundriss-Pfaden (reine Rechnung). Gerade Stücke werden seitlich verschoben, Bögen konzentrisch
 * versetzt (Radius ± Versatz, Pfeilhöhe im selben Verhältnis). Außenecken bekommen eine Gehrung, sehr spitze Außenecken
 * werden abgeschnitten; Innenecken zwischen zwei Geraden werden auf ihren Schnittpunkt gekürzt.
 * Versatz positiv = links in Laufrichtung (wie `bulge`), also bei Richtung +x die Seite +z.
 */
import { arcBetween } from './path';
import type { PathPoint, Vec2 } from './types';

/** Ab diesem Verhältnis Gehrungslänge / Versatz wird die Ecke abgeschnitten (entspricht einer Richtungsänderung von 120°). */
export const MITER_LIMIT = 2;
/** Kleinster Radius eines versetzten Bogens in m (darunter fällt der Bogen in sich zusammen). */
export const MIN_OFFSET_RADIUS = 0.01;

export class OffsetError extends Error {}

interface Piece {
  a: Vec2;
  b: Vec2;
  bulge: number;
  /** Tangente am Anfang und Ende (Länge 1). */
  tin: Vec2;
  tout: Vec2;
  straight: boolean;
  /** Nur bei Bögen: Mitte, Radius, Seite (Vorzeichen von bulge) und überstrichener Winkel. */
  arc?: { c: Vec2; r: number; sgn: number; angle: number };
}

const EPS = 1e-7;
const dist = (p: Vec2, q: Vec2) => Math.hypot(p[0] - q[0], p[1] - q[1]);
const rot = (d: Vec2, th: number): Vec2 => [d[0] * Math.cos(th) - d[1] * Math.sin(th), d[0] * Math.sin(th) + d[1] * Math.cos(th)];
const cross = (u: Vec2, v: Vec2) => u[0] * v[1] - u[1] * v[0];

/** Aufeinanderfolgende Doppelpunkte entfernen (bei geschlossenem Pfad auch den Schlusspunkt). */
function clean(points: PathPoint[], closed: boolean): PathPoint[] {
  const out: PathPoint[] = [];
  for (const q of points) {
    const last = out[out.length - 1];
    if (last && dist(last.p, q.p) < 1e-9) continue;
    out.push(q);
  }
  while (closed && out.length > 1 && dist(out[0].p, out[out.length - 1].p) < 1e-9) out.pop();
  return out;
}

/** Ein Segment um `d` versetzen. */
function offsetPiece(a: Vec2, b: Vec2, bulge: number, d: number): Piece {
  const c = dist(a, b);
  const dir: Vec2 = [(b[0] - a[0]) / c, (b[1] - a[1]) / c];
  const arc = arcBetween(a, b, bulge);
  if (arc.radius === Infinity) {
    const n: Vec2 = [-dir[1], dir[0]];
    return { a: [a[0] + n[0] * d, a[1] + n[1] * d], b: [b[0] + n[0] * d, b[1] + n[1] * d], bulge: 0, tin: dir, tout: dir, straight: true };
  }
  const sgn = Math.sign(bulge);
  // Scheitel – Mitte zeigt bei bulge > 0 nach links: links versetzen vergrößert dann den Radius.
  const r2 = arc.radius + sgn * d;
  if (r2 < MIN_OFFSET_RADIUS) throw new OffsetError(`Versatz ${d} m ist größer als der Bogenradius ${Math.round(arc.radius * 100) / 100} m auf der Innenseite.`);
  const k = r2 / arc.radius;
  const scale = (p: Vec2): Vec2 => [arc.center[0] + (p[0] - arc.center[0]) * k, arc.center[1] + (p[1] - arc.center[1]) * k];
  return { a: scale(a), b: scale(b), bulge: bulge * k, tin: rot(dir, (sgn * arc.angle) / 2), tout: rot(dir, (-sgn * arc.angle) / 2), straight: false, arc: { c: arc.center, r: r2, sgn, angle: arc.angle } };
}

/** Lage von X auf dem Stück als Anteil 0 … 1 (Gerade: Projektion; Bogen: überstrichener Winkel). */
function fractionOn(piece: Piece, X: Vec2): number {
  if (!piece.arc) {
    const len = dist(piece.a, piece.b);
    return len < 1e-12 ? 0 : ((X[0] - piece.a[0]) * piece.tin[0] + (X[1] - piece.a[1]) * piece.tin[1]) / len;
  }
  const { c, sgn, angle } = piece.arc;
  const a0 = Math.atan2(piece.a[1] - c[1], piece.a[0] - c[0]);
  const phi = Math.atan2(X[1] - c[1], X[0] - c[0]);
  let delta = (a0 - phi) * sgn; // Bögen laufen mit ang = a0 − sgn·θ·t (wie in path.ts)
  delta = ((delta % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  if (delta > angle + 1e-9 && delta > Math.PI + angle / 2) delta -= 2 * Math.PI; // knapp vor dem Anfang
  return delta / angle;
}

/** Schnittpunkte der Trägerkurven (Gerade/Kreis) zweier Stücke. */
function curveHits(p: Piece, q: Piece): Vec2[] {
  if (!p.arc && !q.arc) {
    const h = intersect(p.a, p.tin, q.a, q.tin);
    return h ? [[p.a[0] + p.tin[0] * h.u, p.a[1] + p.tin[1] * h.u]] : [];
  }
  if (p.arc && q.arc) {
    const { c: c1, r: r1 } = p.arc;
    const { c: c2, r: r2 } = q.arc;
    const D = dist(c1, c2);
    if (D < 1e-12 || D > r1 + r2 || D < Math.abs(r1 - r2)) return [];
    const x = (D * D + r1 * r1 - r2 * r2) / (2 * D);
    const h = Math.sqrt(Math.max(0, r1 * r1 - x * x));
    const u: Vec2 = [(c2[0] - c1[0]) / D, (c2[1] - c1[1]) / D];
    const m: Vec2 = [c1[0] + u[0] * x, c1[1] + u[1] * x];
    return [[m[0] - u[1] * h, m[1] + u[0] * h], [m[0] + u[1] * h, m[1] - u[0] * h]];
  }
  const line = p.arc ? q : p;
  const { c, r } = (p.arc ?? q.arc)!;
  const t = line.tin;
  const w: Vec2 = [line.a[0] - c[0], line.a[1] - c[1]];
  const B = w[0] * t[0] + w[1] * t[1];
  const C = w[0] * w[0] + w[1] * w[1] - r * r;
  const disc = B * B - C;
  if (disc < 0) return [];
  const sq = Math.sqrt(disc);
  return [-B - sq, -B + sq].map((s): Vec2 => [line.a[0] + t[0] * s, line.a[1] + t[1] * s]);
}

/** Bulge eines Teilbogens mit Winkel `angle` auf dem Kreis des Stücks. */
function partBulge(piece: Piece, angle: number): number {
  const { r, sgn } = piece.arc!;
  return sgn * r * (1 - Math.cos(angle / 2));
}

/** Innenecke: beide Stücke bis zu ihrem Schnittpunkt kürzen; false, wenn es keinen passenden gibt. */
function trimInner(prev: Piece, next: Piece): boolean {
  let best: { X: Vec2; fp: number; fn: number } | undefined;
  for (const X of curveHits(prev, next)) {
    const fp = fractionOn(prev, X);
    const fn = fractionOn(next, X);
    if (fp <= 1e-9 || fp > 1 + 1e-9 || fn < -1e-9 || fn >= 1 - 1e-9) continue;
    if (!best || fp > best.fp) best = { X, fp, fn };
  }
  if (!best) return false;
  const { X, fp, fn } = best;
  if (prev.arc) prev.bulge = partBulge(prev, prev.arc.angle * fp);
  if (next.arc) next.bulge = partBulge(next, next.arc.angle * (1 - fn));
  prev.b = [X[0], X[1]];
  next.a = [X[0], X[1]];
  return true;
}

/** Schnitt der Geraden p + t1·u und q + t2·v; liefert u, v oder null bei Parallelen. */
function intersect(p: Vec2, t1: Vec2, q: Vec2, t2: Vec2): { u: number; v: number } | null {
  const den = cross(t1, t2);
  if (Math.abs(den) < 1e-9) return null;
  const w: Vec2 = [q[0] - p[0], q[1] - p[1]];
  return { u: cross(w, t2) / den, v: cross(w, t1) / den };
}

/**
 * Versetzt einen Pfad um `d` Meter (positiv = links). Ergebnis hat dieselbe Form wie die Eingabe (`bulge` = Pfeilhöhe
 * zum nächsten Punkt). Wirft `OffsetError`, wenn ein Bogen auf der Innenseite zusammenfällt.
 */
export function offsetPath(points: PathPoint[], d: number, closed = false): PathPoint[] {
  const src = clean(points, closed);
  if (src.length < 2) throw new OffsetError('Der Pfad braucht mindestens 2 verschiedene Punkte.');
  if (closed && src.length < 3) throw new OffsetError('Ein geschlossener Pfad braucht mindestens 3 Punkte.');
  const n = src.length;
  const segCount = closed ? n : n - 1;
  const pieces: Piece[] = [];
  for (let j = 0; j < segCount; j++) pieces.push(offsetPiece(src[j].p, src[(j + 1) % n].p, Number.isFinite(src[j].bulge) ? (src[j].bulge as number) : 0, d));
  if (Math.abs(d) < EPS) return src.map((q) => ({ p: [q.p[0], q.p[1]], ...(q.bulge ? { bulge: q.bulge } : {}) }));

  // Ecken: Zusatzpunkte nach Segment j (Verbindung zu Segment j + 1).
  const extra: Vec2[][] = pieces.map(() => []);
  const joints = closed ? segCount : segCount - 1;
  for (let j = 0; j < joints; j++) {
    const prev = pieces[j];
    const next = pieces[(j + 1) % segCount];
    const P = prev.b;
    const Q = next.a;
    if (dist(P, Q) < 1e-6) continue;
    const turn = cross(prev.tout, next.tin);
    const hit = intersect(P, prev.tout, Q, next.tin);
    if (!hit) continue; // gegenläufig parallel: direkt verbinden
    const outer = Math.sign(turn) * Math.sign(d) < 0;
    if (outer) {
      const cosHalf = Math.sqrt(Math.max(0, (1 + (prev.tout[0] * next.tin[0] + prev.tout[1] * next.tin[1])) / 2));
      if (cosHalf > 1 / MITER_LIMIT && hit.u >= 0) {
        extra[j].push([P[0] + prev.tout[0] * hit.u, P[1] + prev.tout[1] * hit.u]);
      } else {
        // sehr spitze Ecke: abschneiden (je Seite um |d| verlängern)
        const L = Math.abs(d);
        extra[j].push([P[0] + prev.tout[0] * L, P[1] + prev.tout[1] * L], [Q[0] - next.tin[0] * L, Q[1] - next.tin[1] * L]);
      }
      // Gerade Nachbarn direkt bis zur Gehrung verlängern (keine überflüssigen Zwischenpunkte).
      const pts = extra[j];
      if (prev.straight) prev.b = [pts[0][0], pts[0][1]];
      if (next.straight) next.a = [pts[pts.length - 1][0], pts[pts.length - 1][1]];
    } else {
      // Innenecke: beide Stücke (Gerade oder Bogen) bis zum Schnittpunkt kürzen; ohne Schnitt direkt verbinden.
      trimInner(prev, next);
    }
  }

  const out: PathPoint[] = [];
  const to = (p: Vec2, bulge = 0) => {
    const last = out[out.length - 1];
    if (dist(last.p, p) < 1e-6) return;
    if (bulge) last.bulge = bulge;
    else delete last.bulge;
    out.push({ p: [p[0], p[1]] });
  };
  out.push({ p: [pieces[0].a[0], pieces[0].a[1]] });
  pieces.forEach((piece, j) => {
    to(piece.a);
    to(piece.b, piece.bulge);
    for (const q of extra[j]) to(q);
  });
  if (closed) {
    to(pieces[0].a);
    if (out.length > 1 && dist(out[0].p, out[out.length - 1].p) < 1e-6) out.pop();
  }
  return out;
}

/** Rundet einen Pfad (Standard 2 Nachkommastellen) und schreibt Punkte ohne Bogen kompakt als [x, z]. */
export function compactPath(points: PathPoint[], digits = 2): Array<Vec2 | { p: Vec2; bulge: number }> {
  const f = 10 ** digits;
  const r = (v: number) => Math.round(v * f) / f + 0;
  return points.map((q) => {
    const p: Vec2 = [r(q.p[0]), r(q.p[1])];
    const b = q.bulge ? r(q.bulge) : 0;
    return b ? { p, bulge: b } : p;
  });
}
