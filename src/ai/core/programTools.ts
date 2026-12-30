/** KI-Handler: Bauprogramme (program_run, program_get, program_remove). Datenmodell: shared/program.ts, Lauf: src/program. */
import { PROGRAM_LIMITS, clampParam, type ParamValue, type ProgramSpec } from '../../../shared/program';
import type { Vec3 } from '../../../shared/types';
import { buildProgram, freeProgramId, getPrograms, removeProgram, type BuildPlan } from '../../program/apply';
import { PROGRAM_BASICS, PROGRAM_DOCS, PROGRAM_EXAMPLE, docsText } from '../../program/docs';
import { programEnvironment } from '../../program/environment';
import type { ProgramResult } from '../../program/runtime/builder';
import { BUILTIN_SCRIPTS } from '../../program/runtime/house';
import { parseObjects } from '../../../shared/program';
import { registerHandlers } from './registry';
import { getRunLimits } from './runLimits';
import { wrapData } from './summary';
import { fail, isObj, num, ok, str, type Handler, type ToolContext } from './tools';

const flag = (v: unknown, label: string): boolean => (v === undefined ? false : typeof v === 'boolean' ? v : fail(`${label} muss true oder false sein.`));

export function findProgram(ctx: Pick<ToolContext, 'store'>, value: unknown): ProgramSpec {
  const list = getPrograms(ctx);
  const key = str(value, 'program', 80).trim();
  return list.find((p) => p.id === key) ?? list.find((p) => p.name.toLowerCase() === key.toLowerCase())
    ?? fail(`Das Programm „${key}“ gibt es nicht. ${list.length > 0 ? `Vorhanden: ${list.map((p) => `${p.id} („${p.name}“)`).join(', ')}.` : 'Lege mit name und source eines an.'}`);
}

function edited(source: string, edits: unknown): string {
  if (!Array.isArray(edits) || edits.length === 0) return fail('edits muss eine Liste {find, replace} sein.');
  return edits.reduce<string>((text, e, i) => {
    if (!isObj(e) || typeof e.find !== 'string' || !e.find || typeof e.replace !== 'string') return fail(`edits[${i}]: find und replace als Text angeben.`);
    const hits = text.split(e.find).length - 1;
    if (hits !== 1) return fail(`edits[${i}]: „${e.find.slice(0, 80)}“ steht ${hits === 0 ? 'nicht im Programm' : `${hits}-mal im Programm; nimm eine längere, eindeutige Stelle`}. Nichts geändert.`);
    const at = text.indexOf(e.find);
    return text.slice(0, at) + e.replace + text.slice(at + e.find.length);
  }, source);
}

function readValues(base: ProgramSpec, raw: unknown): Record<string, ParamValue> {
  if (!isObj(raw)) return fail('params muss ein Objekt {name: wert} sein.');
  const next = { ...base.values };
  for (const [k, v] of Object.entries(raw)) {
    const p = base.params.find((q) => q.name === k);
    if (base.params.length > 0 && !p) fail(`params: „${k}“ gibt es nicht. Stellschrauben: ${base.params.map((q) => q.name).join(', ')}.`);
    if (v === null) delete next[k];
    else if (typeof v === 'number' || typeof v === 'boolean' || typeof v === 'string') {
      if (p && clampParam(p, v) !== v && !(p.type === 'color' && String(v).toLowerCase() === clampParam(p, v))) fail(`params: ${k} = ${JSON.stringify(v)} passt nicht${p.options ? ` (möglich: ${p.options.join(', ')})` : p.min !== undefined || p.max !== undefined ? ` (${p.min ?? '−∞'} bis ${p.max ?? '∞'}${p.step ? `, Schritt ${p.step}` : ''})` : ` (${p.type})`}.`);
      next[k] = v;
    } else fail(`params: ${k} muss Zahl, true/false oder Text sein.`);
  }
  return next;
}

/** Oberste Gruppen des Programms mit Zahl der Teile, damit look und get_world gezielt ansetzen können. */
function groupsOf(result: ProgramResult): string {
  const groups = new Map<string, { name: string; n: number; id: string }>();
  let single = 0;
  for (const e of result.entities) {
    if (!e.group) { single++; continue; }
    const g = groups.get(e.group);
    if (g) g.n++;
    else groups.set(e.group, { name: e.groupName ?? e.group, n: 1, id: e.group });
  }
  // Gleichnamige (Bäume, Laternen) zusammenfassen
  const byName = new Map<string, { n: number; parts: number; id: string }>();
  for (const g of groups.values()) { const x = byName.get(g.name); if (x) { x.n++; x.parts += g.n; } else byName.set(g.name, { n: 1, parts: g.n, id: g.id }); }
  // Türen stehen für sich; die größten Gruppen sagen am meisten
  const all = [...byName].filter(([name]) => !/^(Tür|Glastür|Haustür|Flügeltür|Durchgang|Garagentor)\b/.test(name)).sort((a, b) => b[1].parts - a[1].parts);
  const rows = all.slice(0, 24).map(([name, x]) => `${name}${x.n > 1 ? ` ×${x.n}` : ` (${x.id})`}: ${x.parts} Teile`);
  return `${rows.join('; ')}${all.length > 24 ? `; … ${all.length - 24} weitere (get_world mit name_contains)` : ''}${single ? `; einzeln: ${single}` : ''}`;
}
function extent(result: ProgramResult): string {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const e of result.entities) e.transform.pos.forEach((v, i) => { lo[i] = Math.min(lo[i], v); hi[i] = Math.max(hi[i], v); });
  const r = (v: number[]) => `[${v.map((n) => Math.round(n * 10) / 10).join(', ')}]`;
  return result.entities.length > 0 ? `Ausdehnung etwa ${r(lo)} bis ${r(hi)}` : 'keine Objekte';
}
const paramText = (spec: ProgramSpec): string => spec.params.map((p) => `${p.name} = ${JSON.stringify(spec.values[p.name] ?? p.default)}${p.options ? ` (${p.options.join('|')})` : p.min !== undefined || p.max !== undefined ? ` (${p.min ?? ''}…${p.max ?? ''})` : ''}`).join(', ');

