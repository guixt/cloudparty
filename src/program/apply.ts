/**
 * Bauprogramme ausführen und in die Welt übertragen: Vergleich mit dem letzten Lauf, von Hand Geändertes bleibt,
 * alles zusammen ist ein Undo-Schritt.
 */
import { PROGRAMS_EXTENSION_KEY, PROGRAM_LIMITS, hashText, normalizePrograms, objectId, parseObjects, programAuthor, type ProgramSpec } from '../../shared/program';
import { SITE_LIMITS } from '../../shared/site';
import { TOUR_LIMITS } from '../../shared/tour';
import type { EntitySpec, EnvironmentSpec } from '../../shared/types';
import type { EventBus } from '../core/events';
import type { WorldStore } from '../core/store';
import { getSite, saveSite } from '../site/core/api';
import { getTours, saveTours } from '../tour/api';
import { execute } from './execute';
import type { ProgramResult } from './runtime/builder';

export interface ProgramCtx {
  store: WorldStore;
  bus: EventBus;
}
export interface BuildOptions {
  /** Nur rechnen, nichts ändern. */
  dry?: boolean;
  /** Von Hand Geändertes und Gelöschtes ebenfalls neu bauen. */
  overwrite?: boolean;
  /** Setzt die gesammelten Umgebungswerte um (Felder wie beim Werkzeug set_environment). */
  environment?(values: Record<string, unknown>, current: EnvironmentSpec): EnvironmentSpec;
  /** Letzte Prüfung vor dem Bauen; wirft zum Abbrechen. */
  approve?(plan: BuildPlan, result: ProgramResult): Promise<void>;
}
export interface BuildPlan {
  add: EntitySpec[];
  update: EntitySpec[];
  remove: string[];
  /** Unverändert geblieben. */
  same: number;
  /** Von Hand geändert bzw. gelöscht und deshalb in Ruhe gelassen. */
  kept: string[];
  keptDeleted: number;
}
export type BuildReport =
  | { ok: true; spec: ProgramSpec; result: ProgramResult; plan: BuildPlan; warnings: string[] }
  | { ok: false; error: string; log: string[] };

// ---------------------------------------------------------------- Liste

export function getPrograms(ctx: Pick<ProgramCtx, 'store'>): ProgramSpec[] {
  return normalizePrograms(ctx.store.getState().world.extensions?.[PROGRAMS_EXTENSION_KEY]);
}
export function savePrograms(ctx: ProgramCtx, programs: ProgramSpec[], undoable = false, id?: string): void {
  ctx.store.getState().setExtension(PROGRAMS_EXTENSION_KEY, programs.length > 0 ? { version: 1, programs } : undefined, { undoable });
  ctx.bus.emit('program.changed', id ? { id } : {});
}
export function putProgram(ctx: ProgramCtx, spec: ProgramSpec, undoable = false): void {
  const list = getPrograms(ctx);
  const i = list.findIndex((p) => p.id === spec.id);
  savePrograms(ctx, i < 0 ? [...list, spec] : list.map((p, k) => (k === i ? spec : p)), undoable, spec.id);
}
/** Kurze id aus dem Namen („Villa am See“ → „villaamsee“), bei Bedarf mit Nummer. */
export function freeProgramId(programs: readonly ProgramSpec[], name: string): string {
  const base = name.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]/g, '').slice(0, 14) || 'programm';
  for (let n = 1; ; n++) {
    const id = n === 1 ? base : `${base}${n}`;
    if (!programs.some((p) => p.id === id)) return id;
  }
}

// ---------------------------------------------------------------- Vergleich

/** JSON mit sortierten Schlüsseln, ohne Urheber: gleicher Inhalt ergibt gleichen Text. */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (typeof v === 'object' && v !== null) return `{${Object.keys(v).filter((k) => (v as Record<string, unknown>)[k] !== undefined).sort().map((k) => `${k}:${stable((v as Record<string, unknown>)[k])}`).join(',')}}`;
  return JSON.stringify(v) ?? 'null';
}
export function contentHash(e: EntitySpec): string {
  const { meta: _meta, ...rest } = e;
  return hashText(stable(rest));
}
/**
 * Von Hand (oder durch die KI) geändert: anderer Inhalt als beim letzten Lauf UND anderer Urheber. Skripte ändern Objekte,
 * ohne den Urheber zu wechseln; eine offen stehende Tür gilt deshalb nicht als Handarbeit.
 */
function touched(e: EntitySpec, author: string, recorded: string | undefined): boolean {
  return e.meta?.by !== author && contentHash(e) !== recorded;
}

