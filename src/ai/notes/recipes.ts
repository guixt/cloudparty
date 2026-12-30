/**
 * Rezepte (gespeicherte Werkzeugfolgen): global im Browser (localStorage `AI_STORAGE_KEYS.recipes`) und pro Welt
 * (`world.extensions['cloudparty.recipes']`). Gelesene Daten gelten als unvertrauenswürdig und werden bei jedem Laden bereinigt.
 */
import { AI_STORAGE_KEYS } from '../../../shared/aiTools/limits';
import { RECIPES_EXTENSION_KEY, RECIPE_LIMITS, type NoteScope, type Recipe, type RecipeParam, type RecipeStep } from '../../../shared/notes';
import type { NotesCtx } from './store';

/** Werkzeuge, die in Rezeptschritten nicht vorkommen dürfen (Rekursion, Rückfragen, Erfahrungsbuch, Pläne). */
export function isForbiddenStepTool(name: string): boolean {
  return /^(recipe_|note_|plan_|program_)/.test(name) || name === 'ask_user' || name === 'tool_wish';
}
/** Höchste Größe der Eingabe eines Schritts (als JSON), gegen manipulierte Daten. */
const MAX_STEP_JSON = 8000;

const PARAM_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,23}$/;

function cleanParam(raw: unknown): RecipeParam | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const p = raw as Record<string, unknown>;
  if (typeof p.name !== 'string' || !PARAM_NAME.test(p.name)) return null;
  const out: RecipeParam = { name: p.name };
  if (typeof p.description === 'string') out.description = p.description.slice(0, 120);
  if (typeof p.default === 'string') out.default = p.default.slice(0, 200);
  else if (typeof p.default === 'number' && Number.isFinite(p.default)) out.default = p.default;
  else if (typeof p.default === 'boolean') out.default = p.default;
  return out;
}

function cleanStep(raw: unknown): RecipeStep | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const s = raw as Record<string, unknown>;
  if (typeof s.tool !== 'string' || s.tool === '' || isForbiddenStepTool(s.tool)) return null;
  const input = typeof s.input === 'object' && s.input !== null && !Array.isArray(s.input) ? (s.input as Record<string, unknown>) : {};
  try {
    if (JSON.stringify(input).length > MAX_STEP_JSON) return null;
  } catch {
    return null;
  }
  return { tool: s.tool.slice(0, 60), input };
}

/** Bereinigt einen gelesenen Eintrag; null, wenn er unbrauchbar ist. */
export function cleanRecipe(raw: unknown, scope: NoteScope): Recipe | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.id !== 'string' || typeof r.name !== 'string' || r.name.trim() === '') return null;
  const steps = (Array.isArray(r.steps) ? r.steps : []).map(cleanStep).filter((s): s is RecipeStep => s !== null).slice(0, RECIPE_LIMITS.steps);
  if (steps.length === 0) return null;
  const params = (Array.isArray(r.params) ? r.params : []).map(cleanParam).filter((p): p is RecipeParam => p !== null).slice(0, RECIPE_LIMITS.params);
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  return {
    id: r.id.slice(0, 40),
    name: r.name.slice(0, RECIPE_LIMITS.name),
    description: typeof r.description === 'string' ? r.description.slice(0, RECIPE_LIMITS.description) : '',
    params,
    steps,
    scope,
    uses: Math.max(0, Math.floor(num(r.uses, 0))),
    created: num(r.created, 0),
    updated: num(r.updated, 0),
  };
}

function readGlobal(): Recipe[] {
  try {
    const raw = localStorage.getItem(AI_STORAGE_KEYS.recipes);
    if (!raw) return [];
    const data: unknown = JSON.parse(raw);
    if (!Array.isArray(data)) return [];
    return data.map((x) => cleanRecipe(x, 'global')).filter((r): r is Recipe => r !== null).slice(0, RECIPE_LIMITS.globalMax);
  } catch {
    return [];
  }
}

function writeGlobal(list: Recipe[]): void {
  try {
    localStorage.setItem(AI_STORAGE_KEYS.recipes, JSON.stringify(list));
  } catch {
    // Speicher voll oder gesperrt: Rezepte bleiben dann nur bis zum Neuladen aus.
  }
}

