/** Catmull-Rom als Hermite-Kurve für beliebig lange Vektoren (gemeinsam für Rohr und Übergang). */

/**
 * Tangenten je Stützstelle bei ungleichen Knotenabständen `h` (h[i] = Abstand i → i+1; geschlossen: h[n−1] = letzter → erster).
 * An offenen Enden läuft die Kurve als Parabel aus, damit Bögen bis zum Rand gleichmäßig wirken.
 */
export function catmullTangents(pts: readonly number[][], h: readonly number[], closed = false): number[][] {
  const n = pts.length;
  const slope = (i: number): number[] => pts[i].map((v, k) => (pts[(i + 1) % n][k] - v) / h[i]);
  const out: number[][] = pts.map((_, i) => {
    if (!closed && (i === 0 || i === n - 1)) return [];
    const p = (i - 1 + n) % n;
    const a = slope(p);
    const b = slope(i);
    return a.map((v, k) => (v * h[i] + b[k] * h[p]) / (h[p] + h[i]));
  });
  if (!closed) {
    const first = slope(0);
    const last = slope(n - 2);
    out[0] = n > 2 ? first.map((v, k) => 1.5 * v - 0.5 * out[1][k]) : first;
    out[n - 1] = n > 2 ? last.map((v, k) => 1.5 * v - 0.5 * out[n - 2][k]) : last;
  }
  return out;
}

/** Punkt der Hermite-Kurve zwischen a und b (Tangenten ma/mb, Knotenabstand h) bei t = 0–1. */
export function hermite(a: number[], ma: number[], b: number[], mb: number[], h: number, t: number): number[] {
  const t2 = t * t;
  const t3 = t2 * t;
  const ka = (t3 - 2 * t2 + t) * h;
  const kb = (t3 - t2) * h;
  const w = 3 * t2 - 2 * t3;
  return a.map((v, k) => v * (1 - w) + b[k] * w + ma[k] * ka + mb[k] * kb);
}