export function planBuild(entities: Record<string, EntitySpec>, spec: ProgramSpec, result: ProgramResult, overwrite: boolean): { plan: BuildPlan; objects: string } {
  const author = programAuthor(spec.id);
  const before = parseObjects(spec.run);
  const alive = [...before.keys()].some((k) => entities[objectId(spec.id, k)]);
  const at = Date.now();
  const plan: BuildPlan = { add: [], update: [], remove: [], same: 0, kept: [], keptDeleted: 0 };
  const record: string[] = [];
  const now = new Set(result.keys);
  result.entities.forEach((e, i) => {
    const key = result.keys[i];
    const hash = contentHash(e);
    const cur = entities[e.id];
    const old = before.get(key);
    if (!cur) {
      if (old !== undefined && alive && !overwrite) {
        plan.keptDeleted++;
        record.push(`${key}:${old}`);
        return;
      }
      plan.add.push({ ...e, meta: { by: author, at } });
    } else if (contentHash(cur) === hash) plan.same++;
    else if (!overwrite && touched(cur, author, old)) {
      plan.kept.push(cur.name ?? cur.id);
      record.push(`${key}:${old ?? 'x'}`);
      return;
    } else plan.update.push({ ...e, meta: { by: author, at } });
    record.push(`${key}:${hash}`);
  });
  for (const [key, old] of before) {
    if (now.has(key)) continue;
    const cur = entities[objectId(spec.id, key)];
    if (!cur) continue;
    if (!overwrite && touched(cur, author, old)) {
      plan.kept.push(cur.name ?? cur.id);
      record.push(`${key}:${old}`);
    } else plan.remove.push(cur.id);
  }
  return { plan, objects: record.join(' ') };
}

// ---------------------------------------------------------------- Bauen

const CHUNK = 300;
const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 0));
const busy = new WeakSet<WorldStore>();

/** Ändert viele Objekte in Stücken, damit die App bedienbar bleibt. Wirft, wenn inzwischen eine andere Welt geladen wurde. */
async function applyInChunks(ctx: ProgramCtx, id: string, plan: Pick<BuildPlan, 'add' | 'update' | 'remove'>, valid: () => boolean): Promise<void> {
  const total = plan.add.length + plan.update.length + plan.remove.length;
  let done = 0;
  for (const kind of ['remove', 'update', 'add'] as const)
    for (let i = 0; i < plan[kind].length; i += CHUNK) {
      if (!valid()) throw new Error('Die Welt wurde während des Bauens gewechselt.');
      const part = plan[kind].slice(i, i + CHUNK);
      ctx.store.getState().applyEntities({ [kind]: part });
      done += part.length;
      ctx.bus.emit('program.progress', { id, text: `${done} von ${total} Objekten` });
      await pause();
    }
}

async function exclusive<T>(ctx: ProgramCtx, id: string, fn: (valid: () => boolean) => Promise<T>): Promise<T | { ok: false; error: string; log: string[] }> {
  if (busy.has(ctx.store)) return { ok: false, error: 'Es läuft schon ein Bauprogramm. Warte, bis es fertig ist.', log: [] };
  busy.add(ctx.store);
  let valid = true;
  const off = ctx.bus.on('world.loaded', () => { valid = false; });
  try {
    return await fn(() => valid);
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error), log: [] };
  } finally {
    off();
    busy.delete(ctx.store);
    ctx.bus.emit('program.progress', { id, text: null });
  }
}

/** Führt ein Programm aus und baut es (neu). Speichert es dabei in der Welt. */
export function buildProgram(ctx: ProgramCtx, draft: ProgramSpec, o: BuildOptions = {}): Promise<BuildReport> {
  return exclusive<BuildReport>(ctx, draft.id, async (valid) => {
    ctx.bus.emit('program.progress', { id: draft.id, text: 'rechnet …' });
    const out = await execute({ program: draft.id, source: draft.source, values: draft.values, seed: draft.seed, pos: draft.pos, rotY: draft.rotY });
    if (!out.ok) return out;
    if (!valid()) return { ok: false, error: 'Die Welt wurde während des Laufs gewechselt.', log: [] };
    const { result } = out;
    const known = new Set(result.params.map((p) => p.name));
    // Der letzte Lauf zählt so, wie er in der Welt steht, nicht wie im Entwurf
    const stored = getPrograms(ctx).find((p) => p.id === draft.id);
    const spec: ProgramSpec = { ...draft, params: result.params, values: Object.fromEntries(Object.entries(draft.values).filter(([k]) => known.has(k))), ...(stored?.run ? { run: stored.run } : {}) };
    if (!stored?.run) delete spec.run;
    const { plan, objects } = planBuild(ctx.store.getState().entities, spec, result, o.overwrite === true);
    const warnings = [...result.warnings];
    if (o.dry) return { ok: true, spec, result, plan, warnings };
    if (!stored && getPrograms(ctx).length >= PROGRAM_LIMITS.programs) return { ok: false, error: `Es gibt schon ${PROGRAM_LIMITS.programs} Programme in dieser Welt. Entferne zuerst eines.`, log: result.log };
    await o.approve?.(plan, result);
    if (!valid()) return { ok: false, error: 'Die Welt wurde inzwischen gewechselt.', log: result.log };

    ctx.bus.emit('history.group.begin', {});
    try {
      const world = hashText(stable([result.environment, result.island]));
      const state = ctx.store.getState();
      if (world !== spec.run?.world || o.overwrite) {
        if (result.island) {
          const cur = state.world.island ?? { radius: 40, depth: 18, seed: 1 };
          state.setIsland({ ...cur, ...result.island }, { undoable: true });
        }
        if (result.environment && o.environment) {
          try {
            state.setEnvironment(o.environment(result.environment, state.world.environment), { undoable: true });
          } catch (error) {
            warnings.push(`environment: ${error instanceof Error ? error.message : 'ungültig'}`);
          }
        }
      }
      await applyInChunks(ctx, spec.id, plan, valid);
      const site = applySite(ctx, spec, result, warnings);
      const tours = applyTours(ctx, spec, result, warnings);
      spec.run = { at: Date.now(), objects, ...(site.length > 0 ? { site } : {}), ...(tours.length > 0 ? { tours } : {}), world };
      putProgram(ctx, spec, true);
    } finally {
      ctx.bus.emit('history.group.end', {});
    }
    return { ok: true, spec, result, plan, warnings };
  });
}

