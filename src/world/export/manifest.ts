/**
 * Export-Manifest (JSON neben der .glb): was glTF nicht kennt oder verliert – Bauplan, Rolle, Geschoss und Zone je Objekt,
 * Lichter, Wasser, Spiegel, Startpunkte, Skripte und gewollte Durchdringungen. Das Blender-Skript liest es, wenn es daneben liegt.
 * Reine Datenrechnung ohne Szene; `./gltf` wird hier nur als Typ gebraucht (der glTF-Exporter soll nachladbar bleiben).
 */
import { zoneAt, type SiteSpec } from '../../../shared/site';
import { FREEFORM_REF } from '../../../shared/freeform';
import type { EntitySpec, MaterialSpec, Quat, Vec3 } from '../../../shared/types';
import { rotateVec } from '../../ai/core/buildGeometry';
import { INTENDED_KEY, categoryOf, freeformHull, readIntended, type IntendedOverlaps } from '../../ai/core/overlap';
import type { GameContext } from '../../core/context';
import { getTours } from '../../tour/api';
import { ANIMATION_LIMITS, cameraPath } from './animation';
import { getSite } from '../../site/core/api';
import { lightColor } from '../entities/materials';
import { getPrefab } from '../entities/prefabs';
import { babylonToBlenderPos, babylonToBlenderRot, swapScale } from './blenderImport';
import type { ExportResult } from './gltf';

export const MANIFEST_VERSION = 1;

/** Dateiname des Manifests zu einer .glb. */
export const manifestFileName = (glbFile: string): string => glbFile.replace(/\.glb$/, '') + '-manifest.json';

/** Teile dürfen so weit unter dem Fußboden liegen und zählen noch zum Geschoss (Bodenplatte); wie `zoneAt`. */
const BELOW_FLOOR = 0.3;

/**
 * Geschoss (id) zu einer Höhe: im Raum das Geschoss selbst, zwischen Decke und nächstem Fußboden das obere (seine Bodenplatte),
 * über der obersten Decke und unter der untersten Bodenplatte keines.
 */
export function levelAt(site: SiteSpec, y: number): string | undefined {
  const inside = site.levels.find((l) => y >= l.floorY && y < l.floorY + l.height);
  if (inside) return inside.id;
  const above = site.levels.find((l) => l.floorY > y);
  if (!above) return undefined;
  return site.levels[0] !== above || y >= above.floorY - BELOW_FLOOR ? above.id : undefined;
}

/** Geschoss und Zone eines Objekts (ids aus dem Bauplan). Freiformen zählen mit ihrer Mitte, da ihr Ursprung abseits liegen kann. */
export function placeInSite(site: SiteSpec, e: EntitySpec): { level?: string; zone?: string } {
  if (site.levels.length === 0) return {};
  const pos = (e.ref === FREEFORM_REF && freeformHull(e)?.center) || e.transform.pos;
  const level = levelAt(site, pos[1]);
  // Nur Zonen dieses Geschosses: zoneAt lässt etwas Spielraum unter dem Boden, eine Deckenlampe fiele sonst in den Raum darüber.
  const zone = level ? zoneAt({ ...site, zones: site.zones.filter((z) => z.level === level) }, pos) : undefined;
  return { ...(level ? { level } : {}), ...(zone ? { zone: zone.id } : {}) };
}

const round = (n: number) => Math.round(n * 1e5) / 1e5 + 0;
const rounded = (v: readonly number[]) => v.map(round);

/** Lage in beiden Koordinatensystemen (Drehung: Cloudparty [x, y, z, w], Blender [w, x, y, z]). */
function poses(pos: Vec3, rot: Quat, scale: Vec3) {
  return {
    cloudparty: { pos: rounded(pos), rot: rounded(rot), scale: rounded(scale) },
    blender: { pos: rounded(babylonToBlenderPos(pos)), rot: rounded(babylonToBlenderRot(rot)), scale: rounded(swapScale(scale)) },
  };
}

/** Lichtquellen: Vorgaben und Lage des Punktlichts im Baustein (siehe setupPointLight in entities/prefabs.ts). */
const LIGHTS: Record<string, { color: string; range: number; offset: Vec3 }> = {
  'EntitySpec.light': { color: '#fff1c4', range: 16, offset: [0, 0, 0] },
  'EntitySpec.lantern': { color: '#ffd27a', range: 14, offset: [0, 2.2, 0] },
};

/**
 * Leistung (Watt) eines Blender-Punktlichts, das in einem Viertel der Reichweite so hell ist wie in Cloudparty.
 * Cloudparty: Helligkeit 3 · intensity · (1 − d / range) / π (linearer Abfall); Blender: P / (4π² d²) (quadratischer Abfall).
 * Gleichgesetzt bei d = range / 4 ergibt das P = 9π/16 · intensity · range².
 */
export function blenderLightWatts(intensity: number, range: number): number {
  return ((9 * Math.PI) / 16) * Math.max(0, intensity) * range * range;
}

const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

