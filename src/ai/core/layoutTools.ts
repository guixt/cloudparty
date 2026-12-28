/**
 * KI-Handler: Platzieren (place) und Möblieren (layout) nach Bauplan. Schemas: shared/aiTools/layout.ts.
 * Die Raumvorlagen (src/site/templates) rechnen rein geometrisch; hier werden daraus Objekte, je Möbel eine Gruppe.
 */
import { AI_LIMITS } from '../../../shared/aiTools';
import { FREEFORM_REF, sanitizeFreeformState } from '../../../shared/freeform';
import { frontDirection } from '../../../shared/front';
import { pointInPolygon, polygonBounds, zoneToWorld, type SiteLevel, type SiteSpec, type SiteZone } from '../../../shared/site';
import { newEntityId, type EntitySpec, type Quat, type Vec3 } from '../../../shared/types';
import { getLibrary } from '../../library';
import { instantiateItem } from '../../library/logic';
import { coveredShare, siteWithWindows } from '../../site/core/windows';
import { LAYOUT_STYLES, TEMPLATE_NAMES, doorArea, planLayout, rectInPolygon, rectsOverlap, roomCenter, templateName, wallsOf, type Obstacle, type Part, type PlacedPiece, type Rect, type TemplateOptions } from '../../site/templates';
import { edgeDistance, rectCorners } from '../../site/templates/geometry';
import { createEntityFromPrefab } from '../../world/entities/prefabs';
import { getRecipe } from '../notes/recipes';
import { compassVector } from './anchors';
import { entityBox, idsText } from './buildTools';
import { quatMul, rotateVec, unionBox, yawQuat, type Box } from './buildGeometry';
import { freeformWorldMesh } from './meshCollide';
import { describeOverlaps, findOverlaps, obbOf } from './overlap';
import { baseEntityFor, isKnownRef, knownRefs } from './refs';
import { getHandler, registerHandlers } from './registry';
import { getRunLimits } from './runLimits';
import { wrapData } from './summary';
import { applyCommon, fail, int, num, obj, ok, opts, reserveEntities, resolveTargets, str, vec, ToolError, type Handler, type RunCounters, type ToolContext, type ToolOutcome } from './tools';
import { color, oneOf } from './validate';

const r2 = (n: number) => Math.round(n * 100) / 100;
const r4 = (n: number) => Math.round(n * 10000) / 10000;
const DEG = 180 / Math.PI;
const MAX_C = AI_LIMITS.maxCoordinate;

// ---------------------------------------------------------------- Bauplan

function byIdOrName<T extends { id: string; name: string }>(list: T[], raw: unknown, what: string): T {
  const key = str(raw, what, 80).trim();
  const exact = list.find((e) => e.id === key);
  if (exact) return exact;
  const hits = list.filter((e) => e.name.trim().toLowerCase() === key.toLowerCase() || e.id.toLowerCase() === key.toLowerCase());
  if (hits.length === 1) return hits[0];
  if (hits.length > 1) return fail(`${what} „${key}“ ist nicht eindeutig (${hits.map((h) => h.id).join(', ')}). Nimm die id.`);
  const known = list.slice(0, 20).map((e) => (e.name === e.id ? e.id : `${e.id} („${e.name}“)`)).join(', ');
  return fail(`${what} „${key}“ steht nicht im Bauplan. ${list.length > 0 ? `Vorhanden: ${known}${list.length > 20 ? ' …' : ''}.` : 'Lege den Bauplan zuerst mit site_set an.'}`);
}
function levelOf(site: SiteSpec, zone: SiteZone): SiteLevel {
  return site.levels.find((l) => l.id === zone.level) ?? fail(`Das Geschoss „${zone.level}“ der Zone fehlt im Bauplan.`);
}

// ---------------------------------------------------------------- Maße vorhandener Objekte

/** Echte Maße der Möbel-Bausteine (entityBox schätzt sie nur): lokaler Rahmen [min, max] bei Größe 1. */
function prefabBox(e: EntitySpec): { min: Vec3; max: Vec3 } | null {
  if (e.ref === 'EntitySpec.bench') {
    const seats = Math.max(1, Math.round(typeof e.state?.seats === 'number' ? e.state.seats : 3));
    const half = (seats * 0.62 + 0.3) / 2;
    return { min: [-half, 0, -0.25], max: [half, 0.98, 0.3] };
  }
  if (e.ref === 'EntitySpec.chair') return { min: [-0.25, 0, -0.25], max: [0.25, 1, 0.3] };
  if (e.ref === 'EntitySpec.table') return { min: [-0.8, 0, -0.45], max: [0.8, 0.79, 0.45] };
  return null;
}
/** Diese Bausteine haben die Lehne bei +z, ihre Vorderseite ist also −z. */
const FRONT_MINUS_Z = new Set(['EntitySpec.bench', 'EntitySpec.chair']);

