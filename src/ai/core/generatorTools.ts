/**
 * KI-Generatoren: add_stair (gerade, L, Wendel; schneidet Öffnungen in Decken), add_railing, add_colonnade.
 * Die Rechnung steckt in generatorGeometry.ts; hier werden Eingaben geprüft und Objekte als eine Gruppe angelegt.
 */
import { AI_LIMITS } from '../../../shared/aiTools';
import { FREEFORM_LIMITS, FREEFORM_REF, freeformBounds, sanitizeFreeformState, type CutOp, type FreeformState, type PathPoint, type Vec2 } from '../../../shared/freeform';
import { newEntityId, type EntitySpec, type MaterialSpec, type Quat, type Vec3 } from '../../../shared/types';
import { resolveMaterial } from '../../world/entities/materialPresets';
import { createEntityFromPrefab, getPrefab } from '../../world/entities/prefabs';
import { beamTransform, rotateVec, yawQuat } from './buildGeometry';
import {
  STAIR_HEADROOM,
  columnProfile,
  pathPolyline,
  planStair,
  pointsAlong,
  stairOpenings,
  yawAlong,
  type StairPlan,
  type StairType,
  type WorldCut,
} from './generatorGeometry';
import { applyCommon, coord, fail, num, ok, opts, reserveEntities, str, type RunCounters, type ToolContext } from './tools';
import { centerline } from './pathTools';
import { registerHandlers } from './registry';

const round = (n: number) => Math.round(n * 100) / 100;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const MAX_C = AI_LIMITS.maxCoordinate;
/** Platten sind höchstens so dick (m); dickere Freiformen gelten als Wand oder Körper und werden nicht geschnitten. */
const MAX_SLAB_THICKNESS = 0.8;
/** Schmalere Quader (m) gelten nicht als Decke, sondern als Stufe, Brett oder Balken. */
const MIN_BOX_SLAB_WIDTH = 0.5;
/** Rauheit der Grundformen ohne Material (Freiformen sind sonst etwas rauer). */
const BOX_ROUGHNESS = 0.55;

type Group = { id: string; name: string };

function nameOf(input: Record<string, unknown>, fallback: string): string {
  return input.name === undefined ? fallback : str(input.name, 'name', 80, true) || fallback;
}

function bool(v: unknown, label: string, fallback: boolean): boolean {
  if (v === undefined) return fallback;
  if (typeof v !== 'boolean') fail(`${label} muss true oder false sein.`);
  return v as boolean;
}

function choice<T extends string>(v: unknown, label: string, values: readonly T[], fallback: T): T {
  if (v === undefined) return fallback;
  if (typeof v !== 'string' || !values.includes(v as T)) fail(`${label} muss eines von ${values.join(', ')} sein.`);
  return v as T;
}

function withGroup(entity: EntitySpec, name: string, group: Group): EntitySpec {
  entity.name = name;
  if (!entity.physics) entity.physics = { mode: 'static' };
  entity.group = group.id;
  entity.groupName = group.name;
  return entity;
}

function common(input: Record<string, unknown>, override?: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of ['material', 'physics'] as const) if (input[key] !== undefined) out[key] = input[key];
  return { ...out, ...override };
}

/** Grundform (Quader/Zylinder) mit Mitte, Drehung und Größe. */
function primitive(ref: 'EntitySpec.box' | 'EntitySpec.cylinder', pos: Vec3, rot: Quat, scale: Vec3, input: Record<string, unknown>, name: string, group: Group, override?: Record<string, unknown>): EntitySpec {
  const base = createEntityFromPrefab(ref, [0, 0, 0]);
  base.transform = { pos: [r3(pos[0]), r3(pos[1]), r3(pos[2])], rot, scale: [r3(scale[0]), r3(scale[1]), r3(scale[2])] };
  return withGroup(applyCommon(base, common(input, override), base), name, group);
}

