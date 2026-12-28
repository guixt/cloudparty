/**
 * KI-Handler: Formen (Extrusion, runder Quader, Rohr, Übergang). Jede Form ist ein Freiform-Objekt; Parameter stehen
 * lokal zum Bezugspunkt `position` im `state`. Lesen und Ändern: get_freeform / update_freeform (freeformTools.ts).
 */
import { AI_LIMITS } from '../../../shared/aiTools';
import { SHAPE_MIN } from '../../../shared/aiTools/shapes';
import { FREEFORM_LIMITS as L } from '../../../shared/freeform';
import { FREEFORM_MIN_WALL_HEIGHT } from '../../../shared/freeform/sanitize';
import type { Vec3 } from '../../../shared/types';
import { boundsText, checked, checkTubeInner, makeFreeform, nameOf, newCuts, parseOutline, parseSection } from './freeformTools';
import { registerHandlers } from './registry';
import { coord, fail, int, num, ok, opts, reserveEntities, type Handler, type RunCounters, type ToolContext } from './tools';
import { vec } from './validate';

const MAX_RADIUS = 20;
const round4 = (n: number) => Math.round(n * 10000) / 10000;

function flag(input: Record<string, unknown>, key: string): boolean | undefined {
  const v = input[key];
  return v === undefined || typeof v === 'boolean' ? v : fail(`${key} muss true oder false sein.`);
}

/**
 * Punkte samt Bezugspunkt lesen: normal lokal zu `position`; mit `path_in_world` in Weltkoordinaten, dann ist der
 * Bezugspunkt `position` oder (ohne Angabe) die Mitte der Punkte auf Höhe des tiefsten Punktes.
 */
function localPoints(input: Record<string, unknown>, raw: unknown[], label: (i: number) => string): { pos: Vec3; points: Vec3[] } {
  if (flag(input, 'path_in_world') !== true) {
    if (input.position === undefined) fail('position fehlt (Bezugspunkt [x, y, z]); oder gib die Punkte mit path_in_world: true in Weltkoordinaten an.');
    return { pos: coord(input.position, 'position'), points: raw.map((q, i) => vec(q, label(i), -L.maxSize, L.maxSize)) };
  }
  const world = raw.map((q, i) => coord(q, label(i)));
  const range = (k: number) => [Math.min(...world.map((q) => q[k])), Math.max(...world.map((q) => q[k]))];
  const middle = (k: number) => round4((range(k)[0] + range(k)[1]) / 2);
  const pos: Vec3 = input.position === undefined ? [middle(0), range(1)[0], middle(2)] : coord(input.position, 'position');
  return { pos, points: world.map((q, i) => vec(q.map((n, k) => round4(n - pos[k])), `${label(i)} (relativ zu position)`, -L.maxSize, L.maxSize)) };
}

/** Prüfen, Limit reservieren, anlegen, Ergebnis mit id und Maßen melden. */
async function place(input: Record<string, unknown>, ctx: ToolContext, counters: RunCounters, pos: Vec3, draft: Record<string, unknown>, label: string) {
  const cuts = newCuts(input, pos);
  const state = checked(cuts ? { ...draft, cuts } : draft);
  const name = nameOf(input, label);
  const entity = makeFreeform(input, pos, state, name);
  await reserveEntities(ctx, counters, 1, `Form „${name}“`);
  ctx.store.getState().addEntity(entity, opts);
  counters.newEntities += 1;
  return ok(`${label} angelegt, id="${entity.id}", Bezugspunkt [${pos}].${boundsText(state, pos)}`, `${name} gebaut`, true);
}

export const shapeHandlers: Record<string, Handler> = registerHandlers({
  async add_extrude(input, ctx, counters) {
    const outline = parseOutline(input.outline, 'outline');
    const height = num(input.height, 'height', FREEFORM_MIN_WALL_HEIGHT, AI_LIMITS.maxSize);
    const pos = coord(input.position, 'position');
    const draft: Record<string, unknown> = { kind: 'extrude', outline, height };
    if (input.holes !== undefined) {
      if (!Array.isArray(input.holes)) return fail('holes muss eine Liste von Umrissen sein, z. B. [[[0,0],[0,1],[1,1]]].');
      if (input.holes.length > L.maxHoles) fail(`holes: höchstens ${L.maxHoles} Löcher (angegeben: ${input.holes.length}).`);
      if (input.holes.length > 0) draft.holes = input.holes.map((h, i) => parseOutline(h, `holes[${i}]`));
    }
    if (input.bevel !== undefined) draft.bevel = num(input.bevel, 'bevel', 0, L.maxSize);
    return place(input, ctx, counters, pos, draft, 'Extrusion');
  },

  async add_rounded_box(input, ctx, counters) {
    const size = vec(input.size, 'size', SHAPE_MIN.boxSize, AI_LIMITS.maxSize);
    const radius = num(input.radius, 'radius', 0, L.maxSize);
    const pos = coord(input.position, 'position');
    // Auf die halbe kleinste Kante begrenzen, damit im state der wirkliche Radius steht.
    const draft = { kind: 'rbox', size, radius: Math.min(radius, Math.min(...size) / 2) };
    return place(input, ctx, counters, pos, draft, 'Runder Quader');
  },

  async add_tube(input, ctx, counters) {
    const closed = flag(input, 'closed');
    const min = closed ? 3 : 2;
    if (!Array.isArray(input.path) || input.path.length < min || input.path.length > L.maxPoints) return fail(`path braucht ${min} bis ${L.maxPoints} Punkte [x, y, z], z. B. [[0,0,0],[0,1,0],[2,1,0]].`);
    const { pos, points } = localPoints(input, input.path, (i) => `path[${i}]`);
    const radius = num(input.radius, 'radius', SHAPE_MIN.tubeRadius, MAX_RADIUS);
    const draft: Record<string, unknown> = { kind: 'tube', path: points, radius };
    if (input.radius_end !== undefined) draft.radiusEnd = num(input.radius_end, 'radius_end', SHAPE_MIN.tubeRadius, MAX_RADIUS);
    if (input.inner !== undefined) draft.inner = num(input.inner, 'inner', 0, MAX_RADIUS);
    checkTubeInner(draft);
    if (closed !== undefined) draft.closed = closed;
    const smooth = flag(input, 'smooth');
    if (smooth !== undefined) draft.smooth = smooth;
    if (input.sides !== undefined) draft.sides = int(input.sides, 'sides', 3, L.maxSides);
    return place(input, ctx, counters, pos, draft, 'Rohr');
  },

  async add_loft(input, ctx, counters) {
    const raw = input.sections;
    if (!Array.isArray(raw) || raw.length < 2 || raw.length > L.maxSections) return fail(`sections braucht 2 bis ${L.maxSections} Querschnitte, z. B. [{"at":[0,0,0],"shape":"rect","size":[0.4,0.4]},{"at":[0,0.6,0],"shape":"circle","size":[0.2,0.2]}].`);
    const shapes = raw.map(parseSection);
    const { pos, points } = localPoints(input, raw.map((s) => (s as { at?: unknown }).at), (i) => `sections[${i}].at`);
    const draft: Record<string, unknown> = { kind: 'loft', sections: shapes.map((s, i) => ({ at: points[i], ...s })) };
    for (const key of ['smooth', 'caps'] as const) {
      const v = flag(input, key);
      if (v !== undefined) draft[key] = v;
    }
    if (input.sides !== undefined) draft.sides = int(input.sides, 'sides', 3, L.maxSides);
    return place(input, ctx, counters, pos, draft, 'Übergang');
  },
});