function boxOf(e: EntitySpec): { box: Box; approx: boolean } {
  const b = prefabBox(e);
  if (!b) return entityBox(e);
  const { pos, rot, scale } = e.transform;
  const pts = Array.from({ length: 8 }, (_, i): Vec3 => {
    const p = rotateVec(rot, [(i & 1 ? b.max[0] : b.min[0]) * scale[0], (i & 2 ? b.max[1] : b.min[1]) * scale[1], (i & 4 ? b.max[2] : b.min[2]) * scale[2]]);
    return [p[0] + pos[0], p[1] + pos[1], p[2] + pos[2]];
  });
  return { box: unionBox(pts.map((p) => ({ min: p, max: p }))), approx: false };
}

const NOT_SOLID = new Set(['EntitySpec.light', 'EntitySpec.sound', 'EntitySpec.avatar-spawn']);
/** Abstand der Abtastpunkte auf Freiform-Netzen. */
const SAMPLE = 0.12;

/** Was schon im Raum steht, als Rechtecke im Grundriss mit Höhenbereich über dem Fußboden. */
function obstaclesIn(ctx: ToolContext, zone: SiteZone, level: SiteLevel, ignore: Set<string>): Obstacle[] {
  const { entities, order } = ctx.store.getState();
  const poly = zone.polygon;
  const { min, max } = polygonBounds(poly);
  const out: Obstacle[] = [];
  const add = (rect: Rect, y0: number, y1: number) => {
    // Teile, die am Rand hereinragen (Wände, ungenaue Umrisse), dürfen ein paar Zentimeter überstehen.
    const shrink = rectInPolygon(rect, poly) ? 0 : 0.04;
    out.push({ rect: { ...rect, hw: Math.max(0.01, rect.hw - shrink), hd: Math.max(0.01, rect.hd - shrink) }, y0: y0 - level.floorY, y1: y1 - level.floorY });
  };
  for (const id of order) {
    const e = entities[id];
    if (!e || ignore.has(id) || NOT_SOLID.has(e.ref) || e.ref.startsWith('EntitySpec.water') || e.physics?.mode === 'trigger') continue;
    const { box } = boxOf(e);
    if (box.max[0] <= min[0] || box.min[0] >= max[0] || box.max[2] <= min[1] || box.min[2] >= max[1]) continue;
    if (box.max[1] <= level.floorY + 0.06 || box.min[1] >= level.floorY + level.height) continue;
    const obb = prefabBox(e) ? null : obbOf(e);
    const kind = e.ref === FREEFORM_REF ? e.state?.kind : undefined;
    const mesh = kind !== undefined && kind !== 'rbox' ? freeformWorldMesh(e) : null;
    if (mesh) {
      sampleMesh(mesh, poly, level, out);
      continue;
    }
    if (obb && Math.abs(obb.axes[1][1]) > 0.999) add({ x: obb.center[0], z: obb.center[2], hw: obb.half[0], hd: obb.half[2], yaw: Math.atan2(obb.axes[2][0], obb.axes[2][2]) * DEG }, box.min[1], box.max[1]);
    else add({ x: (box.min[0] + box.max[0]) / 2, z: (box.min[2] + box.max[2]) / 2, hw: (box.max[0] - box.min[0]) / 2, hd: (box.max[2] - box.min[2]) / 2, yaw: 0 }, box.min[1], box.max[1]);
  }
  return out;
}
/** Gekrümmte Teile: Oberfläche abtasten, je Rasterzelle ein kleines Hindernis mit Höhenbereich. */
function sampleMesh(mesh: { pos: ArrayLike<number>; tris: ArrayLike<number> }, poly: SiteZone['polygon'], level: SiteLevel, out: Obstacle[]): void {
  const cells = new Map<string, Obstacle>();
  const point = (i: number): Vec3 => [mesh.pos[i * 3], mesh.pos[i * 3 + 1], mesh.pos[i * 3 + 2]];
  const { min, max } = polygonBounds(poly);
  for (let t = 0; t < mesh.tris.length; t += 3) {
    const [a, b, c] = [point(mesh.tris[t]), point(mesh.tris[t + 1]), point(mesh.tris[t + 2])];
    const y0 = Math.min(a[1], b[1], c[1]) - level.floorY;
    const y1 = Math.max(a[1], b[1], c[1]) - level.floorY;
    if (y1 <= 0.06 || y0 >= level.height) continue;
    if (Math.max(a[0], b[0], c[0]) < min[0] || Math.min(a[0], b[0], c[0]) > max[0] || Math.max(a[2], b[2], c[2]) < min[1] || Math.min(a[2], b[2], c[2]) > max[1]) continue;
    const len = Math.max(Math.hypot(b[0] - a[0], b[2] - a[2]), Math.hypot(c[0] - a[0], c[2] - a[2]), Math.hypot(c[0] - b[0], c[2] - b[2]));
    const n = Math.min(200, Math.max(1, Math.ceil(len / SAMPLE)));
    for (let i = 0; i <= n; i++)
      for (let k = 0; k <= n - i; k++) {
        const x = a[0] + ((b[0] - a[0]) * i + (c[0] - a[0]) * k) / n;
        const z = a[2] + ((b[2] - a[2]) * i + (c[2] - a[2]) * k) / n;
        const key = `${Math.round(x / (SAMPLE / 2))},${Math.round(z / (SAMPLE / 2))}`;
        const known = cells.get(key);
        if (known) {
          known.y0 = Math.min(known.y0, y0);
          known.y1 = Math.max(known.y1, y1);
        } else if (pointInPolygon([x, z], poly) && edgeDistance([x, z], poly) > 0.05) cells.set(key, { rect: { x, z, hw: 0.02, hd: 0.02, yaw: 0 }, y0, y1 });
      }
  }
  out.push(...cells.values());
}

