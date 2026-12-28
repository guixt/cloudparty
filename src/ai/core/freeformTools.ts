/**
 * KI-Werkzeuge für gekrümmte Flächen (Freiform): add_curved_wall, add_lathe, add_surface, add_wavy_wall, add_nurbs_shape, get_freeform, update_freeform (die letzten beiden gelten auch für die Formen aus shapeTools.ts).
 * Jede Freiform ist ein Objekt (ref EntitySpec.freeform) mit Parametern im `state`; das Netz entsteht im Client.
 */
import { AI_LIMITS } from '../../../shared/aiTools';
import { SHAPE_MIN } from '../../../shared/aiTools/shapes';
import { FREEFORM_LIMITS, FREEFORM_REF, NURBS_SHAPES, freeformBounds, nurbsShape, sanitizeFreeformState, type NurbsShape, type PatchParams, type CutOp, type FreeformKind, type FreeformState, type LoftSection, type PathPoint, type Vec2, type Vec3 as FVec3 } from '../../../shared/freeform';
import { FREEFORM_MIN_WALL_HEIGHT } from '../../../shared/freeform/sanitize';
import { newEntityId, type EntitySpec, type Vec3 } from '../../../shared/types';
import { describeOpening, nameOpenings, openingsOfGroup, saveOpenings, type OpeningInfo } from './anchors';
import { rotateVec } from './buildGeometry';
import { applyCommon, coord, fail, int, isObj, num, obj, ok, opts, reserveEntities, resolveTargets, str, type Handler, type RunCounters, type ToolContext } from './tools';
import { oneOf, vec } from './validate';
import { centerline } from './pathTools';
import { registerHandlers } from './registry';

const round = (n: number) => Math.round(n * 100) / 100;
const DEG = Math.PI / 180;
const MAX_C = AI_LIMITS.maxCoordinate;
/** Mindesthöhe von Bogen- und Wellenwänden (auch flache Wege und Beläge). */
const MIN_WALL_HEIGHT = FREEFORM_MIN_WALL_HEIGHT;

/** Prüft einen Freiform-State; Fehler der Geometrie werden zu verständlichen Werkzeugfehlern. */
export function checked(state: unknown): FreeformState {
  try {
    return sanitizeFreeformState(state);
  } catch (error) {
    if (error instanceof Error) return fail(error.message.startsWith('Freiform') ? error.message : `Freiform: ${error.message}`);
    throw error;
  }
}

export function boundsText(state: FreeformState, pos: Vec3): string {
  try {
    const b = freeformBounds(state);
    const mn = [0, 1, 2].map((i) => round(b.min[i] + pos[i]));
    const mx = [0, 1, 2].map((i) => round(b.max[i] + pos[i]));
    return ` Maße: min [${mn}], max [${mx}] (m).`;
  } catch {
    return '';
  }
}

function xz(v: unknown, label: string): Vec2 {
  if (!Array.isArray(v) || v.length !== 2) return fail(`${label} muss [x, z] sein.`);
  return [num(v[0], `${label}[0]`, -MAX_C, MAX_C), num(v[1], `${label}[1]`, -MAX_C, MAX_C)];
}

export function nameOf(input: Record<string, unknown>, fallback: string): string {
  return input.name === undefined ? fallback : str(input.name, 'name', 80, true) || fallback;
}

export function makeFreeform(input: Record<string, unknown>, pos: Vec3, state: FreeformState, name: string, group?: { id: string; name: string }): EntitySpec {
  const base: EntitySpec = { id: newEntityId(), ref: FREEFORM_REF, transform: { pos, rot: [0, 0, 0, 1], scale: [1, 1, 1] }, state: state as unknown as Record<string, unknown> };
  const common: Record<string, unknown> = {};
  for (const key of ['material', 'physics'] as const) if (input[key] !== undefined) common[key] = input[key];
  const entity = applyCommon(base, common, base);
  entity.name = name;
  if (!entity.physics) entity.physics = { mode: 'static' };
  if (group) {
    entity.group = group.id;
    entity.groupName = group.name;
  }
  return entity;
}

// ---------------------------------------------------------------- Pfad (lokale Rechnung für Öffnungen)

interface Seg {
  a: Vec2;
  b: Vec2;
  bulge: number;
  len: number;
}

function segmentsOf(path: PathPoint[], closed: boolean): Seg[] {
  const out: Seg[] = [];
  const n = closed ? path.length : path.length - 1;
  for (let i = 0; i < n; i++) {
    const a = path[i].p;
    const b = path[(i + 1) % path.length].p;
    const chord = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const s = path[i].bulge ?? 0;
    let len = chord;
    if (Math.abs(s) > 1e-6 && chord > 1e-6) {
      const radius = (chord * chord / 4 + s * s) / (2 * Math.abs(s));
      len = radius * 4 * Math.atan((2 * Math.abs(s)) / chord);
    }
    out.push({ a, b, bulge: s, len });
  }
  return out;
}