function readWorld(ctx: NotesCtx): Recipe[] {
  const data = ctx.store.getState().world.extensions?.[RECIPES_EXTENSION_KEY];
  if (!Array.isArray(data)) return [];
  return data.map((x) => cleanRecipe(x, 'world')).filter((r): r is Recipe => r !== null).slice(0, RECIPE_LIMITS.worldMax);
}

function writeWorld(ctx: NotesCtx, list: Recipe[]): void {
  ctx.store.getState().setExtension(RECIPES_EXTENSION_KEY, list.length === 0 ? undefined : list);
}

function read(ctx: NotesCtx, scope: NoteScope): Recipe[] {
  return scope === 'global' ? readGlobal() : readWorld(ctx);
}
function write(ctx: NotesCtx, scope: NoteScope, list: Recipe[]): void {
  if (scope === 'global') writeGlobal(list);
  else writeWorld(ctx, list);
  ctx.bus.emit('notes.changed', { scope });
}

export function listRecipes(ctx: NotesCtx, scope: NoteScope | 'all' = 'all'): Recipe[] {
  const out: Recipe[] = [];
  if (scope === 'all' || scope === 'world') out.push(...readWorld(ctx));
  if (scope === 'all' || scope === 'global') out.push(...readGlobal());
  return out;
}

/** Sucht nach id oder Name (ohne Beachtung der Groß-/Kleinschreibung); Rezepte der Welt gehen vor globalen. */
export function getRecipe(ctx: NotesCtx, nameOrId: string): Recipe | undefined {
  const key = nameOrId.trim().toLowerCase();
  if (key === '') return undefined;
  const all = listRecipes(ctx);
  return all.find((r) => r.id.toLowerCase() === key) ?? all.find((r) => r.name.toLowerCase() === key);
}

let counter = 0;
const newId = () => `r_${Date.now().toString(36)}${(++counter).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

/** Speichert (oder ersetzt gleichnamig im selben Bereich) ein Rezept. Wirft bei erreichter Obergrenze. */
export function saveRecipe(ctx: NotesCtx, input: { name: string; description: string; params?: RecipeParam[]; steps: RecipeStep[]; scope?: NoteScope }): Recipe {
  const scope = input.scope ?? 'global';
  const list = read(ctx, scope);
  const name = input.name.trim().slice(0, RECIPE_LIMITS.name);
  const old = list.find((r) => r.name.toLowerCase() === name.toLowerCase());
  const max = scope === 'global' ? RECIPE_LIMITS.globalMax : RECIPE_LIMITS.worldMax;
  if (!old && list.length >= max) throw new Error(`Es sind schon ${max} Rezepte ${scope === 'global' ? 'global' : 'in dieser Welt'} gespeichert. Lösche zuerst ein altes (recipe_remove).`);
  const now = Date.now();
  const recipe: Recipe = {
    id: old?.id ?? newId(),
    name,
    description: input.description.slice(0, RECIPE_LIMITS.description),
    params: (input.params ?? []).slice(0, RECIPE_LIMITS.params),
    steps: input.steps.slice(0, RECIPE_LIMITS.steps),
    scope,
    uses: old?.uses ?? 0,
    created: old?.created ?? now,
    updated: now,
  };
  write(ctx, scope, [...list.filter((r) => r !== old), recipe]);
  return recipe;
}

export function removeRecipe(ctx: NotesCtx, nameOrId: string): boolean {
  const r = getRecipe(ctx, nameOrId);
  if (!r) return false;
  write(ctx, r.scope, read(ctx, r.scope).filter((x) => x.id !== r.id));
  return true;
}

export function markRecipeUsed(ctx: NotesCtx, id: string): void {
  const r = listRecipes(ctx).find((x) => x.id === id);
  if (!r) return;
  const list = read(ctx, r.scope).map((x) => (x.id === id ? { ...x, uses: x.uses + 1 } : x));
  write(ctx, r.scope, list);
}