function freeform(pos: Vec3, state: unknown, input: Record<string, unknown>, name: string, group: Group, override?: Record<string, unknown>): EntitySpec {
  let clean: FreeformState;
  try {
    clean = sanitizeFreeformState(state);
  } catch (error) {
    if (error instanceof Error) return fail(error.message.startsWith('Freiform') ? error.message : `Freiform: ${error.message}`);
    throw error;
  }
  const base: EntitySpec = { id: newEntityId(), ref: FREEFORM_REF, transform: { pos, rot: [0, 0, 0, 1], scale: [1, 1, 1] }, state: clean as unknown as Record<string, unknown> };
  return withGroup(applyCommon(base, common(input, override), base), name, group);
}

/** Ruhige Standardfarben, wenn kein Material angegeben ist (statt der bunten Farben der Grundformen). */
const STONE = { color: '#d8d0c2', roughness: 0.85 };
const METAL = { color: '#6f757c', metallic: 0.8, roughness: 0.4 };
const withDefault = (input: Record<string, unknown>, material: Record<string, unknown>): Record<string, unknown> => (input.material === undefined ? { ...input, material } : input);

/** Balken (Zylinder) von a nach b. */
function beam(a: Vec3, b: Vec3, thickness: number, input: Record<string, unknown>, name: string, group: Group, override?: Record<string, unknown>): EntitySpec {
  const t = beamTransform(a, b, thickness);
  return primitive('EntitySpec.cylinder', t.center, t.rot, t.scale, input, name, group, override);
}

/** Pfad relativ zur Mitte seiner Punkte (Ursprung einer Freiform entlang des Pfades). */
function localPath(path: PathPoint[]): { origin: Vec2; local: PathPoint[] } {
  const xs = path.map((q) => q.p[0]);
  const zs = path.map((q) => q.p[1]);
  const origin: Vec2 = [round((Math.min(...xs) + Math.max(...xs)) / 2), round((Math.min(...zs) + Math.max(...zs)) / 2)];
  return { origin, local: path.map((q) => ({ p: [r3(q.p[0] - origin[0]), r3(q.p[1] - origin[1])] as Vec2, ...(q.bulge ? { bulge: q.bulge } : {}) })) };
}

// ---------------------------------------------------------------- Treppen-Öffnungen in Platten

interface SlabInfo {
  e: EntitySpec;
  state: FreeformState;
  min: Vec3;
  max: Vec3;
}

/** Welt-Rahmen einer Freiform (Ecken des lokalen Rahmens gedreht, skaliert, verschoben). */
function worldBounds(e: EntitySpec, state: FreeformState): { min: Vec3; max: Vec3 } | null {
  let b: { min: Vec3; max: Vec3 };
  try {
    b = freeformBounds(state) as { min: Vec3; max: Vec3 };
  } catch {
    return null;
  }
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  const { pos, rot, scale } = e.transform;
  for (let i = 0; i < 8; i++) {
    const c: Vec3 = [(i & 1 ? b.max[0] : b.min[0]) * scale[0], (i & 2 ? b.max[1] : b.min[1]) * scale[1], (i & 4 ? b.max[2] : b.min[2]) * scale[2]];
    const w = rotateVec(rot, c);
    for (let k = 0; k < 3; k++) {
      min[k] = Math.min(min[k], w[k] + pos[k]);
      max[k] = Math.max(max[k], w[k] + pos[k]);
    }
  }
  return { min, max };
}

const overlaps2 = (aMin: Vec2, aMax: Vec2, bMin: Vec3, bMax: Vec3) => aMin[0] < bMax[0] && aMax[0] > bMin[0] && aMin[1] < bMax[2] && aMax[1] > bMin[2];

