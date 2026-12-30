/** KI-Handler: Rezepte (gespeicherte Werkzeugfolgen). Schemas: shared/aiTools/recipes.ts. */
import { AI_TOOLS } from '../../../shared/aiTools';
import { RECIPE_LIMITS, type NoteScope, type Recipe, type RecipeParam, type RecipeStep } from '../../../shared/notes';
import { executeTool, fail, isObj, ok, str, type Handler, type RunCounters, type ToolContext } from './tools';
import { registerHandlers } from './registry';
import { getRunLimits } from './runLimits';
import { wrapData } from './summary';
import { getRecipe, isForbiddenStepTool, listRecipes, markRecipeUsed, removeRecipe, saveRecipe } from '../notes/recipes';

const PARAM_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,23}$/;
const PLACEHOLDER = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;
const WHOLE = /^\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*\}\}$/;
const MAX_ARG_TEXT = 1000;


type ParamValue = string | number | boolean;

/** Alle Platzhalter-Namen in einem Wert (nur Zeichenketten, auch verschachtelt). */
export function placeholdersOf(value: unknown, out = new Set<string>()): Set<string> {
  if (typeof value === 'string') {
    for (const m of value.matchAll(PLACEHOLDER)) out.add(m[1]);
  } else if (Array.isArray(value)) {
    for (const v of value) placeholdersOf(v, out);
  } else if (isObj(value)) {
    for (const v of Object.values(value)) placeholdersOf(v, out);
  }
  return out;
}

/** Setzt Parameter ein (ein Durchgang: eingesetzte Werte werden nicht erneut ausgewertet). Steht nur {{name}} im Text, bleibt der Typ erhalten. */
export function substitute(value: unknown, args: Record<string, ParamValue>): unknown {
  if (typeof value === 'string') {
    const whole = WHOLE.exec(value);
    if (whole && Object.hasOwn(args, whole[1])) return args[whole[1]];
    return value.replace(PLACEHOLDER, (m, n: string) => (Object.hasOwn(args, n) ? String(args[n]) : m));
  }
  if (Array.isArray(value)) return value.map((v) => substitute(v, args));
  if (isObj(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, substitute(v, args)]));
  return value;
}

function parseParams(raw: unknown): RecipeParam[] {
  if (raw === undefined) return [];
  if (!Array.isArray(raw)) return fail('params muss eine Liste sein.');
  if (raw.length > RECIPE_LIMITS.params) fail(`Höchstens ${RECIPE_LIMITS.params} Parameter.`);
  const seen = new Set<string>();
  return raw.map((p, i) => {
    if (!isObj(p)) return fail(`params[${i}] muss ein Objekt sein.`);
    const name = str(p.name, `params[${i}].name`, 24);
    if (!PARAM_NAME.test(name)) fail(`params[${i}].name „${name}“ ist ungültig (Buchstaben, Ziffern, Unterstrich; nicht mit Ziffer beginnen).`);
    if (seen.has(name)) fail(`Parameter „${name}“ kommt doppelt vor.`);
    seen.add(name);
    const out: RecipeParam = { name };
    if (p.description !== undefined) out.description = str(p.description, `params[${i}].description`, 120, true);
    if (p.default !== undefined) {
      const d = p.default;
      if (typeof d === 'string') out.default = str(d, `params[${i}].default`, 200, true);
      else if ((typeof d === 'number' && Number.isFinite(d)) || typeof d === 'boolean') out.default = d;
      else fail(`params[${i}].default muss Text, Zahl oder true/false sein.`);
    }
    return out;
  });
}

