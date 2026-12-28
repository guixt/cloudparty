/** Weltzusammenfassung für get_world. Alles Weltmaterial gilt als Daten und wird abgegrenzt. */
import { FREEFORM_REF, freeformBounds } from '../../../shared/freeform';
import { AI_LIMITS } from '../../../shared/aiTools';
import { DEFAULT_ISLAND, type EntitySpec, type Vec3 } from '../../../shared/types';
import type { WorldState } from '../../core/store';
import { PREFABS } from '../../world/entities/prefabs';
import { extraCatalog } from './refs';
import { quatToEuler } from '../../scripting/runtime/commands';
import { graphToCompact } from '../../../shared/graphCompact';
import { describeFront, frontDirection, hasFront } from '../../../shared/front';

/** get_world zeigt den Graphen in Kompaktform (höchstens für diese Anzahl Objekte, je höchstens MAX_GRAPH_CHARS Zeichen). */
export const MAX_GRAPH_OBJECTS = 20;
export const MAX_GRAPH_CHARS = 3000;

export const MAX_SUMMARY_ENTITIES = 150;
export const DATA_OPEN = '<welt_daten>';
export const DATA_CLOSE = '</welt_daten>';

/** Umschließt Text mit der Daten-Abgrenzung; ein eingeschleustes Schlusszeichen wird entschärft. */
export function wrapData(text: string): string {
  return `${DATA_OPEN}\n${text.split(DATA_CLOSE).join('<\\/welt_daten>').split(DATA_OPEN).join('<welt_daten\\>')}\n${DATA_CLOSE}`;
}

const r = (n: number) => Math.round(n * 100) / 100;
const r3 = (v: Vec3): Vec3 => [r(v[0]), r(v[1]), r(v[2])];

export function entitySummary(e: EntitySpec, includeGraph = false) {
  const out: Record<string, unknown> = {
    id: e.id,
    name: e.name ?? '',
    ref: e.ref,
    position: r3(e.transform.pos),
    drehung_grad: r3(quatToEuler(e.transform.rot)),
    skalierung: r3(e.transform.scale),
  };
  if (hasFront(e.ref)) {
    const dir = frontDirection(e.transform.rot);
    out.vorderseite = describeFront(dir);
    // Schaut die Vorderseite zur Inselmitte (0, 0)? Hilfreich, um Tafeln zum Betrachter auszurichten.
    const toCenter = [-e.transform.pos[0], -e.transform.pos[2]];
    const len = Math.hypot(toCenter[0], toCenter[1]);
    if (len > 0.5) out.vorderseite_zur_inselmitte = (dir[0] * toCenter[0] + dir[2] * toCenter[1]) / len > 0.3;
  }
  if (e.material?.color) out.farbe = e.material.color;
  if (e.material?.preset) out.material_preset = e.material.preset;
  if (e.material?.pattern && e.material.pattern !== 'none') out.muster = e.material.pattern;
  if (e.material?.mirror) out.spiegel = true;
  if (e.material?.textureUrl) out.textur = true;
  const mat = e.material;
  if (mat) {
    const extra: Record<string, unknown> = {};
    if (mat.metallic !== undefined) extra.metallic = mat.metallic;
    if (mat.roughness !== undefined) extra.roughness = mat.roughness;
    if (mat.alpha !== undefined && mat.alpha !== 1) extra.alpha = mat.alpha;
    if (mat.emissive) extra.emissive = mat.emissive;
    if (mat.emissiveIntensity !== undefined) extra.emissiveIntensity = mat.emissiveIntensity;
    if (mat.uvScale !== undefined) extra.uvScale = mat.uvScale;
    if (mat.reflect !== undefined) extra.reflect = mat.reflect;
    if (mat.clearcoat !== undefined) extra.clearcoat = mat.clearcoat;
    if (mat.glass !== undefined) extra.glass = mat.glass;
    if (Object.keys(extra).length > 0) out.material_werte = extra;
  }
  if (e.physics && e.physics.mode !== 'none') out.physik = e.physics.mode;
  if (e.script) out.skript = e.script.enabled ? 'ja' : 'aus';
  if (e.group) {
    out.gruppe = e.group;
    if (e.groupName) out.gruppenname = e.groupName;
  }
  if (e.graph) {
    out.hat_graph = true;
    if (includeGraph) {
      try {
        const json = JSON.stringify(graphToCompact(e.graph));
        out.graph_kompakt = json.length <= MAX_GRAPH_CHARS ? JSON.parse(json) : `(zu groß: ${e.graph.nodes.length} Knoten)`;
      } catch {
        /* nicht lesbar */
      }
    }
  }
  if (e.media) {
    const m = e.media;
    out.medien = m.kind;
    const d: Record<string, unknown> = {};
    if (m.kind === 'slides') {
      d.folien = m.urls?.length ?? 0;
      d.aktuelle_folie = m.slide ?? 0;
    } else if (m.kind === 'text') {
      if (m.text) d.text = m.text.slice(0, 80);
    } else if (m.url) {
      d[m.kind === 'image' ? 'bild_gesetzt' : 'adresse_gesetzt'] = true;
    }
    if (Object.keys(d).length > 0) out.medien_details = d;
  }
  if (e.particles?.enabled) out.partikel = e.particles.preset;
  if (e.state && Object.keys(e.state).length > 0) out.zustand = shortState(e.state);
  if (e.meta?.by) out.von = e.meta.by;
  return out;
}