// ---------------------------------------------------------------- Möbelteile → Objekte

/** Lokaler Umriss [z, y] hochkant stellen: x → z, z → y, y (Dicke) → x. */
const UPRIGHT: Quat = [-0.5, -0.5, -0.5, 0.5];

/** Baut aus einem Teil ein Objekt; `origin` = Fußpunkt des Möbels in der Welt, `yaw` = seine Drehung. */
export function partEntity(part: Part, origin: Vec3, yaw: number): EntitySpec {
  const s = part.shape;
  const turn = yawQuat(yaw);
  let local: Vec3 = [...part.pos];
  let rot = yawQuat(part.yaw ?? 0);
  let e: EntitySpec;
  if (s.kind === 'box' || s.kind === 'cylinder' || s.kind === 'sphere') {
    e = createEntityFromPrefab(`EntitySpec.${s.kind}`, [0, 0, 0]);
    e.transform.scale = [...s.size];
    local[1] += s.size[1] / 2;
  } else if (s.kind === 'light') {
    e = createEntityFromPrefab('EntitySpec.light', [0, 0, 0]);
    e.state = { ...e.state, intensity: s.intensity, range: r2(s.range) };
  } else {
    const state =
      s.kind === 'rbox' ? { kind: 'rbox', size: s.size, radius: s.radius, segments: 3 }
      : s.kind === 'extrude' ? { kind: 'extrude', outline: s.outline, ...(s.holes ? { holes: s.holes } : {}), height: s.height, ...(s.bevel ? { bevel: s.bevel, bevelSegments: 2 } : {}), segments: 10 }
      : s.kind === 'lathe' ? { kind: 'lathe', profile: s.profile, segments: 24 }
      : { kind: 'extrude', outline: s.outline.map((p) => ({ p })), height: s.height };
    e = { id: newEntityId(), ref: FREEFORM_REF, transform: { pos: [0, 0, 0], rot: [0, 0, 0, 1], scale: [1, 1, 1] }, state: sanitizeFreeformState(state) as unknown as Record<string, unknown> };
    if (s.kind === 'profile') {
      rot = quatMul(rot, UPRIGHT);
      local = [local[0] - s.height / 2, local[1], local[2]];
    }
  }
  const p = rotateVec(turn, local);
  e.transform.pos = [r4(origin[0] + p[0]), r4(origin[1] + p[1]), r4(origin[2] + p[2])];
  e.transform.rot = quatMul(turn, rot);
  e.name = part.name;
  e.material = { ...part.material };
  e.physics = { mode: part.soft ? 'none' : 'static' };
  return e;
}

/** Aufträge, in denen gerade ein Rezept über layout läuft (Schutz vor Rezepten, die sich selbst aufrufen). */
const recipeRuns = new WeakSet<RunCounters>();
/** Kopien solcher Gruppen (place mit source): Ausrichtung bleibt erkennbar, `replace` lässt sie stehen. */
const LAYOUT_COPY = 'layoutkopie';
/** Möbel aus den festen Vorlagen und ihre Kopien; Bibliotheks-Bausteine (`layout.<Zone>.bib_…`) gehören nicht dazu. */
const TEMPLATE_GROUP = /^(layout\.[^.]+\._|layoutkopie_)/;
/** Kennung der Gruppen, die layout in einer Zone angelegt hat (für `replace`). */
const layoutPrefix = (zone: SiteZone) => `layout.${zone.id}.`;