/** Freiform-Platten (patch/sweep/extrude, flach) zwischen from_y und to_y, die über der Treppe liegen. */
function slabsOver(ctx: ToolContext, plan: StairPlan, fromY: number, toY: number): SlabInfo[] {
  const out: SlabInfo[] = [];
  for (const e of Object.values(ctx.store.getState().entities)) {
    if (e.ref !== FREEFORM_REF || !e.state) continue;
    const state = e.state as unknown as FreeformState;
    if (state.kind !== 'patch' && state.kind !== 'sweep' && state.kind !== 'extrude') continue;
    const b = worldBounds(e, state);
    if (!b) continue;
    if (b.max[1] - b.min[1] > MAX_SLAB_THICKNESS) continue;
    if (b.min[1] <= fromY + 0.3 || b.min[1] > toY + 0.05) continue;
    if (!overlaps2(plan.min, plan.max, b.min, b.max)) continue;
    out.push({ e, state, min: b.min, max: b.max });
  }
  return out;
}

/** Quader, die wie Platten aussehen (flach, über der Treppe). */
function boxSlabsOver(ctx: ToolContext, plan: StairPlan, fromY: number, toY: number): EntitySpec[] {
  return Object.values(ctx.store.getState().entities).filter((e) => {
    if (e.ref !== 'EntitySpec.box') return false;
    const [sx, sy, sz] = e.transform.scale.map(Math.abs);
    const [x, y, z] = e.transform.pos;
    if (sy > MAX_SLAB_THICKNESS || sy >= Math.min(sx, sz)) return false;
    const bottom = y - sy / 2;
    if (bottom <= fromY + 0.3 || bottom > toY + 0.05) return false;
    const r = Math.hypot(sx, sz) / 2;
    return overlaps2(plan.min, plan.max, [x - r, 0, z - r], [x + r, 0, z + r]);
  });
}

/** Warum ein Quader nicht umgewandelt werden darf; undefined = darf. */
function boxKeepReason(e: EntitySpec): string | undefined {
  if (rotateVec(e.transform.rot, [0, 1, 0])[1] < 0.9999) return 'gekippt';
  if (e.script?.source.trim() || e.graph) return 'hat ein Skript';
  if (e.physics?.mode === 'dynamic') return 'dynamische Physik';
  if (e.physics?.mode === 'trigger') return 'Trigger';
  if (Math.min(Math.abs(e.transform.scale[0]), Math.abs(e.transform.scale[2])) < MIN_BOX_SLAB_WIDTH) return `schmaler als ${MIN_BOX_SLAB_WIDTH} m`;
  return undefined;
}

/** Material des Quaders, so dass die Freiform gleich aussieht: Standardwerte ausdrücklich, Textur je Meter statt je Seite. */
function boxMaterialForFreeform(e: EntitySpec): MaterialSpec {
  const shown = resolveMaterial(e.material);
  const out: MaterialSpec = { ...e.material };
  // Eine Bild-Textur ohne Farbe bleibt ungetönt; eine gesetzte Farbe würde sie einfärben.
  if (shown.color === undefined && !shown.textureUrl) out.color = getPrefab(e.ref)?.defaults?.material?.color;
  if (shown.roughness === undefined) out.roughness = BOX_ROUGHNESS;
  if (shown.textureUrl || (shown.pattern && shown.pattern !== 'none')) {
    // Eine Zahl für beide Richtungen: bei nicht quadratischen Platten das geometrische Mittel.
    const side = Math.sqrt(Math.abs(e.transform.scale[0] * e.transform.scale[2]));
    out.uvScale = Math.min(50, Math.max(0.1, r3((shown.uvScale ?? 1) / side)));
  }
  return out;
}

/** Quader als Freiform-Extrusion mit gleicher id, Mitte und Drehung (Maße im Umriss statt in der Skalierung). */
function boxAsFreeform(e: EntitySpec): EntitySpec {
  const [sx, sy, sz] = e.transform.scale.map((v) => r3(Math.abs(v)));
  const outline = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => ({ p: [(a * sx) / 2, (b * sz) / 2] as Vec2 }));
  const shape = sanitizeFreeformState({ kind: 'extrude', outline, height: sy, y0: -sy / 2 });
  return { ...e, ref: FREEFORM_REF, transform: { ...e.transform, scale: [1, 1, 1] }, material: boxMaterialForFreeform(e), state: { ...e.state, ...shape } };
}