/** Hochgeladene Dateien (data:-URLs) sind sehr lang und sagen der KI nichts. */
function shortState(state: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(state).map(([k, v]) => [k, typeof v === 'string' && v.startsWith('data:') ? '(hochgeladene Datei)' : v]));
}

export function prefabCatalog() {
  return [
    ...PREFABS.map((p) => ({
      ref: p.ref,
      bezeichnung: p.label,
      kategorie: p.category,
      standard_skalierung: p.defaults.transform?.scale ?? [1, 1, 1],
      ursprung: (p.groundOffset ?? 0) > 0 ? 'Mitte' : 'Boden',
      ...(hasFront(p.ref) ? { vorderseite: 'lokale +Z-Richtung (Rückseite leer); mit face_toward ausrichten' } : {}),
    })),
    // Bausteine des Bauen-Menüs ohne Prefab-Registrierung, z. B. die Medien-Tafeln.
    ...extraCatalog(),
  ];
}

/** Gruppen ab dieser Mitgliederzahl erscheinen in get_world als eine Zeile (spart bei Steinbauten sehr viele Tokens). */
export const COLLAPSE_GROUP_AT = 3;

/** Freiformen: echte lokale Hülle aus den Parametern, mit Skalierung, Drehung und Lage in die Welt gerechnet. */
function freeformWorldBox(e: EntitySpec): { min: Vec3; max: Vec3 } | null {
  if (e.ref !== FREEFORM_REF || !e.state) return null;
  let local: { min: Vec3; max: Vec3 };
  try {
    local = freeformBounds(e.state as never);
  } catch {
    return null;
  }
  const { pos, rot, scale } = e.transform;
  const [qx, qy, qz, qw] = rot;
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (let k = 0; k < 8; k++) {
    const v: Vec3 = [(k & 1 ? local.max[0] : local.min[0]) * scale[0], (k & 2 ? local.max[1] : local.min[1]) * scale[1], (k & 4 ? local.max[2] : local.min[2]) * scale[2]];
    // v' = v + 2w(q×v) + 2 q×(q×v)
    const cx = qy * v[2] - qz * v[1], cy = qz * v[0] - qx * v[2], cz = qx * v[1] - qy * v[0];
    const dx = qy * cz - qz * cy, dy = qz * cx - qx * cz, dz = qx * cy - qy * cx;
    const w: Vec3 = [v[0] + 2 * (qw * cx + dx) + pos[0], v[1] + 2 * (qw * cy + dy) + pos[1], v[2] + 2 * (qw * cz + dz) + pos[2]];
    for (let i = 0; i < 3; i++) {
      min[i] = Math.min(min[i], w[i]);
      max[i] = Math.max(max[i], w[i]);
    }
  }
  return { min, max };
}

/** Grober Rahmen aus Position ± halbe Skalierung (Näherung, ohne Drehung); Freiformen mit ihrer echten Hülle. */
function roughBounds(members: EntitySpec[]): { min: Vec3; max: Vec3 } {
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const e of members) {
    const ff = freeformWorldBox(e);
    if (ff) {
      for (let i = 0; i < 3; i++) {
        min[i] = Math.min(min[i], ff.min[i]);
        max[i] = Math.max(max[i], ff.max[i]);
      }
      continue;
    }
    for (let i = 0; i < 3; i++) {
      const half = Math.max(e.transform.scale[i], 0.1) / 2;
      min[i] = Math.min(min[i], e.transform.pos[i] - half);
      max[i] = Math.max(max[i], e.transform.pos[i] + half);
    }
  }
  return { min: r3(min), max: r3(max) };
}

export function groupSummary(id: string, members: EntitySpec[]) {
  const refs = [...new Set(members.map((m) => m.ref.replace(/^EntitySpec\./, '')))].slice(0, 6);
  const colors = [...new Set(members.map((m) => m.material?.color).filter((c): c is string => !!c))].slice(0, 4);
  return { gruppe: id, gruppenname: members[0].groupName ?? '', anzahl: members.length, typen: refs, farben: colors, ...roughBounds(members), naeherung: true };
}