/** Punkt und Einheits-Tangente bei Bogenlänge `t` entlang der Segmente. */
function pointAt(segs: Seg[], t: number): { p: Vec2; u: Vec2 } {
  let rest = t;
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    if (rest <= s.len || i === segs.length - 1) {
      const f = s.len > 0 ? Math.min(1, Math.max(0, rest / s.len)) : 0;
      const dx = s.b[0] - s.a[0];
      const dz = s.b[1] - s.a[1];
      const chord = Math.hypot(dx, dz) || 1;
      if (Math.abs(s.bulge) <= 1e-6) return { p: [s.a[0] + dx * f, s.a[1] + dz * f], u: [dx / chord, dz / chord] };
      const sag = Math.abs(s.bulge);
      const radius = (chord * chord / 4 + sag * sag) / (2 * sag);
      const theta = 4 * Math.atan((2 * sag) / chord);
      const d: Vec2 = [dx / chord, dz / chord];
      const left: Vec2 = [-d[1], d[0]];
      const side = s.bulge > 0 ? 1 : -1;
      const mid: Vec2 = [(s.a[0] + s.b[0]) / 2, (s.a[1] + s.b[1]) / 2];
      // Mittelpunkt liegt gegenüber der Ausbuchtung: bei Bogen nach links rechts der Sehne (bzw. umgekehrt).
      const c: Vec2 = [mid[0] + left[0] * side * (sag - radius), mid[1] + left[1] * side * (sag - radius)];
      const a0 = Math.atan2(s.a[1] - c[1], s.a[0] - c[0]);
      const dir = s.bulge > 0 ? -1 : 1;
      const ang = a0 + dir * theta * f;
      return { p: [c[0] + radius * Math.cos(ang), c[1] + radius * Math.sin(ang)], u: [dir * -Math.sin(ang), dir * Math.cos(ang)] };
    }
    rest -= s.len;
  }
  return { p: segs[0].a, u: [1, 0] };
}

const PATH_EXAMPLE = '[{"p":[0,0],"bulge":1.5},{"p":[6,0]}]';

/** Pfad lesen: {p:[x,z], bulge?} oder einfache Paare [x, z] (werden umgewandelt). */
export function parsePath(raw: unknown, label: string, min = 2): PathPoint[] {
  if (!Array.isArray(raw) || raw.length < min) return fail(`${label} braucht mindestens ${min} Punkte, z. B. ${PATH_EXAMPLE} oder [[0,0],[6,0]${min > 2 ? ',[6,3]' : ''}].`);
  if (raw.length > FREEFORM_LIMITS.maxPoints) return fail(`${label}: höchstens ${FREEFORM_LIMITS.maxPoints} Punkte (angegeben: ${raw.length}).`);
  return raw.map((q, i) => {
    if (Array.isArray(q)) return { p: xz(q, `${label}[${i}]`) };
    if (!isObj(q) || q.p === undefined) return fail(`${label}[${i}] hat die falsche Form. Erwartet: {"p":[x,z],"bulge":0} oder [x,z], z. B. ${label} ${PATH_EXAMPLE}.`);
    const point: PathPoint = { p: xz(q.p, `${label}[${i}].p`) };
    if (q.bulge !== undefined) point.bulge = num(q.bulge, `${label}[${i}].bulge`, -FREEFORM_LIMITS.maxSize, FREEFORM_LIMITS.maxSize);
    return point;
  });
}

/** Umriss lesen; ein am Ende wiederholter erster Punkt entfällt. */
export function parseOutline(raw: unknown, label: string): PathPoint[] {
  const pts = parsePath(raw, label, 3);
  const [a, b] = [pts[0].p, pts[pts.length - 1].p];
  if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6) pts.pop();
  return pts.length < 3 ? fail(`${label} braucht mindestens 3 verschiedene Punkte.`) : pts;
}

/** Querschnitt eines Übergangs lesen (ohne `at`, das je nach Werkzeug lokal oder in Weltkoordinaten steht). */
export function parseSection(raw: unknown, i: number): Omit<LoftSection, 'at'> {
  const at = `sections[${i}]`;
  if (!isObj(raw)) return fail(`${at} muss ein Objekt sein, z. B. {"at":[0,0,0],"shape":"circle","size":[0.4,0.4]}.`);
  const out: Omit<LoftSection, 'at'> = { shape: oneOf(raw.shape, `${at}.shape`, ['circle', 'rect', 'points'] as const) };
  const pair = (v: unknown, label: string, min: number): Vec2 => {
    if (!Array.isArray(v) || v.length !== 2) return fail(`${label} muss aus 2 Zahlen [x, z] bestehen.`);
    return [num(v[0], `${label}[0]`, min, FREEFORM_LIMITS.maxSize), num(v[1], `${label}[1]`, min, FREEFORM_LIMITS.maxSize)];
  };
  if (out.shape === 'points') {
    const pts = raw.points;
    if (!Array.isArray(pts) || pts.length < 3 || pts.length > FREEFORM_LIMITS.maxPoints) return fail(`${at}.points braucht 3 bis ${FREEFORM_LIMITS.maxPoints} Punkte [x, z].`);
    out.points = pts.map((q, k) => pair(q, `${at}.points[${k}]`, -FREEFORM_LIMITS.maxSize));
  } else {
    if (raw.size === undefined) fail(`${at}.size fehlt ([Breite x, Tiefe z] in m).`);
    out.size = pair(raw.size, `${at}.size`, 0.001);
    if (out.shape === 'rect' && raw.corner !== undefined) out.corner = num(raw.corner, `${at}.corner`, 0, FREEFORM_LIMITS.maxSize);
  }
  if (raw.rotY !== undefined) out.rotY = num(raw.rotY, `${at}.rotY`, -360, 360);
  return out;
}

