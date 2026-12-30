/**
 * KI-Werkzeuge für Pfade: offset_path (Parallelkurven, nur Rechnung) und add_path_band (Belag mit Rändern als Gruppe).
 * Benannte Mittellinien liegen in world.extensions['cloudparty.ai.paths'] = { [Name]: { path, closed? } }.
 */
import { AI_LIMITS } from '../../../shared/aiTools';
import { MAX_PATH_OFFSETS, MAX_SAVED_PATHS, PATHS_EXTENSION_KEY } from '../../../shared/aiTools/paths';
import { FREEFORM_LIMITS, FREEFORM_REF, sanitizeFreeformState, type FreeformState, type PathPoint, type Vec2 } from '../../../shared/freeform';
import { compactPath, offsetPath, OffsetError } from '../../../shared/freeform/offset';
import { buildPolyline } from '../../../shared/freeform/path';
import { newEntityId, type EntitySpec, type Vec3 } from '../../../shared/types';
import { getSite } from '../../site/core/api';
import { smoothPath } from './freeformTools';
import { applyCommon, fail, isObj, num, obj, ok, opts, reserveEntities, str, type ToolContext } from './tools';
import { registerHandlers } from './registry';

const MAX_C = AI_LIMITS.maxCoordinate;
const round = (n: number) => Math.round(n * 100) / 100;

export interface SavedPath {
  path: PathPoint[];
  closed?: boolean;
}

function savedPaths(ctx: ToolContext): Record<string, SavedPath> {
  const raw = ctx.store.getState().world.extensions?.[PATHS_EXTENSION_KEY];
  return isObj(raw) ? (raw as Record<string, SavedPath>) : {};
}

/** Liest eine gespeicherte Mittellinie (oder undefined). */
export function getSavedPath(ctx: ToolContext, name: string): SavedPath | undefined {
  const entry = savedPaths(ctx)[name];
  return entry && Array.isArray(entry.path) ? entry : undefined;
}

function savePath(ctx: ToolContext, name: string, entry: SavedPath): void {
  const all = { ...savedPaths(ctx) };
  delete all[name];
  all[name] = entry;
  const keys = Object.keys(all);
  // älteste Einträge zuerst verwerfen
  for (const k of keys.slice(0, Math.max(0, keys.length - MAX_SAVED_PATHS))) delete all[k];
  ctx.store.getState().setExtension(PATHS_EXTENSION_KEY, all);
}

function xz(v: unknown, label: string): Vec2 {
  if (!Array.isArray(v) || v.length !== 2) return fail(`${label} muss [x, z] sein.`);
  return [num(v[0], `${label}[0]`, -MAX_C, MAX_C), num(v[1], `${label}[1]`, -MAX_C, MAX_C)];
}

function parsePath(raw: unknown): PathPoint[] {
  if (!Array.isArray(raw) || raw.length < 2) return fail('path braucht mindestens 2 Punkte, z. B. [[0,0],[10,0]] oder [{"p":[0,0],"bulge":2},{"p":[8,0]}].');
  if (raw.length > FREEFORM_LIMITS.maxPoints) return fail(`path: höchstens ${FREEFORM_LIMITS.maxPoints} Punkte (angegeben: ${raw.length}).`);
  return raw.map((q, i) => {
    if (Array.isArray(q)) return { p: xz(q, `path[${i}]`) };
    if (!isObj(q) || q.p === undefined) return fail(`path[${i}] hat die falsche Form. Erwartet [x,z] oder {"p":[x,z],"bulge":0}.`);
    const point: PathPoint = { p: xz(q.p, `path[${i}].p`) };
    if (q.bulge !== undefined) point.bulge = num(q.bulge, `path[${i}].bulge`, -FREEFORM_LIMITS.maxSize, FREEFORM_LIMITS.maxSize);
    return point;
  });
}

function bool(v: unknown, label: string): boolean | undefined {
  if (v === undefined) return undefined;
  if (typeof v !== 'boolean') return fail(`${label} muss true oder false sein.`);
  return v;
}