/** Räumlicher Filter für get_world: Achsenquader, Höhenbereich und/oder Kreis (x/z) um einen Mittelpunkt. */
export interface SpatialFilter {
  bbox?: { min: Vec3; max: Vec3 };
  yRange?: [number, number];
  center?: Vec3;
  radius?: number;
}

export interface WorldSummaryOptions {
  group?: string;
  nameContains?: string;
  spatial?: SpatialFilter;
  /** Höchstens so viele Zeilen (Paging). */
  limit?: number;
  /** Fortsetzung: Zeilenversatz aus `naechster_cursor` des vorigen Ergebnisses. */
  cursor?: string;
  /** true = nur Zähler je Gruppe und ref plus Gesamtmaße, keine Einzelzeilen. */
  summaryOnly?: boolean;
}

/** Liegt ein grober Rahmen (min/max) im räumlichen Filter? Bereiche gelten als getroffen, sobald sie sich schneiden. */
export function boundsMatch(min: Vec3, max: Vec3, f: SpatialFilter): boolean {
  if (f.bbox) {
    for (let i = 0; i < 3; i++) if (max[i] < f.bbox.min[i] || min[i] > f.bbox.max[i]) return false;
  }
  if (f.yRange && (max[1] < f.yRange[0] || min[1] > f.yRange[1])) return false;
  if (f.radius !== undefined) {
    const c = f.center ?? [0, 0, 0];
    // Abstand des Kreismittelpunkts zum Rahmen in der x/z-Ebene
    const dx = Math.max(min[0] - c[0], 0, c[0] - max[0]);
    const dz = Math.max(min[2] - c[2], 0, c[2] - max[2]);
    if (Math.hypot(dx, dz) > f.radius) return false;
  }
  return true;
}

const hasSpatial = (f?: SpatialFilter) => !!f && (f.bbox !== undefined || f.yRange !== undefined || f.radius !== undefined);

/** Zähler je Gruppe und ref plus Gesamtrahmen (für get_world mit summary: true). */
function countSummary(entities: EntitySpec[]) {
  const perRef: Record<string, number> = {};
  const perGroup = new Map<string, { gruppenname: string; anzahl: number }>();
  let loose = 0;
  for (const e of entities) {
    const ref = e.ref.replace(/^EntitySpec\./, '');
    perRef[ref] = (perRef[ref] ?? 0) + 1;
    if (e.group) {
      const g = perGroup.get(e.group) ?? { gruppenname: e.groupName ?? '', anzahl: 0 };
      g.anzahl += 1;
      perGroup.set(e.group, g);
    } else loose += 1;
  }
  return {
    anzahl: entities.length,
    ...(entities.length > 0 ? { rahmen: roughBounds(entities), naeherung: true } : {}),
    lose_objekte: loose,
    je_ref: perRef,
    gruppen: [...perGroup.entries()].map(([gruppe, g]) => ({ gruppe, ...g })),
  };
}