function parseSteps(raw: unknown, params: RecipeParam[]): RecipeStep[] {
  if (!Array.isArray(raw) || raw.length === 0) return fail('steps muss eine nicht leere Liste sein.');
  if (raw.length > RECIPE_LIMITS.steps) fail(`Höchstens ${RECIPE_LIMITS.steps} Schritte.`);
  const known = new Set(params.map((p) => p.name));
  return raw.map((s, i) => {
    if (!isObj(s)) return fail(`steps[${i}] muss ein Objekt {tool, input} sein.`);
    const tool = str(s.tool, `steps[${i}].tool`, 60);
    if (!AI_TOOLS.some((t) => t.name === tool)) fail(`steps[${i}]: unbekanntes Werkzeug „${tool.slice(0, 40)}“.`);
    if (isForbiddenStepTool(tool)) fail(`steps[${i}]: „${tool}“ ist in Rezepten nicht erlaubt (recipe_*, note_*, plan_*, program_*, ask_user und tool_wish sind ausgeschlossen).`);
    if (s.input !== undefined && !isObj(s.input)) fail(`steps[${i}].input muss ein Objekt sein.`);
    const input = (s.input as Record<string, unknown> | undefined) ?? {};
    for (const name of placeholdersOf(input)) if (!known.has(name)) fail(`steps[${i}] nutzt den Platzhalter {{${name}}}, der unter params nicht angelegt ist.`);
    return { tool, input };
  });
}

/** Die Werte eines Aufrufs: übergebene args, sonst default; Pflichtparameter ohne Wert und unbekannte Namen sind Fehler. */
export function resolveArgs(recipe: Recipe, rawArgs: unknown): Record<string, ParamValue> {
  if (rawArgs !== undefined && !isObj(rawArgs)) fail('args muss ein Objekt {Parametername: Wert} sein.');
  const given = (rawArgs as Record<string, unknown> | undefined) ?? {};
  const names = new Set(recipe.params.map((p) => p.name));
  for (const k of Object.keys(given)) if (!names.has(k)) fail(`Unbekannter Parameter „${k.slice(0, 40)}“. Bekannt: ${[...names].join(', ') || '(keine)'}.`);
  const out: Record<string, ParamValue> = {};
  const missing: string[] = [];
  for (const p of recipe.params) {
    const v = given[p.name];
    if (v === undefined) {
      if (p.default === undefined) missing.push(p.name);
      else out[p.name] = p.default;
      continue;
    }
    if (typeof v === 'string') {
      if (v.length > MAX_ARG_TEXT) fail(`Wert von „${p.name}“ ist zu lang (max. ${MAX_ARG_TEXT} Zeichen).`);
      out[p.name] = v;
    } else if ((typeof v === 'number' && Number.isFinite(v)) || typeof v === 'boolean') out[p.name] = v;
    else fail(`Wert von „${p.name}“ muss Text, Zahl oder true/false sein.`);
  }
  if (missing.length > 0) fail(`Fehlende Parameter: ${missing.join(', ')}.`);
  return out;
}

/** Schreibende Rezept-Aktionen in der Welt brauchen Baurecht (die Schemas sind nicht „mutates“, weil globale Rezepte die Welt nicht berühren). */
function needBuild(ctx: ToolContext, scope: NoteScope): void {
  if (scope === 'world' && !ctx.store.getState().canBuild) fail('Der Nutzer hat auf dieser Insel kein Baurecht; Rezepte dieser Welt können nicht geändert werden. Speichere global (scope global).');
}

const scopeOf = (v: unknown): NoteScope | 'all' => (v === 'global' || v === 'world' ? v : 'all');
const notesCtx = (ctx: ToolContext) => ({ store: ctx.store, bus: ctx.bus });

function describe(r: Recipe, full: boolean) {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    scope: r.scope,
    uses: r.uses,
    params: r.params,
    tools: r.steps.map((s) => s.tool),
    ...(full ? { steps: r.steps } : {}),
  };
}