/** Benannte Linie: gespeicherte Mittellinie, sonst Linie aus dem Bauplan (id vor Name). */
function namedLine(ctx: ToolContext, name: string): SavedPath {
  const saved = getSavedPath(ctx, name);
  if (saved) return saved;
  const { lines } = getSite(ctx);
  const line = lines.find((l) => l.id === name) ?? lines.find((l) => l.name === name);
  if (line) return line;
  const known = [...Object.keys(savedPaths(ctx)), ...lines.map((l) => (l.name === l.id ? l.id : `${l.name} (${l.id})`))];
  return fail(`Keine gespeicherte Mittellinie und keine Linie im Bauplan mit dem Namen „${name}“. ${known.length ? `Vorhanden: ${known.join(', ')}.` : 'Es gibt noch keine; add_path_band speichert sie unter seinem name.'}`);
}

/** Mittellinie aus `path` oder `path_name` (gespeichert oder aus dem Bauplan), optional geglättet. */
export function centerline(input: Record<string, unknown>, ctx: ToolContext): { path: PathPoint[]; closed: boolean } {
  const closedIn = bool(input.closed, 'closed');
  const smooth = bool(input.smooth, 'smooth') === true;
  if (input.path_name !== undefined) {
    if (input.path !== undefined) fail('Gib entweder path oder path_name an, nicht beides.');
    const name = str(input.path_name, 'path_name', 60);
    const line = namedLine(ctx, name);
    const points = parsePath(line.path);
    const isClosed = closedIn ?? line.closed === true;
    if (isClosed && points.length < 3) fail(`„${name}“ hat nur ${points.length} Punkte; ein geschlossener Pfad braucht mindestens 3.`);
    // gespeicherte Linien sind schon geglättet; smooth gilt nur für neue Punkte
    return { path: points, closed: isClosed };
  }
  if (input.path === undefined) fail('path oder path_name fehlt.');
  const path = parsePath(input.path);
  const closed = closedIn === true;
  if (closed && path.length < 3) fail('Ein geschlossener Pfad braucht mindestens 3 Punkte.');
  return { path: smooth ? smoothPath(path, closed) : path, closed };
}

function offsetOrFail(path: PathPoint[], d: number, closed: boolean, label: string): PathPoint[] {
  try {
    const r = offsetPath(path, d, closed);
    if (r.length > FREEFORM_LIMITS.maxPoints) fail(`${label}: Ergebnis hat ${r.length} Punkte (höchstens ${FREEFORM_LIMITS.maxPoints}); weniger Punkte oder ohne smooth.`);
    return r;
  } catch (error) {
    if (error instanceof OffsetError) return fail(`${label}: ${error.message}`);
    throw error;
  }
}

function pathLength(path: PathPoint[], closed: boolean): number {
  return buildPolyline(path, { closed, segments: 24 }).total;
}

/** Freiform-Sweep entlang `path` (Weltkoordinaten) als Objekt; Ursprung = Mitte der Punkte. */
function sweepEntity(path: PathPoint[], closed: boolean, height: number, thickness: number, y0: number, name: string, material: unknown, group: { id: string; name: string }): EntitySpec {
  const xs = path.map((q) => q.p[0]);
  const zs = path.map((q) => q.p[1]);
  const origin: Vec2 = [round((Math.min(...xs) + Math.max(...xs)) / 2), round((Math.min(...zs) + Math.max(...zs)) / 2)];
  const local = path.map((q) => ({ p: [q.p[0] - origin[0], q.p[1] - origin[1]] as Vec2, ...(q.bulge ? { bulge: q.bulge } : {}) }));
  let state: FreeformState;
  try {
    state = sanitizeFreeformState({ kind: 'sweep', path: local, ...(closed ? { closedPath: true } : {}), height, thickness, ...(y0 !== 0 ? { y0 } : {}) });
  } catch (error) {
    if (error instanceof Error) return fail(`${name}: ${error.message}`);
    throw error;
  }
  const pos: Vec3 = [origin[0], 0, origin[1]];
  const base: EntitySpec = { id: newEntityId(), ref: FREEFORM_REF, transform: { pos, rot: [0, 0, 0, 1], scale: [1, 1, 1] }, state: state as unknown as Record<string, unknown> };
  const entity = applyCommon(base, material === undefined ? {} : { material }, base);
  entity.name = name;
  entity.physics = { mode: 'static' };
  entity.group = group.id;
  entity.groupName = group.name;
  return entity;
}