export function buildWorldSummary(state: WorldState, avatar: { position: Vec3; yaw: number } | null, opts: WorldSummaryOptions = {}) {
  const island = state.world.island ?? DEFAULT_ISLAND;
  const spatial = hasSpatial(opts.spatial) ? opts.spatial : undefined;
  const everything = state.order.map((id) => state.entities[id]).filter(Boolean);
  const inArea = (e: EntitySpec) => {
    if (!spatial) return true;
    const b = roughBounds([e]);
    return boundsMatch(b.min, b.max, spatial);
  };
  const all = spatial ? everything.filter(inArea) : everything;
  const env = state.world.environment;
  let graphCount = 0;
  const paged = opts.limit !== undefined || opts.cursor !== undefined;
  const offset = opts.cursor !== undefined ? Math.max(0, Number.parseInt(opts.cursor, 10) || 0) : 0;
  const pageSize = Math.min(Math.max(1, Math.floor(opts.limit ?? MAX_SUMMARY_ENTITIES)), MAX_SUMMARY_ENTITIES);
  const filtered = !!(opts.group || opts.nameContains || spatial || paged || opts.summaryOnly);

  if (opts.summaryOnly) {
    const needle = opts.nameContains?.toLowerCase();
    let pool = needle ? all.filter((e) => `${e.name ?? ''} ${e.groupName ?? ''}`.toLowerCase().includes(needle)) : all;
    if (opts.group) {
      const g = opts.group.trim().toLowerCase();
      pool = pool.filter((e) => e.group === opts.group || (e.group && (e.groupName ?? '').trim().toLowerCase() === g));
    }
    return { welt: state.world.metadata.name, anzahl_objekte: everything.length, zusammenfassung: countSummary(pool) };
  }

  // Zeilen: lose Objekte einzeln, große Gruppen als eine Zeile (an der Stelle ihres ersten Mitglieds).
  const byGroup = new Map<string, EntitySpec[]>();
  for (const e of everything) if (e.group) byGroup.set(e.group, [...(byGroup.get(e.group) ?? []), e]);
  let rows: Record<string, unknown>[];
  let hint: string | undefined;
  let nextCursor: string | undefined;
  const page = (list: Record<string, unknown>[]) => {
    const out = list.slice(offset, offset + pageSize);
    if (offset + out.length < list.length) nextCursor = String(offset + out.length);
    return out;
  };
  if (opts.group) {
    let members = byGroup.get(opts.group) ?? [];
    if (members.length === 0) {
      // Gruppenname (eindeutig) statt Gruppen-id
      const needle = opts.group.trim().toLowerCase();
      const named = everything.filter((e) => e.group && (e.groupName ?? '').trim().toLowerCase() === needle);
      if (new Set(named.map((e) => e.group)).size === 1) members = named;
    }
    const known = members.length > 0;
    if (spatial) members = members.filter(inArea);
    const list = members.map((e) => entitySummary(e, false));
    rows = paged ? page(list) : list.slice(0, MAX_SUMMARY_ENTITIES);
    if (!known) hint = `Keine Gruppe „${opts.group.slice(0, 40)}“.`;
    else if (!paged && list.length > rows.length) {
      hint = `Nur die ersten ${rows.length} von ${list.length} Mitgliedern gezeigt (weiter mit cursor "${rows.length}").`;
      nextCursor = String(rows.length);
    }
  } else {
    const needle = opts.nameContains?.toLowerCase();
    const seen = new Set<string>();
    const all2: Record<string, unknown>[] = [];
    for (const e of all) {
      if (e.group && (byGroup.get(e.group)?.length ?? 0) >= COLLAPSE_GROUP_AT) {
        if (seen.has(e.group)) continue;
        seen.add(e.group);
        const members = byGroup.get(e.group) ?? [];
        if (needle && !members.some((m) => `${m.name ?? ''} ${m.groupName ?? ''}`.toLowerCase().includes(needle))) continue;
        all2.push(groupSummary(e.group, members));
      } else {
        if (needle && !`${e.name ?? ''} ${e.groupName ?? ''}`.toLowerCase().includes(needle)) continue;
        all2.push(entitySummary(e, (graphCount += e.graph ? 1 : 0) <= MAX_GRAPH_OBJECTS));
      }
    }
    if (paged) {
      rows = page(all2);
    } else {
      // Bei Überlauf bleiben die neuesten Zeilen (dort wird gerade gebaut).
      rows = all2.length > MAX_SUMMARY_ENTITIES ? all2.slice(-MAX_SUMMARY_ENTITIES) : all2;
    }
    if (!paged && all2.length > rows.length) hint = `Nur die letzten ${rows.length} von ${all2.length} Zeilen gezeigt (ältere weggelassen; filtere mit name_contains, bbox, y_range oder radius, blättere mit limit/cursor ab cursor "0" oder nutze summary: true).`;
    else if (!filtered && byGroup.size > 0) hint = 'Gruppen mit mindestens 3 Teilen stehen als eine Zeile (Maße nur grob). Die Gruppen-id gilt für get_bounds, clone_group, use_texture, remove_entity und update_entity; get_world mit group=<id> listet die Mitglieder.';
  }
  if (filtered) {
    // Gefilterte Abfrage: ohne Katalog, Umgebung und Grenzen (spart Tokens und Cache-Schreiben).
    return {
      welt: state.world.metadata.name,
      anzahl_objekte: everything.length,
      ...(spatial ? { im_bereich: all.length } : {}),
      ...(hint ? { hinweis: hint } : {}),
      objekte: rows,
      ...(nextCursor !== undefined ? { naechster_cursor: nextCursor } : {}),
    };
  }
  return {
    welt: state.world.metadata.name,
    insel: { radius: island.radius, tiefe: island.depth, oberseite_y: 0 },
    umgebung: {
      himmel: env.sky,
      licht: { intensitaet: env.light.intensity, temperatur_k: env.light.temperatureK, richtung: env.light.direction },
    },
    avatar: avatar ? { position: r3(avatar.position), blickrichtung_yaw_grad: r(((avatar.yaw * 180) / Math.PI) % 360) } : null,
    anzahl_objekte: all.length,
    ...(hint ? { hinweis: hint } : {}),
    objekte: rows,
    ...(nextCursor !== undefined ? { naechster_cursor: nextCursor } : {}),
    katalog: prefabCatalog(),
    grenzen: { max_koordinate: AI_LIMITS.maxCoordinate, min_groesse: AI_LIMITS.minSize, max_groesse: AI_LIMITS.maxSize },
  };
}