function applySite(ctx: ProgramCtx, spec: ProgramSpec, result: ProgramResult, warnings: string[]): string[] {
  const old = new Set(spec.run?.site ?? []);
  const s = result.site;
  const ids = [...s.levels, ...s.zones, ...s.openings].map((x) => x.id);
  if (old.size + ids.length === 0) return [];
  const site = getSite(ctx);
  const drop = <T extends { id: string }>(list: T[]): T[] => list.filter((x) => !old.has(x.id));
  const next = { ...site, levels: [...drop(site.levels), ...s.levels], zones: [...drop(site.zones), ...s.zones], openings: [...drop(site.openings), ...s.openings] };
  if (next.levels.length > SITE_LIMITS.levels || next.zones.length > SITE_LIMITS.zones) warnings.push('Der Bauplan ist voll; ein Teil der Räume steht nicht darin.');
  const saved = saveSite(ctx, next, true);
  const have = new Set([...saved.levels, ...saved.zones, ...saved.openings].map((x) => x.id));
  return ids.filter((id) => have.has(id));
}
function applyTours(ctx: ProgramCtx, spec: ProgramSpec, result: ProgramResult, warnings: string[]): string[] {
  const old = new Set(spec.run?.tours ?? []);
  if (old.size + result.tours.length === 0) return [];
  const others = getTours(ctx).filter((t) => !old.has(t.id));
  const room = Math.max(0, TOUR_LIMITS.tours - others.length);
  if (result.tours.length > room) warnings.push(`Nur ${room} der ${result.tours.length} Kamerafahrten passen noch in die Welt.`);
  const mine = result.tours.slice(0, room);
  saveTours(ctx, [...others, ...mine], true);
  return mine.map((t) => t.id);
}

export interface RemoveReport {
  removed: number;
  kept: number;
}
/** Entfernt ein Programm und, wenn gewünscht, was es gebaut hat. Von Hand Geändertes bleibt ohne `overwrite` stehen. */
export function removeProgram(ctx: ProgramCtx, id: string, o: { keepObjects?: boolean; overwrite?: boolean } = {}): Promise<RemoveReport | { ok: false; error: string; log: string[] }> {
  return exclusive<RemoveReport>(ctx, id, async (valid) => {
    const list = getPrograms(ctx);
    const spec = list.find((p) => p.id === id);
    if (!spec) throw new Error('Das Programm gibt es nicht mehr.');
    const { entities } = ctx.store.getState();
    const report: RemoveReport = { removed: 0, kept: 0 };
    ctx.bus.emit('history.group.begin', {});
    try {
      if (!o.keepObjects) {
        const mine = [...parseObjects(spec.run)].flatMap(([k, h]) => { const e = entities[objectId(id, k)]; return e ? [{ e, own: o.overwrite === true || !touched(e, programAuthor(id), h) }] : []; });
        const remove = mine.filter((x) => x.own).map((x) => x.e.id);
        report.removed = remove.length;
        report.kept = mine.length - remove.length;
        await applyInChunks(ctx, id, { add: [], update: [], remove }, valid);
        const empty = { site: { levels: [], zones: [], openings: [] }, tours: [] } as unknown as ProgramResult;
        applySite(ctx, spec, empty, []);
        applyTours(ctx, spec, empty, []);
      }
      savePrograms(ctx, getPrograms(ctx).filter((p) => p.id !== id), true, id);
    } finally {
      ctx.bus.emit('history.group.end', {});
    }
    return report;
  });
}