function pieceEntities(p: PlacedPiece, zone: SiteZone, floorY: number): EntitySpec[] {
  const group = newEntityId(layoutPrefix(zone));
  return p.piece.parts.map((part) => ({ ...partEntity(part, [p.anchor.x, floorY, p.anchor.z], p.anchor.yaw), group, groupName: `${p.piece.name} (${zone.name})`.slice(0, 80) }));
}

function parseOptions(raw: unknown): TemplateOptions {
  if (raw === undefined) return {};
  const o = obj(raw, 'options');
  const known = ['style', 'accent', 'light', 'beds', 'bath', 'max'];
  const bad = Object.keys(o).filter((k) => !known.includes(k));
  if (bad.length > 0) fail(`options: ${bad.map((b) => b.slice(0, 30)).join(', ')} gibt es nicht. Möglich: ${known.join(', ')}.`);
  if (o.light !== undefined && typeof o.light !== 'boolean') fail('options.light muss true oder false sein.');
  return {
    ...(o.style !== undefined ? { style: oneOf(o.style, 'options.style', LAYOUT_STYLES) } : {}),
    ...(o.accent !== undefined ? { accent: color(o.accent, 'options.accent') } : {}),
    ...(o.light !== undefined ? { light: o.light as boolean } : {}),
    ...(o.beds !== undefined ? { beds: oneOf(o.beds, 'options.beds', ['double', 'twin', 'single'] as const) } : {}),
    ...(o.bath !== undefined ? { bath: oneOf(o.bath, 'options.bath', ['shower', 'tub'] as const) } : {}),
    ...(o.max !== undefined ? { max: int(o.max, 'options.max', 1, 60) } : {}),
  };
}

/** Startwert aus der Zonen-id, damit gleiche Räume ohne `seed` nicht alle gleich aussehen. */
const seedOf = (id: string) => [...id].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 100000, 7);

async function libraryItem(raw: string) {
  const api = getLibrary() ?? fail('Die Bibliothek ist nicht verfügbar.');
  const key = str(raw, 'library', 200).trim();
  const direct = await api.get(key);
  if (direct) return direct;
  const hits = (await api.list()).filter((m) => m.name.trim().toLowerCase() === key.toLowerCase());
  const item = hits.length > 0 ? await api.get(hits[0].id) : undefined;
  return item ?? fail(`Kein Bibliotheks-Baustein „${key.slice(0, 60)}“. library_list zeigt die vorhandenen.`);
}

// ---------------------------------------------------------------- Setzen auf den Boden

/** Dreht Objekte gemeinsam um die Senkrechte durch `pivot` und verschiebt den Drehpunkt nach `to`. */
function moveTogether(list: EntitySpec[], pivot: Vec3, yaw: number, to: Vec3): EntitySpec[] {
  const q = yawQuat(yaw);
  return list.map((e) => {
    const p = e.transform.pos;
    const d = rotateVec(q, [p[0] - pivot[0], p[1] - pivot[1], p[2] - pivot[2]]);
    return { ...e, transform: { ...e.transform, pos: [r4(to[0] + d[0]), r4(to[1] + d[1]), r4(to[2] + d[2])] as Vec3, rot: quatMul(q, e.transform.rot) } };
  });
}

interface Spot {
  x: number;
  z: number;
  yaw: number;
  /** An der Wand zählt die Rückseite, sonst die Mitte der Grundfläche. */
  back: boolean;
}
function wallSpot(zone: SiteZone, wall: unknown, offset: unknown, gap: number): Spot {
  const dir = compassVector(oneOf(wall, 'wall', ['north', 'south', 'east', 'west'] as const)) as [number, number];
  const walls = wallsOf(zone.polygon).filter((w) => -(w.n[0] * dir[0] + w.n[1] * dir[1]) > 0.7);
  if (walls.length === 0) return fail(`Die Zone „${zone.name}“ hat keine Wand in Richtung ${String(wall)}. Nimm at.`);
  const w = walls.reduce((a, b) => (b.len > a.len ? b : a));
  const off = offset === undefined ? w.len / 2 : num(offset, 'offset', 0, 2 * MAX_C);
  if (off > w.len) fail(`offset ${off} liegt hinter dem Ende der Wand (${r2(w.len)} m lang).`);
  // Gemessen ab dem Ende mit kleinerem x (Nord/Süd) bzw. z (West/Ost)
  const forward = Math.abs(dir[1]) > 0.5 ? w.u[0] > 0 : w.u[1] > 0;
  const t = forward ? off : w.len - off;
  return { x: w.a[0] + w.u[0] * t + w.n[0] * gap, z: w.a[1] + w.u[1] * t + w.n[1] * gap, yaw: w.yaw, back: true };
}