async function approve(ctx: ToolContext, name: string, plan: BuildPlan, asked: { big?: boolean }): Promise<void> {
  if (ctx.autoApprove) return;
  const scripts = [...new Set([...plan.add, ...plan.update].flatMap((e) => (e.script && !BUILTIN_SCRIPTS.includes(e.script.source) ? [e.script.source] : [])))];
  const n = plan.add.length;
  const big = n >= getRunLimits().confirmNewEntitiesAt && !asked.big;
  if (!big && scripts.length === 0) return;
  const text = `Die KI möchte mit dem Bauprogramm „${name}“ ${n} neue Objekte anlegen${scripts.length > 0 ? ` und ${scripts.length === 1 ? 'ein Skript' : `${scripts.length} Skripte`} anhängen. Skripte sind Code, bitte prüfen` : ''}. Erlauben?`;
  if (!(await ctx.confirm(text, scripts.length > 0 ? scripts.join('\n\n// ────────\n\n') : undefined))) fail('Nutzer hat abgelehnt');
}

export const programHandlers: Record<string, Handler> = registerHandlers({
  async program_run(input, ctx, counters) {
    const old = input.program === undefined ? undefined : findProgram(ctx, input.program);
    if (old && input.source !== undefined && input.edits !== undefined) fail('Entweder source oder edits angeben.');
    if (!old && input.source === undefined) fail('Für ein neues Programm name und source angeben, für ein vorhandenes program.');
    const name = input.name === undefined ? (old?.name ?? fail('name fehlt: Gib dem Programm einen kurzen Namen.')) : str(input.name, 'name', PROGRAM_LIMITS.name).trim();
    if (!old && getPrograms(ctx).some((p) => p.name.toLowerCase() === name.toLowerCase())) fail(`Ein Programm „${name}“ gibt es schon. Zum Ändern program: "${getPrograms(ctx).find((p) => p.name.toLowerCase() === name.toLowerCase())!.id}" angeben.`);
    const source = input.source !== undefined ? str(input.source, 'source', PROGRAM_LIMITS.source, true) : input.edits !== undefined ? edited(old!.source, input.edits) : old!.source;
    let pos: Vec3 = old?.pos ?? [0, 0, 0];
    if (input.at !== undefined) {
      const a = input.at;
      if (!Array.isArray(a) || (a.length !== 2 && a.length !== 3)) fail('at muss [x, z] oder [x, y, z] sein.');
      const v = (a as unknown[]).map((n, i) => num(n, `at[${i}]`, -PROGRAM_LIMITS.maxCoordinate, PROGRAM_LIMITS.maxCoordinate));
      pos = v.length === 2 ? [v[0], pos[1], v[1]] : [v[0], v[1], v[2]];
    }
    const base: ProgramSpec = old ?? { id: freeProgramId(getPrograms(ctx), name), name, source, params: [], values: {}, seed: 1, pos, rotY: 0 };
    const spec: ProgramSpec = {
      ...base, name, source, pos,
      values: input.params === undefined ? base.values : readValues(input.source === undefined && input.edits === undefined ? base : { ...base, params: [] }, input.params),
      seed: input.seed === undefined ? base.seed : Math.trunc(num(input.seed, 'seed', -1e9, 1e9)),
      rotY: input.rotY === undefined ? base.rotY : num(input.rotY, 'rotY', -3600, 3600),
    };
    const dry = flag(input.dry, 'dry');
    const asked = { big: counters.bigBuildApproved };
    const report = await buildProgram(ctx, spec, { dry, overwrite: flag(input.overwrite, 'overwrite'), environment: programEnvironment, approve: async (plan) => { await approve(ctx, name, plan, asked); } });
    if (!report.ok) return fail(`${report.error}${report.log.length > 0 ? `\nProtokoll:\n${report.log.slice(-20).join('\n')}` : ''}\nNichts wurde geändert.`);
    const { plan, result } = report;
    const kept = plan.kept.length + plan.keptDeleted;
    const lines = [
      dry ? `Probelauf von „${name}“: ${result.entities.length} Objekte, nichts geändert.` : `„${name}“ (program: ${report.spec.id}) steht: ${result.entities.length} Objekte. ${plan.add.length} neu, ${plan.update.length} geändert, ${plan.remove.length} entfernt, ${plan.same} unverändert.`,
      extent(result),
      ...(kept > 0 ? [`Von Hand geändert und so gelassen: ${plan.kept.slice(0, 8).join(', ')}${plan.kept.length > 8 ? ' …' : ''}${plan.keptDeleted ? ` (dazu ${plan.keptDeleted} gelöschte)` : ''}. overwrite: true baut sie neu.`] : []),
      ...(result.entities.length > 0 ? [`Gruppen: ${groupsOf(result)}`] : []),
      ...(result.site.zones.length > 0 ? [`Bauplan: ${result.site.levels.length} Geschosse, ${result.site.zones.length} Räume (site_get).`] : []),
      ...(result.tours.length > 0 ? [`Kamerafahrten: ${result.tours.map((t) => `${t.id} „${t.name}“`).join(', ')}.`] : []),
      ...(report.spec.params.length > 0 ? [`Stellschrauben: ${paramText(report.spec)}`] : []),
      ...(report.warnings.length > 0 ? [`Hinweise:\n${report.warnings.slice(0, 25).map((w) => `- ${w}`).join('\n')}`] : []),
      ...(result.log.length > 0 ? [`Protokoll:\n${result.log.slice(0, 40).join('\n')}`] : []),
    ];
    return ok(wrapData(lines.join('\n')), dry ? `Probelauf „${name}“: ${result.entities.length} Objekte` : `Bauprogramm „${name}“ gebaut (${result.entities.length} Objekte)`, !dry);
  },

  program_get(input, ctx) {
    if (input.help !== undefined) {
      const id = str(input.help, 'help', 20);
      if (id === 'start') return ok(`${PROGRAM_BASICS}\n\nAbschnitte der Hilfe: ${PROGRAM_DOCS.map((s) => `${s.id} (${s.fns.map((f) => f.name).slice(0, 60).join(', ')})`).join('; ')}\n\nBeispiel:\n${PROGRAM_EXAMPLE}`, 'Hilfe zu Bauprogrammen gelesen', false);
      if (id !== 'alles' && !PROGRAM_DOCS.some((s) => s.id === id)) fail(`help: ${['start', ...PROGRAM_DOCS.map((s) => s.id), 'alles'].join(', ')}.`);
      return ok(id === 'alles' ? `${PROGRAM_BASICS}\n\n${docsText()}\n\n## Beispiel\n${PROGRAM_EXAMPLE}` : docsText(id), 'Hilfe zu Bauprogrammen gelesen', false);
    }
    if (input.program === undefined) {
      const list = getPrograms(ctx);
      if (list.length === 0) return ok('Es gibt noch kein Bauprogramm. Regeln und Beispiel: program_get mit help: "start".', 'Keine Bauprogramme', false);
      return ok(wrapData(list.map((p) => `${p.id}: „${p.name}“, ${parseObjects(p.run).size} Objekte, ${p.source.length} Zeichen${p.params.length > 0 ? `, ${paramText(p)}` : ''}`).join('\n')), `${list.length} Bauprogramm${list.length === 1 ? '' : 'e'} gelesen`, false);
    }
    const p = findProgram(ctx, input.program);
    return ok(wrapData(`„${p.name}“ (program: ${p.id}), Ursprung [${p.pos.join(', ')}], rotY ${p.rotY}, seed ${p.seed}, ${parseObjects(p.run).size} Objekte${p.params.length > 0 ? `\nStellschrauben: ${paramText(p)}` : ''}\nQuelltext:\n${p.source}`), `Bauprogramm „${p.name}“ gelesen`, false);
  },

  async program_remove(input, ctx, counters) {
    const p = findProgram(ctx, input.program);
    const keep = flag(input.keep_objects, 'keep_objects');
    const n = parseObjects(p.run).size;
    if (!keep && !ctx.autoApprove && !counters.removalsApproved && n >= getRunLimits().confirmRemovalsAt) {
      if (!(await ctx.confirm(`Die KI möchte das Bauprogramm „${p.name}“ mit ${n} Objekten entfernen. Erlauben?`))) fail('Nutzer hat abgelehnt');
    }
    const r = await removeProgram(ctx, p.id, { keepObjects: keep, overwrite: flag(input.overwrite, 'overwrite') });
    if ('error' in r) return fail(r.error);
    return ok(keep ? `Programm „${p.name}“ gelöscht; ${n} Objekte bleiben als gewöhnliche Objekte stehen.` : `„${p.name}“ entfernt: ${r.removed} Objekte.${r.kept ? ` ${r.kept} von Hand geänderte stehen noch.` : ''}`, `Bauprogramm „${p.name}“ entfernt`, true);
  },
});