/** Wie liegt ein lokaler Schnitt zum Rechteck ±hx, ±hz: daneben, darin/teilweise oder ganz darüber? */
function cutVsRect(cut: CutOp, hx: number, hz: number): 'none' | 'part' | 'all' {
  const [cx, , cz] = cut.pos;
  const corners: Vec2[] = [[-hx, -hz], [hx, -hz], [hx, hz], [-hx, hz]];
  if (cut.shape !== 'box') {
    const [rx, rz] = [cut.size[0] / 2, cut.size[2] / 2];
    if (corners.every(([x, z]) => Math.hypot((x - cx) / rx, (z - cz) / rz) <= 1)) return 'all';
    return Math.hypot(Math.max(0, Math.abs(cx) - hx) / rx, Math.max(0, Math.abs(cz) - hz) / rz) < 1 ? 'part' : 'none';
  }
  const [wx, wz] = [cut.size[0] / 2, cut.size[2] / 2];
  const a = ((cut.rotY ?? 0) * Math.PI) / 180;
  const u: Vec2 = [Math.cos(a), -Math.sin(a)];
  const v: Vec2 = [Math.sin(a), Math.cos(a)];
  const along = corners.map(([x, z]) => [(x - cx) * u[0] + (z - cz) * u[1], (x - cx) * v[0] + (z - cz) * v[1]]);
  if (along.every(([p, q]) => Math.abs(p) <= wx && Math.abs(q) <= wz)) return 'all';
  // Trennende Achsen: die Seiten des Schnitts und die des Rechtecks.
  const apart = (k: 0 | 1, w: number) => Math.min(...along.map((c) => c[k])) >= w || Math.max(...along.map((c) => c[k])) <= -w;
  const reach = (k: 0 | 1) => Math.abs(u[k]) * wx + Math.abs(v[k]) * wz;
  return apart(0, wx) || apart(1, wz) || Math.abs(cx) >= hx + reach(0) || Math.abs(cz) >= hz + reach(1) ? 'none' : 'part';
}