const vecText = (v: Vec3) => v.map(r2).join(', ');
const sizeText = (b: Box) => `Maße: min [${vecText(b.min)}], max [${vecText(b.max)}] (m).`;
const boxRect = (b: Box): Rect => ({ x: (b.min[0] + b.max[0]) / 2, z: (b.min[2] + b.max[2]) / 2, hw: (b.max[0] - b.min[0]) / 2, hd: (b.max[2] - b.min[2]) / 2, yaw: 0 });

/** Warnungen: ragt aus dem Raum, steht vor einer Tür, verdeckt ein Fenster, höher als die Decke. */
function roomWarnings(zone: SiteZone, level: SiteLevel, rect: Rect, box: Box): string {
  const out: string[] = [];
  if (!rectInPolygon(rect, zone.polygon)) out.push(`ragt aus der Zone „${zone.name}“`);
  const walls = wallsOf(zone.polygon);
  if (box.min[1] < level.floorY + 2 && (zone.doors ?? []).some((d) => {
    const a = doorArea(d, walls);
    return !!a && rectsOverlap(rect, a.rect);
  })) out.push('steht im Türbereich');
  if ((zone.windows ?? []).some((w) => coveredShare(zone, w, [{ points: rectCorners(rect), y0: box.min[1] - level.floorY, y1: box.max[1] - level.floorY }]) > 0)) out.push('verdeckt ein Fenster');
  if (box.max[1] > level.floorY + level.height + 0.01) out.push(`ist höher als das Geschoss (${r2(level.height)} m)`);
  return out.length > 0 ? ` ⚠ Achtung: ${out.join('; ')}.` : '';
}

/** Setzt Objekte (Vorderseite +z) mit der Unterkante auf `y` an den Ort und legt sie an. */
function settle(list: EntitySpec[], spot: Spot, y: number): { entities: EntitySpec[]; rect: Rect; box: Box; approx: boolean } {
  const boxes = list.map(boxOf);
  const b = unionBox(boxes.map((q) => q.box));
  const pivot: Vec3 = [(b.min[0] + b.max[0]) / 2, b.min[1], spot.back ? b.min[2] : (b.min[2] + b.max[2]) / 2];
  const entities = moveTogether(list, pivot, spot.yaw, [spot.x, y, spot.z]);
  const hd = (b.max[2] - b.min[2]) / 2;
  const mid = spot.back ? rotateVec(yawQuat(spot.yaw), [0, 0, hd]) : [0, 0, 0];
  const rect: Rect = { x: spot.x + mid[0], z: spot.z + mid[2], hw: (b.max[0] - b.min[0]) / 2, hd, yaw: spot.yaw };
  return { entities, rect, box: unionBox(entities.map((e) => boxOf(e).box)), approx: boxes.some((q) => q.approx) };
}

