/**
 * KI-Handler: batch – mehrere Werkzeugaufrufe als eine Transaktion. Schema: shared/aiTools/batch.ts.
 * Die Schritte laufen über executeTool (gleiche Prüfungen und Limits) mit quiet; die gebündelte Prüfung auf Überschneidungen,
 * Spalten und Lage unter dem Boden hängt executeTool EINMAL an das Gesamtergebnis an (batch ist „mutates“).
 * Rückbau bei atomic: Schnappschuss von Entities, Reihenfolge, Umgebung und Extensions vorher, danach Zurücksetzen nur über
 * Store-Aktionen (kein history.undo, weil der ganze Auftrag eine gemeinsame Undo-Gruppe hat).
 */
import { BATCH_MAX_OPS, getToolDefinition, isForbiddenBatchTool } from '../../../shared/aiTools';
import type { EntitySpec } from '../../../shared/types';
import type { WorldState } from '../../core/store';
import { executeTool, fail, isObj, opts, str, type Handler, type RunCounters, type ToolContext, type ToolOutcome } from './tools';
import { registerHandlers } from './registry';
import { getRunLimits } from './runLimits';
import { wrapData } from './summary';

const PLACEHOLDER = /\$(\d{1,2})\.(id|group)\b/g;
const WHOLE = /^\$(\d{1,2})\.(id|group)$/;
const LINE_MAX = 160;

/** Ergebnis eines Schritts für die Platzhalter. */
export interface StepRef {
  id?: string;
  group?: string;
}

/** Erste id und Gruppen-id aus einem Werkzeugergebnis; ersatzweise die erste in diesem Schritt neu entstandene Entity. */
export function refsOf(content: string, newIds: string[]): StepRef {
  const id = /\bid="([^"]{1,80})"/.exec(content)?.[1] ?? /\bids?: ([A-Za-z0-9_.:-]{1,80})/.exec(content)?.[1] ?? newIds[0];
  const group = /\bgroup="([^"]{1,80})"/.exec(content)?.[1];
  return { ...(id ? { id } : {}), ...(group ? { group } : {}) };
}

/** Setzt $N.id / $N.group ein (N ab 1, nur frühere Schritte). Wirft bei unbekannten oder fehlenden Werten. */
export function fillPlaceholders(value: unknown, refs: (StepRef | null)[], step: number): unknown {
  const lookup = (n: string, key: 'id' | 'group'): string => {
    const i = Number(n);
    if (i < 1 || i >= step) fail(`$${n}.${key}: nur frühere Schritte (1 bis ${step - 1}) sind erlaubt.`);
    const ref = refs[i - 1];
    if (!ref) return fail(`$${n}.${key}: Schritt ${i} ist fehlgeschlagen.`);
    const v = ref[key];
    if (!v) return fail(`$${n}.${key}: Schritt ${i} hat keine ${key === 'id' ? 'id' : 'Gruppen-id'} geliefert.`);
    return v;
  };
  if (typeof value === 'string') {
    const whole = WHOLE.exec(value);
    if (whole) return lookup(whole[1], whole[2] as 'id' | 'group');
    return value.replace(PLACEHOLDER, (_m, n: string, key: 'id' | 'group') => lookup(n, key));
  }
  if (Array.isArray(value)) return value.map((v) => fillPlaceholders(v, refs, step));
  if (isObj(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fillPlaceholders(v, refs, step)]));
  return value;
}

interface Snapshot {
  entities: Record<string, EntitySpec>;
  order: string[];
  environment: WorldState['world']['environment'];
  extensions: Record<string, unknown>;
  newEntities: number;
}

function snapshot(state: WorldState, counters: RunCounters): Snapshot {
  return { entities: state.entities, order: state.order, environment: state.world.environment, extensions: { ...(state.world.extensions ?? {}) }, newEntities: counters.newEntities };
}

/** Setzt die Welt über Store-Aktionen auf den Schnappschuss zurück (Entities, Reihenfolge, Umgebung, Extensions). */
export function restoreSnapshot(ctx: ToolContext, snap: Snapshot): void {
  const store = ctx.store;
  const back = { ...opts, stamp: false }; // der alte Stand kommt samt altem Urheber zurück
  // 1. Neue Objekte entfernen.
  for (const id of [...store.getState().order]) if (!snap.entities[id]) store.getState().removeEntity(id, opts);
  // 2. Geänderte Objekte zurücksetzen, entfernte wieder anlegen (zunächst hinten angehängt).
  for (const id of snap.order) {
    const prev = snap.entities[id];
    const now = store.getState().entities[id];
    if (!now) store.getState().addEntity(prev, back);
    else if (now !== prev) {
      // updateEntity führt flach zusammen: Felder, die es vorher nicht gab, mit undefined löschen.
      const patch: Record<string, unknown> = { ...prev };
      for (const key of Object.keys(now)) if (!(key in prev)) patch[key] = undefined;
      store.getState().updateEntity(id, patch as Partial<EntitySpec>, back);
    }
  }
  // 3. Reihenfolge: ab der ersten Abweichung die Objekte entfernen und in alter Reihenfolge neu anlegen.
  const order = store.getState().order;
  let first = 0;
  while (first < snap.order.length && order[first] === snap.order[first]) first++;
  if (first < snap.order.length) {
    const tail = snap.order.slice(first).map((id) => store.getState().entities[id]).filter(Boolean);
    for (const e of tail) store.getState().removeEntity(e.id, opts);
    for (const e of tail) store.getState().addEntity(e, back);
  }
  // 4. Umgebung und Welt-Erweiterungen (Gruppen, Skripte, Graphen …).
  const world = store.getState().world;
  if (world.environment !== snap.environment) store.getState().setEnvironment(snap.environment, opts);
  const ext = world.extensions ?? {};
  for (const key of new Set([...Object.keys(ext), ...Object.keys(snap.extensions)])) {
    if (ext[key] !== snap.extensions[key]) store.getState().setExtension(key, snap.extensions[key]);
  }
}

