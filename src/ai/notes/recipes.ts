/** Rezepte (gespeicherte Werkzeugfolgen). PLATZHALTER des Koordinators (nur im Speicher): Einheit „Rezepte“ ersetzt diese Datei, Signaturen bleiben gleich. */
import type { NoteScope, Recipe, RecipeParam, RecipeStep } from '../../../shared/notes';
import type { NotesCtx } from './store';

const memory: Recipe[] = [];
let counter = 0;

export function listRecipes(_ctx: NotesCtx, scope: NoteScope | 'all' = 'all'): Recipe[] {
  return memory.filter((r) => scope === 'all' || r.scope === scope);
}
export function getRecipe(_ctx: NotesCtx, nameOrId: string): Recipe | undefined {
  return memory.find((r) => r.id === nameOrId || r.name.toLowerCase() === nameOrId.toLowerCase());
}
/** Speichert (oder ersetzt gleichnamig) ein Rezept. */
export function saveRecipe(_ctx: NotesCtx, input: { name: string; description: string; params?: RecipeParam[]; steps: RecipeStep[]; scope?: NoteScope }): Recipe {
  const now = Date.now();
  const old = memory.find((r) => r.name.toLowerCase() === input.name.toLowerCase());
  const recipe: Recipe = { id: old?.id ?? `r_${++counter}`, name: input.name, description: input.description, params: input.params ?? [], steps: input.steps, scope: input.scope ?? 'global', uses: old?.uses ?? 0, created: old?.created ?? now, updated: now };
  if (old) memory.splice(memory.indexOf(old), 1);
  memory.push(recipe);
  return recipe;
}
export function removeRecipe(_ctx: NotesCtx, nameOrId: string): boolean {
  const r = getRecipe(_ctx, nameOrId);
  if (!r) return false;
  memory.splice(memory.indexOf(r), 1);
  return true;
}
export function markRecipeUsed(_ctx: NotesCtx, id: string): void {
  const r = memory.find((x) => x.id === id);
  if (r) r.uses += 1;
}
