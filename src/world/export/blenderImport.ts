/**
 * Rückabgleich aus Blender: liest die JSON-Ausgabe von `buildBlenderReturnScript`, rechnet Blender → Babylon
 * (x = −Bx, y = Bz, z = −By), vergleicht mit den Entities und wendet nur echte Änderungen an.
 */
import type { GameContext } from '../../core/context';
import type { EntitySpec, Quat, Vec3 } from '../../../shared/types';

export interface BlenderReturnObject {
  cp_id: string;
  pos: Vec3;
  /** Blender-Reihenfolge [w, x, y, z]. */
  rot: [number, number, number, number];
  scale: Vec3;
  color?: string | null;
}

export interface BlenderChange {
  id: string;
  pos?: Vec3;
  rot?: Quat;
  scale?: Vec3;
  color?: string;
}

export interface BlenderDiff {
  changes: BlenderChange[];
  unknown: string[];
  unchanged: number;
}

export interface BlenderApplyReport extends BlenderDiff {
  applied: number;
}

const EPS_POS = 1e-3;
const EPS_SCALE = 1e-3;
const EPS_ROT = 1e-5; // 1 − |dot|

/** Position Blender → Babylon. */
export function blenderToBabylonPos(b: Vec3): Vec3 {
  return [-b[0], b[2], -b[1]];
}

/** Position Babylon → Blender (Umkehrung). */
export function babylonToBlenderPos(p: Vec3): Vec3 {
  return [-p[0], -p[2], p[1]];
}

function normalizeQuat(q: Quat): Quat {
  const len = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / len, q[1] / len, q[2] / len, q[3] / len];
}

/**
 * Rotation Blender [w,x,y,z] → Babylon [x,y,z,w]. Die Achsentauschmatrix hat Determinante −1 (Händigkeitswechsel):
 * der Vektoranteil des Quaternions wird mit det·M transformiert, also (vx, −vz, vy); w bleibt.
 */
export function blenderToBabylonRot(q: readonly [number, number, number, number]): Quat {
  const [w, x, y, z] = q;
  return normalizeQuat([x, -z, y, w]);
}

/** Rotation Babylon [x,y,z,w] → Blender [w,x,y,z]. */
export function babylonToBlenderRot(q: Quat): [number, number, number, number] {
  const [x, y, z, w] = q;
  return [w, x, z, -y];
}

/** Skalierung (lokale Achsen): Babylon (x, y, z) = Blender (x, z, y). Der Tausch ist eigeninvers. */
export function swapScale(s: Vec3): Vec3 {
  return [s[0], s[2], s[1]];
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isVec = (v: unknown, n: number): v is number[] => Array.isArray(v) && v.length === n && v.every(isNum);

/** Prüft und liest den JSON-Text; wirft bei ungültigem Format eine deutsche Fehlermeldung. */
export function parseBlenderReturn(text: string): BlenderReturnObject[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error('Die Datei ist kein gültiges JSON.');
  }
  const obj = data as { cloudparty_return?: unknown; objects?: unknown } | null;
  if (!obj || obj.cloudparty_return !== 1 || !Array.isArray(obj.objects)) {
    throw new Error('Das ist keine Cloudparty-Rückgabe aus Blender (Rückgabe-Skript ausführen).');
  }
  const out: BlenderReturnObject[] = [];
  for (const raw of obj.objects as Record<string, unknown>[]) {
    if (!raw || typeof raw.cp_id !== 'string' || !isVec(raw.pos, 3) || !isVec(raw.rot, 4) || !isVec(raw.scale, 3)) continue;
    const color = typeof raw.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.color) ? raw.color.toLowerCase() : null;
    out.push({ cp_id: raw.cp_id, pos: raw.pos as Vec3, rot: raw.rot as [number, number, number, number], scale: raw.scale as Vec3, color });
  }
  return out;
}

const close = (a: readonly number[], b: readonly number[], eps: number) => a.every((v, i) => Math.abs(v - b[i]!) <= eps);

/** Vergleicht die Rückgabe mit den Entities; nur echte Abweichungen werden Änderungen. */
export function diffBlenderReturn(entities: Readonly<Record<string, EntitySpec>>, items: readonly BlenderReturnObject[]): BlenderDiff {
  const changes: BlenderChange[] = [];
  const unknown: string[] = [];
  let unchanged = 0;
  const seen = new Set<string>();
  for (const item of items) {
    const entity = entities[item.cp_id];
    if (!entity) {
      if (!unknown.includes(item.cp_id)) unknown.push(item.cp_id);
      continue;
    }
    if (seen.has(item.cp_id)) continue;
    seen.add(item.cp_id);
    const change: BlenderChange = { id: item.cp_id };
    const pos = blenderToBabylonPos(item.pos);
    if (!close(pos, entity.transform.pos, EPS_POS)) change.pos = pos;
    const rot = blenderToBabylonRot(item.rot);
    const q = entity.transform.rot;
    const dot = Math.abs(rot[0] * q[0] + rot[1] * q[1] + rot[2] * q[2] + rot[3] * q[3]);
    if (1 - dot > EPS_ROT) change.rot = rot;
    const scale = swapScale(item.scale);
    if (!close(scale, entity.transform.scale, EPS_SCALE)) change.scale = scale;
    // Farbe nur bei Objekten mit eigener Grundfarbe (Voreinstellungen liefern in Blender abgeleitete Werte).
    const current = entity.material?.color?.toLowerCase();
    if (item.color && current && item.color !== current) change.color = item.color;
    if (change.pos || change.rot || change.scale || change.color) changes.push(change);
    else unchanged++;
  }
  return { changes, unknown, unchanged };
}

/** Wendet die Änderungen als ein Undo-Schritt an; ohne Baurecht wird nichts verändert (Fehler). */
export function applyBlenderReturn(ctx: GameContext, text: string): BlenderApplyReport {
  const state = ctx.store.getState();
  if (!state.canBuild) throw new Error('Keine Baurechte: Änderungen aus Blender können nicht übernommen werden.');
  const diff = diffBlenderReturn(state.entities, parseBlenderReturn(text));
  if (diff.changes.length > 0) {
    ctx.bus.emit('history.group.begin', {});
    try {
      for (const c of diff.changes) {
        const prev = ctx.store.getState().entities[c.id];
        if (!prev) continue;
        const patch: Partial<EntitySpec> = {
          transform: { pos: c.pos ?? prev.transform.pos, rot: c.rot ?? prev.transform.rot, scale: c.scale ?? prev.transform.scale },
        };
        if (c.color) patch.material = { ...prev.material, color: c.color };
        ctx.store.getState().updateEntity(c.id, patch);
      }
    } finally {
      ctx.bus.emit('history.group.end', {});
    }
  }
  return { ...diff, applied: diff.changes.length };
}

/** Bericht als kurzer deutscher Text. */
export function describeBlenderReport(r: BlenderApplyReport): string {
  const parts = [`${r.applied} Objekte geändert`, `${r.unchanged} unverändert`];
  if (r.unknown.length > 0) parts.push(`${r.unknown.length} unbekannte ids ignoriert (${r.unknown.slice(0, 5).join(', ')}${r.unknown.length > 5 ? ', …' : ''})`);
  return parts.join(', ') + '.';
}