function lightEntry(e: EntitySpec): Record<string, unknown> | null {
  const def = LIGHTS[e.ref];
  if (!def) return null;
  const intensity = num(e.state?.intensity, 1);
  const range = num(e.state?.range, def.range);
  const { pos, rot, scale } = e.transform;
  const offset = rotateVec(rot, [def.offset[0] * scale[0], def.offset[1] * scale[1], def.offset[2] * scale[2]]);
  const at: Vec3 = [pos[0] + offset[0], pos[1] + offset[1], pos[2] + offset[2]];
  const color = lightColor(e.material, def.color);
  const p = poses(at, rot, [1, 1, 1]);
  return {
    enabled: e.ref !== 'EntitySpec.lantern' || e.state?.on !== false,
    color: color.toHexString().toLowerCase(),
    intensity,
    range,
    cloudparty: { pos: p.cloudparty.pos },
    // Farbe wie im Shader von Cloudparty: Die Werte gehen unverändert als lineares Licht ein.
    blender: { pos: p.blender.pos, color: rounded([color.r, color.g, color.b]), watts: Math.round(blenderLightWatts(intensity, range) * 10) / 10 },
  };
}

function materialEntry(m: MaterialSpec | undefined): Record<string, unknown> | undefined {
  const out = Object.fromEntries((['preset', 'color', 'emissive', 'pattern'] as const).flatMap((k) => (m?.[k] ? [[k, m[k]]] : [])));
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Gewollte Durchdringungen, soweit beide Seiten (Objekt- oder Gruppen-ids) dabei sind. */
function intendedFor(raw: unknown, entities: readonly EntitySpec[]): IntendedOverlaps {
  const known = new Set(entities.flatMap((e) => (e.group ? [e.id, e.group] : [e.id])));
  const all = readIntended(raw);
  return { pairs: all.pairs.filter((p) => p.split('|').every((id) => known.has(id))), ids: all.ids.filter((id) => known.has(id)) };
}

export function buildManifest(ctx: Pick<GameContext, 'store'>, result: ExportResult, ids?: readonly string[]): Record<string, unknown> | null {
  const { world, order, entities } = ctx.store.getState();
  const wanted = ids ? new Set(ids) : null;
  const all = order.map((id) => entities[id]).filter((e): e is EntitySpec => !!e && (!wanted || wanted.has(e.id)));
  const notInGlb = new Set(result.skipped.map((s) => s.id));
  const site = getSite(ctx);

  const base = (e: EntitySpec) => ({
    id: e.id,
    ref: e.ref,
    ...(e.name ? { name: e.name } : {}),
    ...(e.group ? { group: e.group, ...(e.groupName ? { groupName: e.groupName } : {}) } : {}),
    ...placeInSite(site, e),
  });
  /** Objekt mit Lage und Parametern (Vorgaben des Bausteins ergänzt), das nicht in der .glb steht. */
  const effect = (e: EntitySpec) => {
    const state = { ...getPrefab(e.ref)?.defaults.state, ...e.state };
    const material = materialEntry(e.material);
    return { ...base(e), ...poses(e.transform.pos, e.transform.rot, e.transform.scale), ...(Object.keys(state).length > 0 ? { state } : {}), ...(material ? { material } : {}) };
  };
  const effects = (...refs: string[]) => all.filter((e) => refs.includes(e.ref)).map(effect);
  const scripted = all.filter((e) => e.script?.source);

  return {
    cloudparty_manifest: MANIFEST_VERSION,
    world: { name: world.metadata.name, ...(world.metadata.id ? { id: world.metadata.id } : {}) },
    glb: result.fileName,
    partial: !!wanted,
    unit: 'm',
    axes: {
      cloudparty: 'linkshändig, y oben, Drehung [x, y, z, w]',
      blender: 'rechtshändig, z oben, Drehung [w, x, y, z]',
      rule: 'Blender = (-x, -z, y)',
    },
    site,
    objects: all
      .filter((e) => !notInGlb.has(e.id))
      .map((e) => {
        const material = materialEntry(e.material);
        return {
          ...base(e),
          role: categoryOf(e),
          ...(material ? { material } : {}),
          ...(e.ref === FREEFORM_REF && typeof e.state?.kind === 'string' ? { freeform: e.state.kind } : {}),
          ...(e.script?.source ? { script: { length: e.script.source.length, enabled: e.script.enabled } } : {}),
        };
      }),
    lights: all.flatMap((e) => {
      const light = lightEntry(e);
      return light ? [{ ...base(e), ...light }] : [];
    }),
    water: effects('EntitySpec.water', 'EntitySpec.waterfall'),
    mirrors: effects('EntitySpec.mirror'),
    spawns: effects('EntitySpec.avatar-spawn'),
    ...(result.animation ? { animation: result.animation } : {}),
    // Kamerafahrten als fertige Bilder; das Blender-Skript legt daraus Kameras an.
    cameras: wanted ? [] : getTours(ctx).flatMap((t) => cameraPath(t, result.animation?.fps ?? ANIMATION_LIMITS.defaultFps) ?? []),
    intended: intendedFor(world.extensions?.[INTENDED_KEY], all),
    scripts: scripted.map((e) => ({ id: e.id, ...(e.name ? { name: e.name } : {}), enabled: e.script!.enabled, length: e.script!.source.length, source: e.script!.source })),
  };
}