/** Hohlrohr: der Innenradius muss überall kleiner als der Außenradius sein. */
export function checkTubeInner(t: Record<string, unknown>): void {
  const [inner, radius] = [t.inner as number | undefined, t.radius as number];
  if (inner && inner >= Math.min(radius, (t.radiusEnd as number | undefined) ?? radius)) fail(`inner (${inner}) muss kleiner sein als der Außenradius des Rohrs, auch am Ende.`);
}

/** Catmull-Rom-Spline (uniform) durch die Punkte als dichte gerade Stücke; höchstens maxPoints Punkte, bulge entfällt. */
export function smoothPath(path: PathPoint[], closed: boolean): PathPoint[] {
  const n = path.length;
  const segCount = closed ? n : n - 1;
  const budget = FREEFORM_LIMITS.maxPoints - (closed ? 0 : 1);
  const steps = Math.max(1, Math.min(16, Math.floor(budget / segCount)));
  if (steps <= 1) return path.map((q) => ({ p: q.p }));
  const at = (i: number): Vec2 => {
    if (closed) return path[((i % n) + n) % n].p;
    if (i < 0) return [2 * path[0].p[0] - path[1].p[0], 2 * path[0].p[1] - path[1].p[1]];
    if (i >= n) return [2 * path[n - 1].p[0] - path[n - 2].p[0], 2 * path[n - 1].p[1] - path[n - 2].p[1]];
    return path[i].p;
  };
  const out: PathPoint[] = [];
  for (let i = 0; i < segCount; i++) {
    const [p0, p1, p2, p3] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    for (let k = 0; k < steps; k++) {
      const t = k / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      const c = (a: number, b: number, d: number, e: number) => 0.5 * (2 * b + (-a + d) * t + (2 * a - 5 * b + 4 * d - e) * t2 + (-a + 3 * b - 3 * d + e) * t3);
      out.push({ p: [Math.round(c(p0[0], p1[0], p2[0], p3[0]) * 1000) / 1000, Math.round(c(p0[1], p1[1], p2[1], p3[1]) * 1000) / 1000] });
    }
  }
  if (!closed) out.push({ p: path[n - 1].p });
  return out;
}

/** Schnitte für ein neues Objekt lesen (`cuts`; mit `cuts_in_world` relativ zu `pos`, das Objekt ist noch ungedreht). */
export function newCuts(input: Record<string, unknown>, pos: Vec3): unknown[] | undefined {
  if (input.cuts === undefined) return undefined;
  if (!Array.isArray(input.cuts)) return fail('cuts muss eine Liste von Schnitten sein, z. B. [{"shape":"box","pos":[2,0,3],"size":[1.2,1,2.8]}].');
  if (input.cuts.length > FREEFORM_LIMITS.maxCuts) return fail(`cuts: höchstens ${FREEFORM_LIMITS.maxCuts} Schnitte (angegeben: ${input.cuts.length}).`);
  if (input.cuts_in_world !== true) return input.cuts as unknown[];
  const e = { transform: { pos, rot: [0, 0, 0, 1], scale: [1, 1, 1] } } as unknown as EntitySpec;
  return (input.cuts as unknown[]).map((c) => cutToLocal(c, e));
}

// ---------------------------------------------------------------- Handler

/** Schnitt aus Weltkoordinaten in lokale Koordinaten der Freiform umrechnen (Verschiebung, Drehung und Skalierung der Entity). */
function cutToLocal(cut: unknown, e: EntitySpec): unknown {
  if (!isObj(cut) || !Array.isArray(cut.pos) || cut.pos.length !== 3 || cut.pos.some((n) => typeof n !== 'number')) return cut;
  const [x, y, z] = e.transform.pos;
  const [qx, qy, qz, qw] = e.transform.rot;
  const [sx, sy, sz] = e.transform.scale;
  const d: Vec3 = [(cut.pos[0] as number) - x, (cut.pos[1] as number) - y, (cut.pos[2] as number) - z];
  const inv = rotateVec([-qx, -qy, -qz, qw], d);
  const local = [inv[0] / (sx || 1), inv[1] / (sy || 1), inv[2] / (sz || 1)].map((n) => Math.round(n * 1000) / 1000);
  return { ...cut, pos: local };
}

/** Änderbare Felder je Art (update_freeform); `cuts` geht bei allen. */
const FIELDS: Record<FreeformKind, readonly string[]> = {
  sweep: ['path', 'height', 'heightEnd', 'thickness', 'y0', 'closedPath', 'wave', 'segments'],
  lathe: ['profile', 'sweepDeg', 'startDeg', 'ellipse', 'segments'],
  patch: ['grid', 'degree', 'degreeV', 'weights', 'knotsU', 'knotsV', 'thickness', 'subdivisions'],
  extrude: ['outline', 'holes', 'height', 'y0', 'bevel', 'bevelSegments', 'segments'],
  rbox: ['size', 'radius', 'segments'],
  tube: ['path', 'radius', 'radiusEnd', 'inner', 'closed', 'smooth', 'sides', 'segments'],
  loft: ['sections', 'smooth', 'caps', 'sides'],
};
const kindOf = (e: EntitySpec) => (e.state as { kind: FreeformKind }).kind;
const fieldsOf = (kind: FreeformKind) => ['kind', 'cuts', ...(FIELDS[kind] ?? [])];