export const pathHandlers = registerHandlers({
  offset_path(input, ctx) {
    const { path, closed } = centerline(input, ctx);
    const raw = input.offset;
    const list = Array.isArray(raw) ? raw : [raw];
    if (list.length < 1 || list.length > MAX_PATH_OFFSETS) fail(`offset: 1 bis ${MAX_PATH_OFFSETS} Werte.`);
    const offsets = list.map((v, i) => num(v, Array.isArray(raw) ? `offset[${i}]` : 'offset', -100, 100));
    const lines = offsets.map((d) => {
      const r = offsetOrFail(path, d, closed, `offset ${d}`);
      return `offset ${d} (${round(pathLength(r, closed))} m): ${JSON.stringify(compactPath(r))}`;
    });
    return ok(`Mittellinie ${round(pathLength(path, closed))} m${closed ? ', geschlossen' : ''}. Parallelen (positiv = links):\n${lines.join('\n')}`, `${offsets.length} Parallele(n) berechnet`, false);
  },

  async add_path_band(input, ctx, counters) {
    const { path, closed } = centerline(input, ctx);
    const width = num(input.width, 'width', 0.1, 50);
    const height = input.height === undefined ? 0.03 : num(input.height, 'height', 0.01, 5);
    const y0 = input.y0 === undefined ? 0 : num(input.y0, 'y0', -MAX_C, MAX_C);
    const name = input.name === undefined ? 'Weg' : str(input.name, 'name', 60, true) || 'Weg';
    const total = pathLength(path, closed);
    if (total < 0.1) fail('Der Pfad ist zu kurz (mindestens 0,1 m).');
    const group = { id: newEntityId('grp'), name };
    const entities: EntitySpec[] = [sweepEntity(path, closed, height, width, y0, `${name} Belag`, input.material, group)];
    let edgeText = '';
    if (input.edges !== undefined) {
      const e = obj(input.edges, 'edges');
      const eOffset = e.offset === undefined ? 0 : num(e.offset, 'edges.offset', 0, 20);
      const eHeight = num(e.height, 'edges.height', 0.02, 10);
      const eThick = num(e.thickness, 'edges.thickness', AI_LIMITS.minSize, 5);
      const side = e.side === undefined ? 'both' : e.side;
      if (side !== 'both' && side !== 'left' && side !== 'right') fail('edges.side muss both, left oder right sein.');
      const eName = e.name === undefined ? 'Rand' : str(e.name, 'edges.name', 60, true) || 'Rand';
      const d = width / 2 + eOffset + eThick / 2;
      const sides: Array<[number, string]> = side === 'both' ? [[d, 'links'], [-d, 'rechts']] : side === 'left' ? [[d, 'links']] : [[-d, 'rechts']];
      for (const [dd, label] of sides) {
        const p = offsetOrFail(path, dd, closed, `edges (${label})`);
        entities.push(sweepEntity(p, closed, eHeight, eThick, y0, `${eName} ${label}`, e.material ?? input.material, group));
      }
      edgeText = ` Ränder: ${sides.map(([dd, label]) => `${label} Mitte bei ${round(dd)} m`).join(', ')}.`;
    }
    await reserveEntities(ctx, counters, entities.length, 'dieser Weg');
    for (const entity of entities) ctx.store.getState().addEntity(entity, opts);
    counters.newEntities += entities.length;
    savePath(ctx, name, { path: path.map((q) => ({ p: [q.p[0], q.p[1]], ...(q.bulge ? { bulge: q.bulge } : {}) })), ...(closed ? { closed: true } : {}) });
    const ids = entities.map((x) => `"${x.id}"`).join(', ');
    return ok(`Weg angelegt: group="${group.id}", ${entities.length} Objekte (${ids}), Länge ${round(total)} m, Breite ${width} m.${edgeText} Mittellinie gespeichert als path_name "${name}".`, `${name} gebaut (${round(total)} m)`, true);
  },
});