const clip = (s: string) => {
  const line = s.replace(/\s+/g, ' ').trim();
  return line.length > LINE_MAX ? `${line.slice(0, LINE_MAX - 1)}…` : line;
};

export const batchHandlers: Record<string, Handler> = registerHandlers({
  async batch(input, ctx, counters): Promise<ToolOutcome> {
    if (!Array.isArray(input.ops)) fail('ops muss eine Liste {tool, input} sein.');
    const rawOps = input.ops as unknown[];
    if (rawOps.length === 0) fail('ops ist leer.');
    if (rawOps.length > BATCH_MAX_OPS) fail(`Höchstens ${BATCH_MAX_OPS} Schritte pro batch (angegeben: ${rawOps.length}). Teile auf mehrere batch-Aufrufe auf.`);
    if (input.atomic !== undefined && typeof input.atomic !== 'boolean') fail('atomic muss true oder false sein.');
    const atomic = input.atomic !== false;
    // Alles vorab prüfen, damit ein falscher Name nicht erst nach halber Arbeit auffällt.
    const ops = rawOps.map((raw, i) => {
      if (!isObj(raw)) return fail(`Schritt ${i + 1}: muss ein Objekt {tool, input} sein.`);
      const tool = str(raw.tool, `Schritt ${i + 1}: tool`, 60);
      if (isForbiddenBatchTool(tool)) fail(`Schritt ${i + 1}: ${tool} ist in batch nicht erlaubt (batch, recipe_*, ask_user, plan_*, note_*, tool_wish, program_*).`);
      const def = getToolDefinition(tool);
      if (!def) return fail(`Schritt ${i + 1}: unbekanntes Werkzeug "${tool}".`);
      if (raw.input !== undefined && !isObj(raw.input)) fail(`Schritt ${i + 1}: input muss ein Objekt sein.`);
      return { tool, input: (raw.input ?? {}) as Record<string, unknown>, mutates: def.mutates };
    });

    const snap = snapshot(ctx.store.getState(), counters);
    const signal = (ctx as { signal?: AbortSignal }).signal;
    const limits = getRunLimits();
    const refs: (StepRef | null)[] = [];
    const lines: string[] = [];
    let mutated = false;
    let failures = 0;

    for (let i = 0; i < ops.length; i++) {
      const op = ops[i];
      const label = `${i + 1}. ${op.tool}`;
      let outcome: ToolOutcome;
      let newIds: string[] = [];
      if (signal?.aborted) outcome = { ok: false, content: 'abgebrochen.', summary: 'abgebrochen', mutated: false };
      else if (counters.toolCalls >= limits.maxToolCalls) outcome = { ok: false, content: `Limit erreicht (höchstens ${limits.maxToolCalls} Werkzeugaufrufe pro Auftrag).`, summary: 'Limit', mutated: false };
      else {
        counters.toolCalls += 1;
        let stepInput: unknown;
        try {
          stepInput = fillPlaceholders(op.input, refs, i + 1);
        } catch (e) {
          stepInput = undefined;
          outcome = { ok: false, content: (e as Error).message, summary: '', mutated: false };
        }
        if (stepInput !== undefined) {
          const before = new Set(ctx.store.getState().order);
          outcome = await executeTool(op.tool, op.mutates ? { ...(stepInput as object), quiet: true } : stepInput, ctx, counters);
          newIds = ctx.store.getState().order.filter((id) => !before.has(id));
        }
      }
      outcome = outcome!;
      mutated = mutated || outcome.mutated;
      if (!outcome.ok) {
        failures++;
        refs.push(null);
        if (atomic) {
          restoreSnapshot(ctx, snap);
          counters.newEntities = snap.newEntities;
          const msg = `Schritt ${label} fehlgeschlagen: ${clip(outcome.content)}`;
          return {
            ok: false,
            content: `${msg}\nbatch (atomar) zurückgenommen: ${i} vorherige${i === 1 ? 'r Schritt' : ' Schritte'} rückgängig gemacht, die Welt ist wie vorher. Korrigiere den Schritt und rufe batch erneut auf.`,
            summary: `batch bei Schritt ${i + 1} gescheitert, zurückgenommen`,
            // Bewusst wie die Schritte: Hin- und Rückbau liefen über Store-Aktionen (Netz, Undo-Gruppe), die Welt wurde also verändert.
            mutated,
          };
        }
        lines.push(`${label}: FEHLER ${clip(outcome.content)}`);
        continue;
      }
      const ref = refsOf(outcome.content, newIds);
      refs.push(ref);
      lines.push(`${label}: ${clip(outcome.summary)}${ref.id ? ` [id=${ref.id}]` : ''}${ref.group ? ` [group=${ref.group}]` : ''}`);
    }
    const done = ops.length - failures;
    const head = failures === 0 ? `batch ausgeführt (${ops.length} Schritte).` : `batch (nicht atomar): ${done} von ${ops.length} Schritten ausgeführt, ${failures} fehlgeschlagen.`;
    const summary = failures === 0 ? `batch: ${ops.length} Schritte ausgeführt` : `batch: ${failures} von ${ops.length} Schritten fehlgeschlagen`;
    return { ok: done > 0, content: wrapData(`${head}\n${lines.join('\n')}`), summary, mutated };
  },
});