export const recipeHandlers: Record<string, Handler> = registerHandlers({
  recipe_save(input, ctx) {
    const name = str(input.name, 'name', RECIPE_LIMITS.name).trim();
    if (name === '') fail('name darf nicht leer sein.');
    const description = str(input.description, 'description', RECIPE_LIMITS.description);
    const params = parseParams(input.params);
    const steps = parseSteps(input.steps, params);
    const scope: NoteScope = input.scope === undefined ? 'global' : input.scope === 'global' || input.scope === 'world' ? input.scope : fail('scope muss global oder world sein.');
    needBuild(ctx, scope);
    let saved: Recipe;
    try {
      saved = saveRecipe(notesCtx(ctx), { name, description, params, steps, scope });
    } catch (e) {
      return fail((e as Error).message);
    }
    return ok(`Rezept „${saved.name}“ gespeichert (${saved.steps.length} Schritte, ${scope === 'global' ? 'global' : 'diese Welt'}).`, `Rezept „${saved.name}“ gespeichert`, false);
  },

  async recipe_run(input, ctx, counters: RunCounters) {
    const key = str(input.recipe, 'recipe', 100);
    const recipe = getRecipe(notesCtx(ctx), key);
    if (!recipe) return fail(`Kein Rezept „${key.slice(0, 40)}“. recipe_list zeigt die vorhandenen.`);
    const args = resolveArgs(recipe, input.args);
    const declared = new Set(recipe.params.map((p) => p.name));
    for (const step of recipe.steps) for (const n of placeholdersOf(step.input)) if (!declared.has(n)) fail(`Das Rezept nutzt den Platzhalter {{${n}}} ohne Parameter; es ist beschädigt. Lösche es mit recipe_remove.`);
    const signal = (ctx as { signal?: AbortSignal }).signal;
    const limits = getRunLimits();
    const lines: string[] = [];
    let mutated = false;
    for (let i = 0; i < recipe.steps.length; i++) {
      const step = recipe.steps[i];
      const label = `Schritt ${i + 1}/${recipe.steps.length} (${step.tool})`;
      if (isForbiddenStepTool(step.tool)) return { ok: false, content: `${label}: Werkzeug nicht erlaubt. Rezept abgebrochen.`, summary: `Rezept „${recipe.name}“ abgebrochen`, mutated };
      if (signal?.aborted) return { ok: false, content: [...lines, `${label}: abgebrochen.`].join('\n'), summary: `Rezept „${recipe.name}“ abgebrochen`, mutated };
      if (counters.toolCalls >= limits.maxToolCalls) {
        const msg = `${label}: Limit erreicht (höchstens ${limits.maxToolCalls} Werkzeugaufrufe pro Auftrag). Rezept abgebrochen.`;
        return { ok: false, content: [...lines, msg].join('\n'), summary: `Rezept „${recipe.name}“: Werkzeuglimit erreicht`, mutated };
      }
      counters.toolCalls += 1;
      const outcome = await executeTool(step.tool, substitute(step.input, args), ctx, counters);
      mutated = mutated || outcome.mutated;
      if (!outcome.ok) {
        const msg = `${label} fehlgeschlagen: ${outcome.content}\nRezept abgebrochen; ${i} Schritt${i === 1 ? '' : 'e'} waren schon ausgeführt.`;
        return { ok: false, content: [...lines, msg].join('\n'), summary: `Rezept „${recipe.name}“ bei Schritt ${i + 1} abgebrochen`, mutated };
      }
      lines.push(`${label}: ${outcome.summary}`);
    }
    if (recipe.scope === 'global' || ctx.store.getState().canBuild) markRecipeUsed(notesCtx(ctx), recipe.id);
    return ok(wrapData(`Rezept „${recipe.name}“ ausgeführt (${recipe.steps.length} Schritte).\n${lines.join('\n')}`), `Rezept „${recipe.name}“ ausgeführt (${recipe.steps.length} Schritte)`, mutated);
  },

  recipe_list(input, ctx) {
    const c = notesCtx(ctx);
    if (input.recipe !== undefined) {
      const key = str(input.recipe, 'recipe', 100);
      const r = getRecipe(c, key);
      if (!r) return fail(`Kein Rezept „${key.slice(0, 40)}“.`);
      return ok(wrapData(JSON.stringify(describe(r, true))), `Rezept „${r.name}“ gelesen`, false);
    }
    const list = listRecipes(c, scopeOf(input.scope));
    return ok(wrapData(JSON.stringify(list.map((r) => describe(r, false)))), `${list.length} Rezept${list.length === 1 ? '' : 'e'} aufgelistet`, false);
  },

  recipe_remove(input, ctx) {
    const key = str(input.recipe, 'recipe', 100);
    const found = getRecipe(notesCtx(ctx), key);
    if (found) needBuild(ctx, found.scope);
    if (!removeRecipe(notesCtx(ctx), key)) return fail(`Kein Rezept „${key.slice(0, 40)}“.`);
    return ok('Rezept gelöscht.', `Rezept „${key.slice(0, 40)}“ gelöscht`, false);
  },
});