export const layoutHandlers: Record<string, Handler> = registerHandlers({
  async place(input, ctx, counters) {
    const what = (['ref', 'source', 'library'] as const).filter((k) => input[k] !== undefined);
    if (what.length !== 1) fail('Gib genau eines von ref, source oder library an.');
    const site = siteWithWindows(ctx);
    const zone = input.zone === undefined ? null : byIdOrName(site.zones, input.zone, 'zone');
    if (!zone && input.level === undefined) fail('zone fehlt (oder level mit at als Welt-[x, z]).');
    const level = zone ? levelOf(site, zone) : byIdOrName(site.levels, input.level, 'level');
    if (zone && input.level !== undefined && byIdOrName(site.levels, input.level, 'level').id !== zone.level) fail(`Die Zone „${zone.name}“ liegt im Geschoss ${zone.level}, nicht in „${String(input.level).slice(0, 40)}“.`);

    const gap = input.gap === undefined ? 0 : num(input.gap, 'gap', 0, 20);
    let spot: Spot;
    if (input.wall !== undefined) {
      if (input.at !== undefined) fail('Gib entweder at oder wall an, nicht beides.');
      if (!zone) return fail('wall braucht eine zone.');
      spot = wallSpot(zone, input.wall, input.offset, gap);
    } else {
      if (input.offset !== undefined || input.gap !== undefined) fail('offset und gap wirken nur zusammen mit wall.');
      let p: [number, number];
      if (input.at !== undefined) {
        const at = input.at as unknown[];
        if (!Array.isArray(at) || at.length !== 2) fail('at muss [u, v] sein.');
        p = [num(at[0], 'at[0]', -2 * MAX_C, 2 * MAX_C), num(at[1], 'at[1]', -2 * MAX_C, 2 * MAX_C)];
        if (zone) p = zoneToWorld(zone, p);
      } else p = zone ? roomCenter(zone.polygon) : fail('at fehlt: Welt-[x, z] im Geschoss.');
      if (Math.abs(p[0]) > MAX_C || Math.abs(p[1]) > MAX_C) fail('Der Ort liegt außerhalb der Welt.');
      spot = { x: p[0], z: p[1], yaw: 0, back: false };
    }
    const lift = input.lift === undefined ? 0 : num(input.lift, 'lift', 0, 60);
    const extra = input.rotation_degrees === undefined ? 0 : num(input.rotation_degrees, 'rotation_degrees', -360, 360);

    // Objekte mit Vorderseite nach +z herstellen
    let list: EntitySpec[];
    let name: string;
    if (what[0] === 'ref') {
      const ref = str(input.ref, 'ref', 100);
      if (!isKnownRef(ref)) fail(`Unbekannter ref "${ref.slice(0, 60)}". Gültige refs: ${knownRefs().join(', ')}`);
      list = [baseEntityFor(ref)];
      name = list[0].name ?? ref.replace('EntitySpec.', '');
      if (FRONT_MINUS_Z.has(ref)) list = moveTogether(list, [0, 0, 0], 180, [0, 0, 0]);
    } else if (what[0] === 'source') {
      const { targets, isGroup } = resolveTargets(ctx, input.source);
      name = (isGroup ? targets[0].groupName : targets[0].name) ?? 'Kopie';
      const fromLayout = isGroup && TEMPLATE_GROUP.test(targets[0].group ?? '');
      const group = isGroup ? newEntityId(fromLayout ? LAYOUT_COPY : 'grp') : undefined;
      list = targets.map((e) => {
        const { meta: _meta, group: _group, groupName, ...rest } = structuredClone(e);
        void _meta;
        void _group;
        return { ...rest, id: newEntityId(), ...(group ? { group, groupName } : {}) };
      });
      // Nach +z ausrichten: einzelne Objekte und Möbel aus layout (deren Drehung steckt in jedem flach stehenden Teil).
      // Andere Gruppen haben keine bekannte Vorderseite und behalten ihre Lage.
      const lead = !isGroup || fromLayout ? list.find((e) => Math.abs(frontDirection(e.transform.rot)[1]) < 1e-3) : undefined;
      if (lead) {
        const front = frontDirection(lead.transform.rot);
        list = moveTogether(list, lead.transform.pos, -Math.atan2(front[0], front[2]) * DEG + (FRONT_MINUS_Z.has(lead.ref) ? 180 : 0), lead.transform.pos);
      }
    } else {
      const item = await libraryItem(input.library as string);
      name = item.name;
      list = instantiateItem(item.entities, [0, 0, 0], 0, item.name);
    }
    if (input.scale !== undefined) {
      const raw = typeof input.scale === 'number' ? [input.scale, input.scale, input.scale] : input.scale;
      const s = vec(raw, 'scale', AI_LIMITS.minSize, AI_LIMITS.maxSize);
      if (list.length > 1 && (Math.abs(s[0] - s[1]) > 1e-6 || Math.abs(s[0] - s[2]) > 1e-6)) fail('Gruppen lassen sich nur gleichmäßig skalieren (ein Faktor).');
      list = list.map((e) => ({ ...e, transform: { ...e.transform, pos: list.length > 1 ? (e.transform.pos.map((v) => v * s[0]) as Vec3) : e.transform.pos, scale: e.transform.scale.map((v, k) => v * s[k]) as Vec3 } }));
    }
    if (input.material !== undefined) list = list.map((e) => applyCommon(e, { material: input.material }, e));
    if (input.name !== undefined) {
      name = str(input.name, 'name', 80);
      list = list.map((e) => (e.group ? { ...e, groupName: name } : { ...e, name }));
    }
    if (extra !== 0) list = moveTogether(list, [0, 0, 0], extra, [0, 0, 0]);

    await reserveEntities(ctx, counters, list.length, 'dieses Objekt');
    const done = settle(list, spot, level.floorY + lift);
    for (const e of done.entities) ctx.store.getState().addEntity(e, opts);
    counters.newEntities += done.entities.length;
    const group = done.entities[0].group;
    const warn = zone ? roomWarnings(zone, level, done.rect, done.box) : '';
    return ok(
      `„${name.slice(0, 80)}“ gesetzt${zone ? ` in „${zone.name}“` : ''} (${level.name}, Boden y = ${r2(level.floorY)}), ${group ? `group="${group}"${idsText(done.entities.map((e) => e.id))}` : `id="${done.entities[0].id}"`}. ${sizeText(done.box)}${done.approx ? ' (Maße geschätzt)' : ''}${warn}`,
      `„${name.slice(0, 40)}“ gesetzt${zone ? ` in „${zone.name}“` : ''}${warn ? ' (⚠)' : ''}`,
      true,
    );
  },

  async layout(input, ctx, counters) {
    const site = siteWithWindows(ctx);
    const zone = byIdOrName(site.zones, input.zone, 'zone');
    const level = levelOf(site, zone);
    const template = str(input.template, 'template', 120).trim();
    const seed = input.seed === undefined ? seedOf(zone.id) : int(input.seed, 'seed', 0, 1_000_000);
    if (input.replace !== undefined && typeof input.replace !== 'boolean') fail('replace muss true oder false sein.');
    const options = parseOptions(input.options);
    const { entities, order } = ctx.store.getState();
    const mine = order.filter((id) => entities[id]?.group?.startsWith(layoutPrefix(zone)));
    const old = input.replace === true ? mine : [];
    const kept = mine.length > 0 && old.length === 0 ? ' Hier standen schon Möbel eines früheren layout-Aufrufs; sie blieben stehen (replace: true ersetzt sie).' : '';
    const special = /^(recipe|library)\s*:\s*(.+)$/i.exec(template);

    if (special?.[1].toLowerCase() === 'recipe') {
      if (input.options !== undefined) fail('options wirken nur mit den festen Vorlagen.');
      if (recipeRuns.has(counters)) fail('Ein Rezept, das über layout läuft, darf nicht selbst layout mit recipe: aufrufen.');
      const recipe = getRecipe({ store: ctx.store, bus: ctx.bus }, special[2].trim()) ?? fail(`Kein Rezept „${special[2].slice(0, 40)}“. recipe_list zeigt die vorhandenen.`);
      const { min, max } = polygonBounds(zone.polygon);
      const center = roomCenter(zone.polygon);
      const values: Record<string, number> = { width: r4(max[0] - min[0]), depth: r4(max[1] - min[1]), height: level.height, x: r4(center[0]), z: r4(center[1]), floor_y: level.floorY, seed };
      const args = Object.fromEntries(recipe.params.filter((p) => Object.hasOwn(values, p.name)).map((p) => [p.name, values[p.name]]));
      const missing = recipe.params.filter((p) => p.default === undefined && !(p.name in args)).map((p) => p.name);
      if (missing.length > 0) fail(`Das Rezept braucht Werte, die der Raum nicht liefert: ${missing.join(', ')}. Nimm recipe_run mit eigenen args.`);
      await removeOld(ctx, counters, old, zone);
      const run = getHandler('recipe_run') ?? fail('Rezepte sind nicht verfügbar.');
      const start = new Set(ctx.store.getState().order);
      let out: ToolOutcome;
      recipeRuns.add(counters);
      try {
        out = await run({ recipe: recipe.id, args }, ctx, counters);
      } catch (error) {
        if (!(error instanceof ToolError)) throw error;
        out = { ok: false, content: error.message, summary: `Rezept „${recipe.name}“ fehlgeschlagen`, mutated: false };
      } finally {
        recipeRuns.delete(counters);
      }
      // Schlägt das Rezept beim Ersetzen fehl: angefangene Teile weg, alte Einrichtung zurück.
      if (!out.ok && old.length > 0) {
        for (const id of [...ctx.store.getState().order]) if (!start.has(id)) ctx.store.getState().removeEntity(id, opts);
        for (const id of old) ctx.store.getState().addEntity(entities[id], opts);
      }
      const swapped = old.length === 0 ? '' : out.ok ? ` Vorher ${old.length} alte Teile entfernt.` : ` Die bisherige Einrichtung (${old.length} Teile) ist wiederhergestellt, die angefangenen Teile sind entfernt.`;
      return { ...out, mutated: out.mutated || old.length > 0, content: `Raum „${zone.name}“ mit ${JSON.stringify(args)}: ${out.content}${swapped}${kept}` };
    }

    if (special) {
      if (input.options !== undefined) fail('options wirken nur mit den festen Vorlagen.');
      const item = await libraryItem(special[2]);
      await reserveEntities(ctx, counters, item.entities.length, 'dieser Baustein');
      await removeOld(ctx, counters, old, zone);
      const [x, z] = roomCenter(zone.polygon);
      const done = settle(instantiateItem(item.entities, [0, 0, 0], 0, item.name), { x, z, yaw: 0, back: false }, level.floorY);
      const group = newEntityId(`${layoutPrefix(zone)}bib`);
      const made = done.entities.map((e) => ({ ...e, group, groupName: item.name }));
      for (const e of made) ctx.store.getState().addEntity(e, opts);
      counters.newEntities += made.length;
      return ok(`Baustein „${item.name}“ in der Mitte von „${zone.name}“, group="${group}". ${sizeText(done.box)}${done.approx ? ' (Maße geschätzt)' : ''}${roomWarnings(zone, level, boxRect(done.box), done.box)}${overlapNote(ctx, made)}${kept}`, `„${item.name.slice(0, 40)}“ in „${zone.name}“ gesetzt`, true);
    }

    const name = templateName(template) ?? fail(`Unbekannte Vorlage „${template.slice(0, 40)}“. Möglich: ${TEMPLATE_NAMES.join(', ')}, recipe:<Name>, library:<id oder Name>.`);
    const result = planLayout(name, { polygon: zone.polygon, doors: zone.doors ?? [], windows: zone.windows ?? [], height: level.height, obstacles: obstaclesIn(ctx, zone, level, new Set(old)) }, seed, options);
    if (result.pieces.length === 0) fail(`In „${zone.name}“ passt kein Möbel der Vorlage ${name}. Prüfe Maße, Türen und was schon im Raum steht (check_zone).`);
    const groups = result.pieces.map((p) => pieceEntities(p, zone, level.floorY));
    const made = groups.flat();
    await reserveEntities(ctx, counters, made.length, `die Einrichtung von „${zone.name}“`);
    await removeOld(ctx, counters, old, zone);
    for (const e of made) ctx.store.getState().addEntity(e, opts);
    counters.newEntities += made.length;

    const byName = new Map<string, string[]>();
    result.pieces.forEach((p, i) => byName.set(p.piece.name, [...(byName.get(p.piece.name) ?? []), groups[i][0].group as string]));
    const lines = [...byName].map(([n, ids]) => (ids.length > 2 ? `${ids.length}× ${n} (z. B. ${ids[0]})` : `${n}: ${ids.join(', ')}`));
    const parts = [
      `„${zone.name}“ als ${name} möbliert (seed ${seed}): ${result.pieces.length} Möbel aus ${made.length} Teilen, Türen${zone.windows ? ', Fenster' : ''} und Laufwege frei${result.notes.length > 0 ? `; ${result.notes.join(', ')}` : ''}.${old.length > 0 ? ` Vorher ${old.length} alte Teile entfernt.` : ''}${kept}`,
      lines.join('\n'),
      ...(result.skipped.length > 0 ? [`Passte nicht und fehlt: ${result.skipped.join(', ')}.`] : []),
      ...((zone.doors ?? []).length === 0 ? ['Hinweis: Die Zone hat keine Türen im Bauplan; trage sie ein, sonst kann etwas davor stehen.'] : []),
    ];
    return ok(wrapData(parts.join('\n')) + overlapNote(ctx, made), `„${zone.name}“ möbliert (${result.pieces.length} Möbel)`, true);
  },
});

/** Entfernt die Möbel früherer layout-Aufrufe (zählt als eine Löschaktion mit der üblichen Rückfrage). */
async function removeOld(ctx: ToolContext, counters: RunCounters, ids: string[], zone: SiteZone): Promise<void> {
  if (ids.length === 0) return;
  if (!ctx.autoApprove && !counters.removalsApproved && counters.removals + 1 >= getRunLimits().confirmRemovalsAt) {
    if (!(await ctx.confirm(`Die KI möchte die Einrichtung von „${zone.name}“ (${ids.length} Teile) ersetzen. Erlauben?`))) fail('Nutzer hat abgelehnt');
    counters.removalsApproved = true;
  }
  for (const id of ids) ctx.store.getState().removeEntity(id, opts);
  counters.removals += 1;
}

/** Überschneidungen des Neuen mit Vorhandenem (Möbelabstände untereinander sind keine Spalten, deshalb keine Spaltensuche). */
function overlapNote(ctx: ToolContext, made: EntitySpec[]): string {
  const { entities, order } = ctx.store.getState();
  const found = findOverlaps(entities, order, made.slice(0, 400).map((e) => e.id));
  return found.total > 0 ? `\n${describeOverlaps(entities, found, { maxRows: 5 })}` : '';
}
