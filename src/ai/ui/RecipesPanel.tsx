/** Rezepte: Liste der gespeicherten Werkzeugfolgen (global und pro Welt) mit Einzelansicht und Löschen. */
import { useEffect, useMemo, useState } from 'react';
import type { NotesCtx } from '../notes/store';
import { listRecipes, removeRecipe } from '../notes/recipes';

interface Props {
  /** Store und Bus; ohne Angabe wird der laufende Spielkontext (`window.__cloudparty`) verwendet. */
  ctx?: NotesCtx;
}

function currentCtx(props: Props): NotesCtx | null {
  if (props.ctx) return props.ctx;
  const cp = (globalThis as { __cloudparty?: { store?: NotesCtx['store']; bus?: NotesCtx['bus'] } }).__cloudparty;
  return cp?.store && cp.bus ? { store: cp.store, bus: cp.bus } : null;
}

export function RecipesPanel(props: Props = {}) {
  const ctx = useMemo(() => currentCtx(props), [props.ctx]); // eslint-disable-line react-hooks/exhaustive-deps
  const [, setTick] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    if (!ctx) return;
    const bump = () => setTick((n) => n + 1);
    const off = ctx.bus.on('notes.changed', bump);
    // Weltwechsel: die Rezepte der Welt liegen in world.extensions.
    let ext = ctx.store.getState().world.extensions;
    const unsub = ctx.store.subscribe((s) => {
      if (s.world.extensions !== ext) {
        ext = s.world.extensions;
        bump();
      }
    });
    return () => {
      off();
      unsub();
    };
  }, [ctx]);
  if (!ctx) return null;
  const recipes = listRecipes(ctx);
  return (
    <div data-testid="recipes-panel" style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 13 }}>
      {recipes.length === 0 && (
        <p data-testid="recipes-empty" style={{ margin: 0, color: 'var(--cp-muted)' }}>
          Noch keine Rezepte. Die KI speichert hier bewährte Werkzeugfolgen, die sie später mit anderen Werten wiederholt.
        </p>
      )}
      {recipes.map((r) => {
        const expanded = open === r.id;
        return (
          <div key={r.id} data-testid="recipe-item" style={{ border: '1px solid var(--cp-border, #8884)', borderRadius: 6, padding: '6px 8px' }}>
            <div style={{ display: 'flex', gap: 6, alignItems: 'baseline' }}>
              <strong style={{ flex: 1, overflowWrap: 'anywhere' }}>{r.name}</strong>
              <span style={{ color: 'var(--cp-muted)', fontSize: 12 }}>
                {r.scope === 'world' ? 'diese Welt' : 'global'} · {r.steps.length} Schritte · {r.uses}× genutzt
              </span>
            </div>
            {r.description && <div style={{ color: 'var(--cp-muted)', overflowWrap: 'anywhere' }}>{r.description}</div>}
            {r.params.length > 0 && (
              <div style={{ fontSize: 12 }}>
                Parameter: {r.params.map((p) => (p.default === undefined ? p.name : `${p.name} = ${String(p.default)}`)).join(', ')}
              </div>
            )}
            <div className="cp-row" style={{ marginTop: 4 }}>
              <button type="button" className="cp-button" data-testid="recipe-toggle" onClick={() => setOpen(expanded ? null : r.id)}>
                {expanded ? 'Schritte ausblenden' : 'Schritte zeigen'}
              </button>
              <button type="button" className="cp-button" data-testid="recipe-remove" onClick={() => removeRecipe(ctx, r.id)}>
                Löschen
              </button>
            </div>
            {expanded && (
              <ol data-testid="recipe-steps" style={{ margin: '6px 0 0', paddingLeft: 20, fontSize: 12 }}>
                {r.steps.map((s, i) => (
                  <li key={i} style={{ overflowWrap: 'anywhere' }}>
                    <code>{s.tool}</code> <span style={{ color: 'var(--cp-muted)' }}>{JSON.stringify(s.input).slice(0, 200)}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
        );
      })}
    </div>
  );
}