export const freeformHandlers: Record<string, Handler> = registerHandlers({
  async add_curved_wall(input, ctx: ToolContext, counters: RunCounters) {
    const line = input.path_name === undefined ? undefined : centerline(input, ctx);
    const rawPath = line?.path ?? parsePath(input.path, 'path');
    const height = num(input.height, 'height', MIN_WALL_HEIGHT, AI_LIMITS.maxSize);
    const heightEnd = input.height_end === undefined ? undefined : num(input.height_end, 'height_end', MIN_WALL_HEIGHT, AI_LIMITS.maxSize);
    const thickness = input.thickness === undefined ? 0.3 : num(input.thickness, 'thickness', AI_LIMITS.minSize, 5);
    const y0 = input.y0 === undefined ? 0 : num(input.y0, 'y0', -MAX_C, MAX_C);
    if (input.closed !== undefined && typeof input.closed !== 'boolean') fail('closed muss true oder false sein.');
    const closed = line?.closed ?? input.closed === true;
    if (closed && rawPath.length < 3) fail('Ein geschlossener Pfad braucht mindestens 3 Punkte.');
    if (input.smooth !== undefined && typeof input.smooth !== 'boolean') fail('smooth muss true oder false sein.');
    const smooth = input.smooth === true && !line; // gespeicherte Linien sind schon geglättet
    const path = smooth ? smoothPath(rawPath, closed) : rawPath;
    const rawOpenings = input.openings === undefined ? [] : input.openings;
    if (!Array.isArray(rawOpenings)) fail('openings muss eine Liste sein.');
    if ((rawOpenings as unknown[]).length > FREEFORM_LIMITS.maxCuts) fail(`Höchstens ${FREEFORM_LIMITS.maxCuts} Öffnungen pro Wand.`);
    const segs = segmentsOf(path, closed);
    const total = segs.reduce((s, x) => s + x.len, 0);
    if (total < 0.1) fail('Der Pfad ist zu kurz (mindestens 0,1 m).');
    // Ursprung der Entity = Mitte der Pfadpunkte (x, z); der Pfad liegt relativ dazu.
    const xs = path.map((q) => q.p[0]);
    const zs = path.map((q) => q.p[1]);
    const origin: Vec2 = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
    const local = path.map((q) => ({ p: [q.p[0] - origin[0], q.p[1] - origin[1]] as Vec2, ...(q.bulge ? { bulge: q.bulge } : {}) }));
    const localSegs = segmentsOf(local, closed);
    const names: Array<string | undefined> = [];
    const cuts: CutOp[] = [];
    const infos: Array<Omit<OpeningInfo, 'name'>> = [];
    (rawOpenings as unknown[]).forEach((o, i) => {
      const r = obj(o, `openings[${i}]`);
      names.push(r.name === undefined ? undefined : str(r.name, `openings[${i}].name`, 40));
      const at = num(r.at, `openings[${i}].at`, 0, 1000);
      const width = num(r.width, `openings[${i}].width`, 0.1, 100);
      const h = num(r.height, `openings[${i}].height`, 0.1, AI_LIMITS.maxSize);
      const sill = r.sill === undefined ? 0 : num(r.sill, `openings[${i}].sill`, 0, AI_LIMITS.maxSize);
      if (at + width > total + 1e-6) fail(`openings[${i}] liegt hinter dem Pfadende (at ${at} + width ${width} > Pfadlänge ${round(total)} m).`);
      const hAt = (d: number) => height + ((heightEnd ?? height) - height) * Math.min(1, d / total);
      const lowest = Math.min(hAt(at), hAt(at + width));
      if (sill + h > lowest + 1e-6) fail(`openings[${i}] ist höher als die Wand an dieser Stelle (sill ${sill} + height ${h} > ${round(lowest)} m).`);
      const { p, u } = pointAt(localSegs, at + width / 2);
      const cy = y0 + sill + h / 2;
      const rotY = Math.atan2(-u[1], u[0]) / DEG;
      cuts.push({ shape: 'box', pos: [round(p[0]), round(cy), round(p[1])], size: [width, h, thickness + 0.4], rotY: round(rotY) });
      infos.push({
        kind: sill > 0 ? 'Fenster' : 'Tür',
        center: [p[0] + origin[0], cy, p[1] + origin[1]],
        width,
        height: h,
        thickness,
        u: [u[0], u[1]],
        normal: [-u[1], u[0]],
      });
    });
    const state = checked({ kind: 'sweep', path: local, ...(closed ? { closedPath: true } : {}), height, ...(heightEnd !== undefined ? { heightEnd } : {}), thickness, ...(y0 !== 0 ? { y0 } : {}), ...(cuts.length > 0 ? { cuts } : {}) });
    await reserveEntities(ctx, counters, 1, 'diese Wand');
    const name = nameOf(input, 'Bogenwand');
    const group = { id: newEntityId('grp'), name };
    const entity = makeFreeform(input, [round(origin[0]), 0, round(origin[1])], state, name, group);
    ctx.store.getState().addEntity(entity, opts);
    counters.newEntities += 1;
    let openingText = '';
    if (infos.length > 0) {
      const kinds = infos.map((o) => o.kind);
      const nm = nameOpenings(kinds.map((kind, i) => ({ kind, name: names[i] })));
      const full: OpeningInfo[] = infos.map((o, i) => ({ ...o, name: nm[i] }));
      saveOpenings(ctx, group.id, full);
      openingText = ` Öffnungen gespeichert (für fit_to_opening/verify):\n${full.map((o, i) => describeOpening(o, i)).join('\n')}`;
    }
    return ok(`Bogenwand angelegt: group="${group.id}", id="${entity.id}", Pfadlänge ${round(total)} m.${smooth ? ` Geglättet: ${path.length} Pfadpunkte.` : ''}${boundsText(state, entity.transform.pos)}${openingText}`, `${name} gebaut (${round(total)} m)`, true);
  },

  async add_lathe(input, ctx, counters) {
    const raw = input.profile;
    if (!Array.isArray(raw) || raw.length < 2) fail('profile braucht mindestens 2 Punkte [radius, y].');
    if ((raw as unknown[]).length > FREEFORM_LIMITS.maxPoints) fail(`profile: höchstens ${FREEFORM_LIMITS.maxPoints} Punkte (angegeben: ${(raw as unknown[]).length}).`);
    const profile = (raw as unknown[]).map((q, i) => {
      if (!Array.isArray(q) || q.length !== 2) return fail(`profile[${i}] muss [radius, y] sein.`);
      const radius = num(q[0], `profile[${i}][0] (Radius)`, 0, FREEFORM_LIMITS.maxSize);
      return [radius, num(q[1], `profile[${i}][1] (y)`, -FREEFORM_LIMITS.maxSize, FREEFORM_LIMITS.maxSize)] as Vec2;
    });
    const position = coord(input.position, 'position');
    const draft: Record<string, unknown> = { kind: 'lathe', profile };
    if (input.sweep_degrees !== undefined) draft.sweepDeg = num(input.sweep_degrees, 'sweep_degrees', 1, 360);
    if (input.start_degrees !== undefined) draft.startDeg = num(input.start_degrees, 'start_degrees', -3600, 3600);
    if (input.ellipse !== undefined) draft.ellipse = num(input.ellipse, 'ellipse', 0.1, 10);
    const latheCuts = newCuts(input, position);
    if (latheCuts) draft.cuts = latheCuts;
    const state = checked(draft);
    await reserveEntities(ctx, counters, 1, 'dieser Drehkörper');
    const name = nameOf(input, 'Drehkörper');
    const entity = makeFreeform(input, position, state, name);
    ctx.store.getState().addEntity(entity, opts);
    counters.newEntities += 1;
    return ok(`Drehkörper angelegt, id="${entity.id}".${boundsText(state, position)}`, `${name} gebaut`, true);
  },

  async add_surface(input, ctx, counters) {
    const raw = input.grid;
    if (!Array.isArray(raw) || raw.length < 2) fail('grid braucht mindestens 2 Zeilen mit je mindestens 2 Punkten [x, y, z].');
    const rows = raw as unknown[];
    if (rows.length > FREEFORM_LIMITS.maxGrid) fail(`grid: höchstens ${FREEFORM_LIMITS.maxGrid} Zeilen (angegeben: ${rows.length}).`);
    let cols = -1;
    const grid = rows.map((row, r) => {
      if (!Array.isArray(row) || row.length < 2) return fail(`grid[${r}] braucht mindestens 2 Punkte.`);
      if (row.length > FREEFORM_LIMITS.maxGrid) fail(`grid[${r}]: höchstens ${FREEFORM_LIMITS.maxGrid} Spalten (angegeben: ${row.length}).`);
      if (cols >= 0 && row.length !== cols) fail(`Alle Zeilen von grid müssen gleich viele Punkte haben (Zeile 0: ${cols}, Zeile ${r}: ${row.length}).`);
      cols = row.length;
      return (row as unknown[]).map((pt, c) => {
        if (!Array.isArray(pt) || pt.length !== 3) return fail(`grid[${r}][${c}] muss [x, y, z] sein.`);
        const lim = FREEFORM_LIMITS.maxSize;
        return [num(pt[0], `grid[${r}][${c}][0]`, -lim, lim), num(pt[1], `grid[${r}][${c}][1]`, -lim, lim), num(pt[2], `grid[${r}][${c}][2]`, -lim, lim)] as FVec3;
      });
    });
    const position = coord(input.position, 'position');
    const draft: Record<string, unknown> = { kind: 'patch', grid };
    if (input.degree !== undefined) draft.degree = int(input.degree, 'degree', 1, 3);
    if (input.degree_v !== undefined) draft.degreeV = int(input.degree_v, 'degree_v', 1, 3);
    if (input.weights !== undefined) draft.weights = input.weights;
    if (input.knots_u !== undefined) draft.knotsU = input.knots_u;
    if (input.knots_v !== undefined) draft.knotsV = input.knots_v;
    if (input.thickness !== undefined) draft.thickness = num(input.thickness, 'thickness', 0, 5);
    const surfaceCuts = newCuts(input, position);
    if (surfaceCuts) draft.cuts = surfaceCuts;
    const state = checked(draft);
    await reserveEntities(ctx, counters, 1, 'diese Fläche');
    const name = nameOf(input, 'Fläche');
    const entity = makeFreeform(input, position, state, name);
    ctx.store.getState().addEntity(entity, opts);
    counters.newEntities += 1;
    return ok(`Fläche angelegt, id="${entity.id}" (${rows.length} × ${cols} Kontrollpunkte).${boundsText(state, position)}`, `${name} gebaut`, true);
  },

  async add_wavy_wall(input, ctx, counters) {
    const from = xz(input.from, 'from');
    const to = xz(input.to, 'to');
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    if (length < 0.5) fail('Anfang und Ende liegen zu nah beieinander (mindestens 0,5 m).');
    const height = num(input.height, 'height', MIN_WALL_HEIGHT, AI_LIMITS.maxSize);
    const thickness = input.thickness === undefined ? 0.2 : num(input.thickness, 'thickness', AI_LIMITS.minSize, 5);
    const amplitude = num(input.amplitude, 'amplitude', 0.01, 20);
    const waveLength = num(input.wave_length, 'wave_length', 0.2, 100);
    const y0 = input.y0 === undefined ? 0 : num(input.y0, 'y0', -MAX_C, MAX_C);
    const mid: Vec2 = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
    const state = checked({
      kind: 'sweep',
      path: [{ p: [from[0] - mid[0], from[1] - mid[1]] }, { p: [to[0] - mid[0], to[1] - mid[1]] }],
      height,
      thickness,
      ...(y0 !== 0 ? { y0 } : {}),
      wave: { amplitude, length: waveLength },
    });
    await reserveEntities(ctx, counters, 1, 'diese Wellenwand');
    const name = nameOf(input, 'Wellenwand');
    const entity = makeFreeform(input, [round(mid[0]), 0, round(mid[1])], state, name);
    ctx.store.getState().addEntity(entity, opts);
    counters.newEntities += 1;
    return ok(`Wellenwand angelegt, id="${entity.id}", ${round(length)} m lang.${boundsText(state, entity.transform.pos)}`, `${name} gebaut (${round(length)} m)`, true);
  },

  async add_nurbs_shape(input, ctx, counters) {
    const shape = str(input.shape, 'shape', 20) as NurbsShape;
    if (!NURBS_SHAPES.includes(shape)) fail(`shape muss eines von ${NURBS_SHAPES.join(', ')} sein.`);
    const radius = num(input.radius, 'radius', 0.05, AI_LIMITS.maxSize / 2);
    const params = nurbsShape({
      shape,
      radius,
      radiusZ: input.radius_z === undefined ? undefined : num(input.radius_z, 'radius_z', 0.05, AI_LIMITS.maxSize / 2),
      height: input.height === undefined ? undefined : num(input.height, 'height', 0.05, AI_LIMITS.maxSize),
      tube: input.tube_radius === undefined ? undefined : num(input.tube_radius, 'tube_radius', 0.01, radius),
      topRadius: input.top_radius === undefined ? undefined : num(input.top_radius, 'top_radius', 0, AI_LIMITS.maxSize / 2),
      thickness: input.thickness === undefined ? 0 : num(input.thickness, 'thickness', 0, 5),
    });
    const position = coord(input.position, 'position');
    const shapeCuts = newCuts(input, position);
    const state = checked(shapeCuts ? { ...params, cuts: shapeCuts } : params);
    await reserveEntities(ctx, counters, 1, 'diese Form');
    const label: Record<NurbsShape, string> = { kugel: 'Kugel', kuppel: 'Kuppel', zylinder: 'Zylinder', kegel: 'Kegel', torus: 'Torus', kapsel: 'Kapsel' };
    const name = nameOf(input, label[shape]);
    const entity = makeFreeform(input, position, state, name);
    ctx.store.getState().addEntity(entity, opts);
    counters.newEntities += 1;
    return ok(`${label[shape]} (NURBS, exakt rund) angelegt, id="${entity.id}". Fußpunkt = Mitte der Unterseite. Ändern: update_freeform (grid, weights …) oder update_entity (Lage, Drehung, Skalierung).${boundsText(state, position)}`, `${name} gebaut`, true);
  },

  get_freeform(input, ctx) {
    const { targets } = resolveTargets(ctx, input.id);
    const forms = targets.filter((e) => e.ref === FREEFORM_REF && e.state).slice(0, 8);
    if (forms.length === 0) fail('Kein Freiform-Objekt gefunden (Objekt- oder Gruppen-id einer Freiform angeben).');
    const r4 = (n: number) => Math.round(n * 10000) / 10000;
    const out = forms.map((e) => {
      const state = sanitizeFreeformState(e.state);
      const t = e.transform;
      const toWorld = (p: FVec3): FVec3 => {
        const s: FVec3 = [p[0] * t.scale[0], p[1] * t.scale[1], p[2] * t.scale[2]];
        const q = rotateVec(t.rot, s);
        return [q[0] + t.pos[0], q[1] + t.pos[1], q[2] + t.pos[2]];
      };
      const blender = (p: FVec3): FVec3 => [r4(-p[0]), r4(-p[2]), r4(p[1])];
      const item: Record<string, unknown> = { id: e.id, name: e.name, transform: t, state };
      if (state.kind === 'patch') item.blender = blenderNurbs(state, (p) => blender(toWorld(p)));
      return item;
    });
    return ok(`<freiform_daten>\n${JSON.stringify(out)}\n</freiform_daten>\nKoordinaten in state sind lokal (Babylon, y oben). "blender" gibt es nur bei Flächen (kind patch) und enthält dieselbe Fläche in Blender-Weltkoordinaten (x = −x, y = −z, z = y): points[v][u] = [x, y, z, w], order = Grad + 1, knots wie in Cloudparty; knot_mode sagt, ob Blender die Knoten exakt kennt (endpoint oder bezier) oder nicht (dann besser das Netz der .glb nutzen).`, `${forms.length} Freiform(en) gelesen`, false);
  },

  update_freeform(input, ctx) {
    const { targets, isGroup } = resolveTargets(ctx, input.id);
    const changes: Record<string, unknown> = input.changes === undefined ? {} : { ...obj(input.changes, 'changes') };
    const addCuts = input.add_cuts === undefined ? [] : Array.isArray(input.add_cuts) ? (input.add_cuts as unknown[]) : fail('add_cuts muss eine Liste von Schnitten sein, z. B. [{"shape":"box","pos":[1,1.5,0],"size":[1.2,1.2,1]}].');
    if (Object.keys(changes).length === 0 && addCuts.length === 0) fail('update_freeform: nichts zu ändern. Gib changes (Felder wie height, path …) oder add_cuts (neue Schnitte) an.');
    const inWorld = input.cuts_in_world === true;
    const forms = targets.filter((e) => e.ref === FREEFORM_REF && e.state);
    if (forms.length === 0) fail(isGroup ? 'Die Gruppe enthält keine Freiform (nur Objekte aus add_curved_wall, add_wavy_wall, add_lathe, add_surface, add_nurbs_shape, add_extrude, add_rounded_box, add_tube, add_loft).' : 'Das Objekt ist keine Freiform. Nutze update_entity.');
    if (changes.kind !== undefined) {
      for (const e of forms) if (changes.kind !== (e.state as { kind?: unknown }).kind) fail('Die Art der Freiform (kind) lässt sich nicht ändern; lege ein neues Objekt an.');
    }
    // Felder, die zu keiner Art passen, melden statt still zu verwerfen; in gemischten Gruppen gilt jedes Feld nur für passende Arten.
    const known = new Set(forms.flatMap((e) => fieldsOf(kindOf(e))));
    const foreign = Object.keys(changes).filter((k) => !known.has(k));
    if (foreign.length > 0) fail(`changes: ${foreign.join(', ')} gibt es bei ${[...new Set(forms.map(kindOf))].join(', ')} nicht. Erlaubt: ${[...known].filter((k) => k !== 'kind').join(', ')}.`);
    const maxItems: Record<string, number> = { cuts: FREEFORM_LIMITS.maxCuts, grid: FREEFORM_LIMITS.maxGrid, holes: FREEFORM_LIMITS.maxHoles, sections: FREEFORM_LIMITS.maxSections };
    for (const key of ['path', 'profile', 'grid', 'outline', 'holes', 'sections', 'cuts']) {
      const v = changes[key];
      if (v === undefined) continue;
      if (!Array.isArray(v)) fail(`changes.${key} muss eine Liste sein.`);
      const max = maxItems[key] ?? FREEFORM_LIMITS.maxPoints;
      if ((v as unknown[]).length > max) fail(`changes.${key}: höchstens ${max} Einträge (angegeben: ${(v as unknown[]).length}).`);
    }
    const ranges: Record<string, [number, number]> = {
      height: [MIN_WALL_HEIGHT, AI_LIMITS.maxSize],
      heightEnd: [MIN_WALL_HEIGHT, AI_LIMITS.maxSize],
      thickness: [0, 5],
      y0: [-MAX_C, MAX_C],
      sweepDeg: [1, 360],
      startDeg: [-3600, 3600],
      ellipse: [0.1, 10],
      degree: [1, 3],
      degreeV: [1, 3],
      bevel: [0, FREEFORM_LIMITS.maxSize],
      radius: [0, FREEFORM_LIMITS.maxSize],
      radiusEnd: [0, FREEFORM_LIMITS.maxSize],
      inner: [0, FREEFORM_LIMITS.maxSize],
      sides: [3, FREEFORM_LIMITS.maxSides],
    };
    for (const [key, [lo, hi]] of Object.entries(ranges)) if (changes[key] !== undefined) num(changes[key], `changes.${key}`, lo, hi);
    if (changes.outline !== undefined) changes.outline = parseOutline(changes.outline, 'changes.outline');
    if (changes.holes !== undefined) changes.holes = (changes.holes as unknown[]).map((h, i) => parseOutline(h, `changes.holes[${i}]`));
    if (changes.sections !== undefined) changes.sections = (changes.sections as unknown[]).map((s, i) => ({ at: isObj(s) ? vec(s.at, `sections[${i}].at`, -FREEFORM_LIMITS.maxSize, FREEFORM_LIMITS.maxSize) : undefined, ...parseSection(s, i) }));
    // Erst alle prüfen, dann schreiben: bei einem Fehler bleibt die Welt unverändert.
    const fitting = (e: EntitySpec) => Object.entries(changes).filter(([k]) => fieldsOf(kindOf(e)).includes(k));
    const next = forms.filter((e) => addCuts.length > 0 || fitting(e).length > 0).map((e) => {
      const merged: Record<string, unknown> = { ...(e.state as Record<string, unknown>), ...Object.fromEntries(fitting(e)) };
      // Endwerte, die nur dem Standard (= Anfangswert) entsprachen, folgen einer Änderung des Anfangswerts.
      for (const [start, end] of [['height', 'heightEnd'], ['radius', 'radiusEnd']]) {
        const old = e.state as Record<string, unknown>;
        if (merged[start] !== old[start] && changes[end] === undefined && old[end] === old[start]) delete merged[end];
      }
      if (kindOf(e) === 'tube') checkTubeInner(merged);
      if (kindOf(e) === 'rbox' && typeof merged.radius === 'number' && Array.isArray(merged.size)) merged.radius = Math.min(merged.radius, ...vec(merged.size, 'changes.size', SHAPE_MIN.boxSize, AI_LIMITS.maxSize).map((n) => n / 2));
      const toLocal = (c: unknown): unknown => (inWorld ? cutToLocal(c, e) : c);
      if (Array.isArray(changes.cuts)) merged.cuts = (changes.cuts as unknown[]).map(toLocal);
      if (addCuts.length > 0) merged.cuts = [...(Array.isArray(merged.cuts) ? (merged.cuts as unknown[]) : []), ...addCuts.map(toLocal)];
      return { e, state: checked(merged) };
    });
    for (const { e, state } of next) ctx.store.getState().updateEntity(e.id, { state: state as unknown as Record<string, unknown> }, opts);
    // Gespeicherte Öffnungen (add_curved_wall) passen nach einer Formänderung nicht mehr: verwerfen, damit fit_to_opening nicht mit alten Maßen arbeitet.
    const stale = addCuts.length > 0 || ['path', 'cuts', 'y0', 'thickness', 'height', 'heightEnd', 'closedPath'].some((k) => changes[k] !== undefined);
    const groups = new Set(next.filter((n) => n.state.kind === 'sweep').map((n) => n.e.group).filter((g): g is string => !!g && openingsOfGroup(ctx, g).length > 0));
    for (const g of groups) if (stale) saveOpenings(ctx, g, []);
    const note = stale && groups.size > 0 ? ' Die gespeicherten Öffnungen sind verworfen (die Form hat sich geändert); passe Tafeln mit update_entity an.' : '';
    const label = next[0].e.name || 'Freiform';
    return ok(next.length === 1 ? `Freiform geändert, id="${next[0].e.id}".${boundsText(next[0].state, next[0].e.transform.pos)}${note}` : `${next.length} Freiformen geändert.${note}`, next.length === 1 ? `${label} geändert` : `${next.length} Freiformen geändert`, true);
  },
});