/** Wandelt Quader-Decken über der Treppe in Freiformen um und schneidet sie; was nicht geht, wird mit Grund genannt. */
function cutBoxSlabs(ctx: ToolContext, plan: StairPlan, fromY: number, toY: number): string[] {
  const lines: string[] = [];
  const kept: string[] = [];
  for (const e of boxSlabsOver(ctx, plan, fromY, toY)) {
    const [sx, sy, sz] = e.transform.scale.map(Math.abs);
    const y = e.transform.pos[1];
    const plain: EntitySpec = { ...e, transform: { ...e.transform, scale: [1, 1, 1] } };
    const cuts = stairOpenings(plan, y - sy / 2, y + sy / 2, STAIR_HEADROOM).map((c) => cutToLocal(c, plain));
    const hits = cuts.map((c) => cutVsRect(c, sx / 2, sz / 2));
    if (hits.every((h) => h === 'none')) continue;
    const label = `„${e.name ?? e.id}“ (${e.id})`;
    const reason = boxKeepReason(e) ?? (hits.includes('all') ? 'liegt ganz in der Öffnung' : undefined);
    if (reason) {
      kept.push(`${label}: ${reason}`);
      continue;
    }
    try {
      const next = boxAsFreeform(e);
      const used = cuts.filter((_, i) => hits[i] === 'part');
      const state = { ...next.state, ...sanitizeFreeformState({ ...next.state, cuts: used }) };
      ctx.store.getState().updateEntity(e.id, { ref: next.ref, transform: next.transform, material: next.material, state }, opts);
      lines.push(`Quader ${label} in eine Freiform umgewandelt (gleiche id) und Öffnung geschnitten (${used.length} Schnitt${used.length === 1 ? '' : 'e'}, Unterkante ${round(y - sy / 2)} m).${next.material?.uvScale !== e.material?.uvScale ? ' Muster bzw. Textur ist auf Meter umgerechnet, ihre Richtung kann sich um 90° ändern.' : ''}`);
    } catch (error) {
      kept.push(`${label}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  if (kept.length > 0) lines.push(`Quader über der Treppe NICHT geschnitten: ${kept.join('; ')}. Verschiebe oder entferne sie, falls sie den Weg versperren.`);
  return lines;
}

/** Schnitt aus Weltkoordinaten in lokale Koordinaten der Freiform (Verschiebung, Drehung, Skalierung; Drehung um Y). */
function cutToLocal(cut: WorldCut, e: EntitySpec): CutOp {
  const [x, y, z] = e.transform.pos;
  const [qx, qy, qz, qw] = e.transform.rot;
  const [sx, sy, sz] = e.transform.scale;
  const inv = rotateVec([-qx, -qy, -qz, qw], [cut.pos[0] - x, cut.pos[1] - y, cut.pos[2] - z]);
  const pos: Vec3 = [r3(inv[0] / (sx || 1)), r3(inv[1] / (sy || 1)), r3(inv[2] / (sz || 1))];
  // Gierwinkel der Entity: wohin zeigt ihre +Z-Achse?
  const fz = rotateVec(e.transform.rot, [0, 0, 1]);
  const entityYaw = (Math.atan2(fz[0], fz[2]) * 180) / Math.PI;
  const size: Vec3 = [r3(cut.size[0] / Math.abs(sx || 1)), r3(cut.size[1] / Math.abs(sy || 1)), r3(cut.size[2] / Math.abs(sz || 1))];
  const rotY = round((cut.rotY - entityYaw) % 360);
  return { shape: cut.shape, pos, size, ...(Math.abs(rotY) > 1e-3 ? { rotY } : {}) };
}

/** Schneidet die nötigen Öffnungen in die Platten; liefert Textzeilen für das Ergebnis. */
function cutSlabs(ctx: ToolContext, plan: StairPlan, fromY: number, toY: number): string[] {
  const lines: string[] = [];
  for (const slab of slabsOver(ctx, plan, fromY, toY)) {
    const cuts = stairOpenings(plan, slab.min[1], slab.max[1], STAIR_HEADROOM).filter((c) => overlaps2(c.min, c.max, slab.min, slab.max));
    if (cuts.length === 0) continue;
    const existing = slab.state.cuts ?? [];
    if (existing.length + cuts.length > FREEFORM_LIMITS.maxCuts) {
      lines.push(`„${slab.e.name ?? slab.e.id}“ (${slab.e.id}) NICHT geschnitten: höchstens ${FREEFORM_LIMITS.maxCuts} Schnitte, vorhanden ${existing.length}, nötig ${cuts.length}.`);
      continue;
    }
    const local = cuts.map((c) => cutToLocal(c, slab.e));
    // Ein Schnitt, der die ganze Platte verschluckt, ergäbe ein leeres Netz und würde beim Anzeigen verworfen.
    const b = freeformBounds(slab.state);
    const [mx, mz] = [(b.min[0] + b.max[0]) / 2, (b.min[2] + b.max[2]) / 2];
    if (local.some((c) => cutVsRect({ ...c, pos: [c.pos[0] - mx, c.pos[1], c.pos[2] - mz] }, b.max[0] - mx, b.max[2] - mz) === 'all')) {
      lines.push(`„${slab.e.name ?? slab.e.id}“ (${slab.e.id}) NICHT geschnitten: liegt ganz in der Öffnung. Verschiebe oder entferne sie, falls sie den Weg versperrt.`);
      continue;
    }
    const next = { ...slab.state, cuts: [...existing, ...local] };
    let clean: FreeformState;
    try {
      clean = sanitizeFreeformState(next);
    } catch (error) {
      lines.push(`„${slab.e.name ?? slab.e.id}“ (${slab.e.id}) NICHT geschnitten: ${error instanceof Error ? error.message : String(error)}`);
      continue;
    }
    ctx.store.getState().updateEntity(slab.e.id, { state: clean as unknown as Record<string, unknown> }, opts);
    lines.push(`Öffnung in „${slab.e.name ?? slab.e.id}“ (${slab.e.id}) geschnitten (${cuts.length} Schnitt${cuts.length === 1 ? '' : 'e'}, Unterkante ${round(slab.min[1])} m).`);
  }
  lines.push(...cutBoxSlabs(ctx, plan, fromY, toY));
  return lines;
}

// ---------------------------------------------------------------- Handler

registerHandlers({
  async add_stair(input, ctx, counters: RunCounters) {
    const type = choice<StairType>(input.type, 'type', ['straight', 'l', 'spiral'], 'straight');
    const p = coord(input.position, 'position');
    const fromY = num(input.from_y, 'from_y', -MAX_C, MAX_C);
    const toY = num(input.to_y, 'to_y', -MAX_C, MAX_C);
    if (toY - fromY < 0.3) fail(`to_y muss mindestens 0,3 m über from_y liegen (from_y ${fromY}, to_y ${toY}).`);
    if (toY - fromY > 30) fail('Höchstens 30 m Höhenunterschied je Treppe; teile sie in Geschosse.');
    const width = input.width === undefined ? 1.2 : num(input.width, 'width', 0.5, 6);
    const directionDeg = input.direction_degrees === undefined ? 0 : num(input.direction_degrees, 'direction_degrees', -3600, 3600);
    const radius = input.radius === undefined ? 1.2 : num(input.radius, 'radius', 0.6, 6);
    const turnDeg = input.turn_degrees === undefined ? (type === 'spiral' ? 360 : 90) : num(input.turn_degrees, 'turn_degrees', -1080, 1080);
    if (type === 'spiral' && Math.abs(turnDeg) < 90) fail('Eine Wendeltreppe braucht turn_degrees von mindestens 90 (Betrag).');
    const riseTarget = input.rise === undefined ? undefined : num(input.rise, 'rise', 0.12, 0.25);
    const tread = input.tread === undefined ? undefined : num(input.tread, 'tread', 0.2, 0.5);
    const railing = bool(input.railing, 'railing', false);
    const cut = bool(input.cut_slabs, 'cut_slabs', true);
    const plan = planStair({ type, position: [p[0], p[2]], fromY, toY, width, directionDeg, radius, turnDeg, riseTarget, tread });
    const total = plan.pieces.length + (railing ? plan.rails.length + plan.posts.length : 0);
    if (total > AI_LIMITS.maxPerCall) fail(`Die Treppe bräuchte ${total} Teile (höchstens ${AI_LIMITS.maxPerCall} je Aufruf); wähle eine größere Stufenhöhe (rise) oder teile sie.`);
    await reserveEntities(ctx, counters, total, 'diese Treppe');
    const name = nameOf(input, type === 'spiral' ? 'Wendeltreppe' : 'Treppe');
    const group: Group = { id: newEntityId('grp'), name };
    const entities: EntitySpec[] = [];
    plan.pieces.forEach((piece, i) => {
      const ref = piece.shape === 'box' ? 'EntitySpec.box' : 'EntitySpec.cylinder';
      const label = piece.role === 'stufe' ? `${name} Stufe ${i + 1}` : piece.role === 'podest' ? `${name} Podest` : `${name} Spindel`;
      entities.push(primitive(ref, piece.center, yawQuat(piece.yaw), piece.size, withDefault(input, piece.shape === 'box' ? STONE : METAL), label, group));
    });
    if (railing) {
      for (const post of plan.posts) entities.push(beam(post.base, [post.base[0], post.base[1] + post.height, post.base[2]], 0.05, withDefault(input, METAL), `${name} Geländerpfosten`, group));
      for (const [a, b] of plan.rails) entities.push(beam(a, b, 0.05, withDefault(input, METAL), `${name} Handlauf`, group));
    }
    // Erst schneiden, dann anlegen: sonst hielte die Plattensuche die eigenen Stufen für Decken.
    const cutLines = cut ? cutSlabs(ctx, plan, fromY, toY) : [];
    for (const e of entities) ctx.store.getState().addEntity(e, opts);
    counters.newEntities += entities.length;
    const kind = type === 'spiral' ? `Wendeltreppe (Radius ${round(radius)} m, ${round(turnDeg)}°)` : type === 'l' ? 'L-Treppe mit Podest' : 'gerade Treppe';
    const cutText = cut ? (cutLines.length > 0 ? `\n${cutLines.join('\n')}` : ' Keine Platte über der Treppe gefunden (nichts geschnitten).') : '';
    return ok(
      `${kind} angelegt: group="${group.id}", ${plan.count} Stufen à ${round(plan.rise)} m Höhe, Auftritt ${round(plan.tread)} m${type === 'spiral' ? ' (auf der Lauflinie)' : ''}, ${entities.length} Teile. Grundriss x ${round(plan.min[0])}…${round(plan.max[0])}, z ${round(plan.min[1])}…${round(plan.max[1])}; oberste Stufe endet auf y = ${round(toY)}.${cutText}`,
      `${name} gebaut (${plan.count} Stufen)`,
      true,
    );
  },

  async add_railing(rawInput, ctx, counters) {
    const input = withDefault(rawInput, METAL);
    const { path, closed } = centerline(input, ctx);
    const yIn = input.y ?? input.y0;
    const y = yIn === undefined ? 0 : num(yIn, 'y', -MAX_C, MAX_C);
    const height = input.height === undefined ? 1 : num(input.height, 'height', 0.3, 3);
    const spacing = input.post_spacing === undefined ? 1.2 : num(input.post_spacing, 'post_spacing', 0.3, 10);
    const thick = input.post_thickness === undefined ? 0.06 : num(input.post_thickness, 'post_thickness', 0.02, 0.5);
    const infill = choice(input.infill, 'infill', ['none', 'glass', 'bars'] as const, 'none');
    const barSpacing = input.bar_spacing === undefined ? 0.12 : num(input.bar_spacing, 'bar_spacing', 0.08, 1);
    const poly = pathPolyline(path, closed);
    if (poly.total < 0.2) fail('Der Pfad ist zu kurz (mindestens 0,2 m).');
    const posts = pointsAlong(poly, spacing, 'max');
    const bars = infill === 'bars' ? pointsAlong(poly, barSpacing, 'max').filter((b) => posts.every((q) => Math.hypot(q.p[0] - b.p[0], q.p[1] - b.p[1]) > barSpacing / 2)) : [];
    const total = posts.length + 1 + (infill === 'glass' ? 1 : 0) + bars.length;
    if (total > AI_LIMITS.maxPerCall) fail(`Das Geländer bräuchte ${total} Teile (höchstens ${AI_LIMITS.maxPerCall} je Aufruf); vergrößere post_spacing/bar_spacing oder teile den Pfad.`);
    await reserveEntities(ctx, counters, total, 'dieses Geländer');
    const name = nameOf(input, 'Geländer');
    const group: Group = { id: newEntityId('grp'), name };
    const { origin, local } = localPath(path);
    const entities: EntitySpec[] = [];
    const railH = Math.min(0.06, height / 4);
    for (const q of posts) entities.push(primitive('EntitySpec.cylinder', [q.p[0], y + (height - railH) / 2, q.p[1]], [0, 0, 0, 1], [thick, height - railH, thick], input, `${name} Pfosten`, group));
    const sweep = (h: number, t: number, y0: number) => ({ kind: 'sweep', path: local, ...(closed ? { closedPath: true } : {}), height: h, thickness: t, y0 });
    entities.push(freeform([origin[0], 0, origin[1]], sweep(railH, Math.max(0.05, thick), r3(y + height - railH)), input, `${name} Handlauf`, group));
    if (infill === 'glass') entities.push(freeform([origin[0], 0, origin[1]], sweep(r3(height - railH - 0.15), 0.02, r3(y + 0.1)), input, `${name} Glas`, group, { material: { preset: 'glas' } }));
    for (const b of bars) entities.push(primitive('EntitySpec.cylinder', [b.p[0], y + 0.05 + (height - railH - 0.05) / 2, b.p[1]], [0, 0, 0, 1], [0.02, height - railH - 0.05, 0.02], input, `${name} Stab`, group));
    for (const e of entities) ctx.store.getState().addEntity(e, opts);
    counters.newEntities += entities.length;
    return ok(
      `Geländer angelegt: group="${group.id}", Länge ${round(poly.total)} m, ${posts.length} Pfosten (Abstand ${round(poly.total / Math.max(1, closed ? posts.length : posts.length - 1))} m), Höhe ${round(height)} m ab y = ${round(y)}${infill === 'glass' ? ', Glasfüllung' : infill === 'bars' ? `, ${bars.length} Stäbe` : ''}; ${entities.length} Teile.`,
      `${name} gebaut (${posts.length} Pfosten)`,
      true,
    );
  },

  async add_colonnade(rawInput, ctx, counters) {
    const input = withDefault(rawInput, STONE);
    const { path, closed } = centerline(input, ctx);
    const yIn = input.y ?? input.y0;
    const y = yIn === undefined ? 0 : num(yIn, 'y', -MAX_C, MAX_C);
    const spacing = input.spacing === undefined ? 3 : num(input.spacing, 'spacing', 0.5, 50);
    const height = input.height === undefined ? 3 : num(input.height, 'height', 0.5, 30);
    const diameter = input.diameter === undefined ? 0.4 : num(input.diameter, 'diameter', 0.05, 5);
    const column = choice(input.column, 'column', ['cylinder', 'box', 'lathe'] as const, 'cylinder');
    const architrave = bool(input.architrave, 'architrave', false);
    const archH = input.architrave_height === undefined ? 0.4 : num(input.architrave_height, 'architrave_height', 0.05, 3);
    const poly = pathPolyline(path, closed);
    if (poly.total < 0.2) fail('Der Pfad ist zu kurz (mindestens 0,2 m).');
    const spots = pointsAlong(poly, spacing, 'nearest');
    const total = spots.length + (architrave ? 1 : 0);
    if (total > AI_LIMITS.maxPerCall) fail(`Der Säulengang bräuchte ${total} Teile (höchstens ${AI_LIMITS.maxPerCall} je Aufruf); vergrößere spacing.`);
    await reserveEntities(ctx, counters, total, 'diesen Säulengang');
    const name = nameOf(input, 'Säulengang');
    const group: Group = { id: newEntityId('grp'), name };
    const entities: EntitySpec[] = [];
    const profile = column === 'lathe' ? columnProfile(diameter / 2, height) : [];
    spots.forEach((q, i) => {
      const label = `${name} Säule ${i + 1}`;
      if (column === 'lathe') entities.push(freeform([r3(q.p[0]), r3(y), r3(q.p[1])], { kind: 'lathe', profile, segments: 32 }, input, label, group));
      else entities.push(primitive(column === 'box' ? 'EntitySpec.box' : 'EntitySpec.cylinder', [q.p[0], y + height / 2, q.p[1]], yawQuat(yawAlong(q.t)), [diameter, height, diameter], input, label, group));
    });
    if (architrave) {
      const { origin, local } = localPath(path);
      const width = column === 'lathe' ? diameter * 1.35 + 0.1 : diameter + 0.1;
      entities.push(freeform([origin[0], 0, origin[1]], { kind: 'sweep', path: local, ...(closed ? { closedPath: true } : {}), height: archH, thickness: r3(width), y0: r3(y + height) }, input, `${name} Architrav`, group));
    }
    for (const e of entities) ctx.store.getState().addEntity(e, opts);
    counters.newEntities += entities.length;
    const gap = poly.total / Math.max(1, closed ? spots.length : spots.length - 1);
    return ok(
      `Säulengang angelegt: group="${group.id}", ${spots.length} Säulen (${column}, Ø ${round(diameter)} m, Höhe ${round(height)} m) im Abstand ${round(gap)} m entlang ${round(poly.total)} m${architrave ? `, Architrav bis y = ${round(y + height + archH)}` : ''}; ${entities.length} Teile.`,
      `${name} gebaut (${spots.length} Säulen)`,
      true,
    );
  },
});