/** Gleiche Knoten bis auf Rundung. */
const sameKnots = (a: number[], b: number[]) => a.length === b.length && a.every((x, i) => Math.abs(x - b[i]) < 1e-9);
/** Blender kennt nur bestimmte Knotenarten: „endpoint“ (geklemmt gleichförmig) und „bezier“ (innere Knoten mit Vielfachheit Grad). */
export function blenderKnotMode(knots: number[], n: number, p: number): 'endpoint' | 'bezier' | 'nicht_darstellbar' {
  const lo = knots[p];
  const hi = knots[n];
  const norm = knots.map((k) => (k - lo) / (hi - lo));
  const clamped: number[] = [];
  for (let i = 0; i < n + p + 1; i++) clamped.push(i <= p ? 0 : i >= n ? 1 : (i - p) / (n - p));
  if (sameKnots(norm, clamped)) return 'endpoint';
  if ((n - 1) % p === 0) {
    const segs = (n - 1) / p;
    const bez: number[] = [];
    for (let i = 0; i <= p; i++) bez.push(0);
    for (let s = 1; s < segs; s++) for (let i = 0; i < p; i++) bez.push(s / segs);
    for (let i = 0; i <= p; i++) bez.push(1);
    if (sameKnots(norm, bez)) return 'bezier';
  }
  return 'nicht_darstellbar';
}

function blenderNurbs(state: PatchParams, map: (p: FVec3) => FVec3) {
  const rows = state.grid.length;
  const cols = state.grid[0].length;
  const du = Math.min(state.degree ?? 3, cols - 1);
  const dv = Math.min(state.degreeV ?? state.degree ?? 3, rows - 1);
  const ku = state.knotsU ?? Array.from({ length: cols + du + 1 }, (_, i) => (i <= du ? 0 : i >= cols ? 1 : (i - du) / (cols - du)));
  const kv = state.knotsV ?? Array.from({ length: rows + dv + 1 }, (_, i) => (i <= dv ? 0 : i >= rows ? 1 : (i - dv) / (rows - dv)));
  return {
    points: state.grid.map((row, r) => row.map((p, c) => [...map(p), state.weights?.[r][c] ?? 1])),
    order_u: du + 1,
    order_v: dv + 1,
    knots_u: ku,
    knots_v: kv,
    knot_mode_u: blenderKnotMode(ku, cols, du),
    knot_mode_v: blenderKnotMode(kv, rows, dv),
  };
}
