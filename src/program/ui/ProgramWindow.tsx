/** Fenster „Programme“: Liste, Stellschrauben, Quelltext, Funktionen, Protokoll. */
import { autocompletion, type CompletionContext, type CompletionResult } from '@codemirror/autocomplete';
import { indentWithTab } from '@codemirror/commands';
import { javascript, javascriptLanguage } from '@codemirror/lang-javascript';
import { EditorState } from '@codemirror/state';
import { oneDark } from '@codemirror/theme-one-dark';
import { EditorView, keymap } from '@codemirror/view';
import { basicSetup } from 'codemirror';
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from 'react';
import { useStore } from 'zustand';
import { PROGRAM_LIMITS, objectId, parseObjects, type ParamValue, type ProgramParam, type ProgramSpec } from '../../../shared/program';
import type { PanelProps } from '../../core/ui';
import { bringToFront, useWindowZ } from '../../core/windowStack';
import { buildProgram, freeProgramId, getPrograms, putProgram, removeProgram, type BuildReport } from '../apply';
import { PROGRAM_BASICS, PROGRAM_DOCS } from '../docs';
import { programEnvironment } from '../environment';
import { SAMPLES, type Sample } from './samples';
import { closePrograms, programUi } from './state';

type Tab = 'werte' | 'code' | 'hilfe';
const WINDOW_ID = 'programme';
const COMPLETIONS = PROGRAM_DOCS.flatMap((s) => s.fns.map((f) => ({ label: f.name, detail: s.title, info: `${f.sig}\n${f.text}`, type: 'function' })));

function complete(context: CompletionContext): CompletionResult | null {
  const word = context.matchBefore(/\w*/);
  if (!word || (word.from === word.to && !context.explicit) || context.state.sliceDoc(Math.max(0, word.from - 1), word.from) === '.') return null;
  return { from: word.from, options: COMPLETIONS, validFor: /^\w*$/ };
}

function Code({ value, onChange }: { value: string; onChange(v: string): void }) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const change = useRef(onChange);
  change.current = onChange;
  useEffect(() => {
    if (!host.current) return;
    const v = new EditorView({
      parent: host.current,
      state: EditorState.create({
        doc: value,
        extensions: [
          basicSetup, keymap.of([indentWithTab]), javascript(), javascriptLanguage.data.of({ autocomplete: complete }), autocompletion({ icons: false }), oneDark, EditorView.lineWrapping,
          EditorView.theme({ '&': { height: '100%', fontSize: '12.5px' }, '.cm-scroller': { fontFamily: "ui-monospace, 'Cascadia Code', Consolas, Menlo, monospace", overflow: 'auto' } }),
          EditorView.updateListener.of((u) => { if (u.docChanged) change.current(u.state.doc.toString()); }),
        ],
      }),
    });
    view.current = v;
    return () => { v.destroy(); view.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Änderung von außen (anderes Programm, KI, Undo)
  useEffect(() => {
    const v = view.current;
    if (v && v.state.doc.toString() !== value) v.dispatch({ changes: { from: 0, to: v.state.doc.length, insert: value } });
  }, [value]);
  return <div ref={host} className="pg-code" data-testid="program-code" />;
}

function ParamRow({ p, value, onChange, onDone }: { p: ProgramParam; value: ParamValue; onChange(v: ParamValue): void; onDone(): void }) {
  const id = `pg-param-${p.name}`;
  const range = p.type === 'number' && p.min !== undefined && p.max !== undefined;
  return (
    <div className="pg-param">
      <label htmlFor={id}>{p.label}</label>
      {p.type === 'boolean' && <input id={id} type="checkbox" checked={value === true} onChange={(e) => { onChange(e.target.checked); onDone(); }} />}
      {p.type === 'color' && <input id={id} type="color" value={String(value)} onChange={(e) => onChange(e.target.value)} onBlur={onDone} />}
      {p.type === 'text' && <input id={id} className="cp-input" maxLength={PROGRAM_LIMITS.text} value={String(value)} onChange={(e) => onChange(e.target.value)} onBlur={onDone} />}
      {p.type === 'choice' && (
        <select id={id} className="cp-input" value={String(value)} onChange={(e) => { onChange(e.target.value); onDone(); }}>
          {p.options?.map((o) => <option key={o}>{o}</option>)}
        </select>
      )}
      {p.type === 'number' && (
        <span className="pg-number">
          {range && <input aria-label={`${p.label} (Regler)`} type="range" min={p.min} max={p.max} step={p.step ?? (Number.isInteger(p.default) && Number.isInteger(p.min) ? 1 : 0.1)} value={Number(value)} onChange={(e) => onChange(Number(e.target.value))} onPointerUp={onDone} onKeyUp={onDone} />}
          <input id={id} className="cp-input" type="number" min={p.min} max={p.max} step={p.step ?? 'any'} value={Number(value)} onChange={(e) => e.target.value !== '' && onChange(Number(e.target.value))} onBlur={onDone} />
        </span>
      )}
      <button type="button" className="pg-reset" title="Standardwert" aria-label={`${p.label} auf Standard`} disabled={value === p.default} onClick={() => { onChange(p.default); onDone(); }}>↺</button>
    </div>
  );
}

const de = (n: number) => n.toLocaleString('de-DE');
function reportText(r: BuildReport, dry: boolean): { error: boolean; lines: string[] } {
  if (!r.ok) return { error: true, lines: [r.error, ...r.log] };
  const { plan, result } = r;
  const kept = plan.kept.length + plan.keptDeleted;
  return {
    error: false,
    lines: [
      dry ? `Probelauf: ${de(result.entities.length)} Objekte, nichts geändert.` : `Fertig: ${de(result.entities.length)} Objekte (${de(plan.add.length)} neu, ${de(plan.update.length)} geändert, ${de(plan.remove.length)} entfernt).`,
      ...(kept > 0 ? [`${de(kept)} von Hand geänderte Teile blieben, wie sie sind.`] : []),
      ...r.warnings.map((w) => `Hinweis: ${w}`),
      ...result.log,
    ],
  };
}

const draftKey = (p: ProgramSpec) => JSON.stringify([p.name, p.source, p.values, p.seed, p.pos, p.rotY]);

export default function ProgramWindow({ ctx }: PanelProps) {
  const zIndex = useWindowZ(WINDOW_ID);
  const canBuild = useStore(ctx.store, (s) => s.canBuild);
  const raw = useStore(ctx.store, (s) => s.world.extensions?.['cloudparty.programs']);
  const programs = useMemo(() => getPrograms(ctx), [ctx, raw]);
  const id = useStore(programUi, (s) => s.id);
  const saved = programs.find((p) => p.id === id);
  const [draft, setDraft] = useState<ProgramSpec | null>(saved ?? null);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const [tab, setTab] = useState<Tab>('werte');
  const [auto, setAuto] = useState(true);
  const [overwrite, setOverwrite] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [report, setReport] = useState<{ error: boolean; lines: string[] } | null>(null);
  const [removing, setRemoving] = useState(false);
  const [picker, setPicker] = useState(programs.length === 0);
  const [query, setQuery] = useState('');
  const [rect, setRect] = useState(() => { const w = Math.min(560, window.innerWidth - 24); const h = Math.min(660, window.innerHeight - 84 - (document.querySelector<HTMLElement>('[data-slot="toolbar"]')?.offsetHeight ?? 52)); return { x: Math.max(0, window.innerWidth - w - 16), y: 64, w, h }; });

  // Anderes Programm gewählt oder von außen geändert (KI, Undo): Entwurf erneuern
  const seen = useRef<string | null>(saved ? draftKey(saved) : null);
  useEffect(() => {
    const key = saved ? draftKey(saved) : null;
    const d = draftRef.current;
    if (saved && (d?.id !== saved.id || (key !== seen.current && draftKey(d) === seen.current))) setDraft(saved);
    else if (!saved && d && programs.length > 0 && !programs.some((p) => p.id === d.id) && d.run) setDraft(null);
    if (saved) seen.current = key;
  }, [saved, programs]);
  useEffect(() => { if (!id && programs[0]) programUi.setState({ id: programs[0].id }); }, [id, programs]);
  useEffect(() => ctx.bus.on('program.progress', ({ text }) => setProgress(text)), [ctx]);
  useEffect(() => setRemoving(false), [id]);

  const dirty = !!draft && (!saved || draftKey(draft) !== draftKey(saved));
  const run = useCallback(async (dry: boolean, spec = draftRef.current) => {
    if (!spec) return;
    setReport(null);
    const r = await buildProgram(ctx, spec, { dry, overwrite, environment: programEnvironment });
    setReport(reportText(r, dry));
    if (r.ok) {
      setDraft((d) => (d && d.id === spec.id && d.source === spec.source ? { ...d, params: r.spec.params, ...(dry ? {} : { run: r.spec.run }) } : d));
      if (!dry) { programUi.setState({ id: spec.id }); setOverwrite(false); }
    }
  }, [ctx, overwrite]);

  const patch = (p: Partial<ProgramSpec>) => setDraft((d) => { const next = d ? { ...d, ...p } : d; draftRef.current = next; return next; });
  const settle = () => { const d = draftRef.current; if (auto && d?.run && !progress && canBuild && draftKey(d) !== seen.current) void run(false, d); };
  const create = (s: Sample) => {
    const name = s.id === 'leer' ? 'Neues Programm' : s.name;
    const feet = ctx.localAvatar?.presence?.position;
    const at = programs.length > 0 && feet ? [Math.round(feet[0]), 0, Math.round(feet[2])] : [0, 0, 0];
    const spec: ProgramSpec = { id: freeProgramId(programs, name), name, source: s.source, params: [], values: {}, seed: 1, pos: at as [number, number, number], rotY: 0 };
    seen.current = null;
    programUi.setState({ id: spec.id });
    setDraft(spec);
    setPicker(false);
    setReport(null);
    setTab(s.id === 'leer' ? 'code' : 'werte');
    void run(true, spec);
  };
  const drop = async (keepObjects: boolean) => {
    setRemoving(false);
    if (!draft) return;
    if (saved) {
      const r = await removeProgram(ctx, draft.id, { keepObjects });
      if ('error' in r) { setReport({ error: true, lines: [r.error] }); return; }
      setReport({ error: false, lines: [keepObjects ? 'Programm gelöscht, die Objekte bleiben stehen.' : `${de(r.removed)} Objekte entfernt.${r.kept ? ` ${de(r.kept)} von Hand geänderte stehen noch.` : ''}`] });
    }
    setDraft(null);
    seen.current = null;
    programUi.setState({ id: null });
  };
  const select = () => {
    if (!draft) return;
    const { entities, selectMany } = ctx.store.getState();
    selectMany([...parseObjects(saved?.run).keys()].map((k) => objectId(draft.id, k)).filter((k) => entities[k]));
  };

  const drag = useRef<{ kind: 'move' | 'size'; px: number; py: number; r: typeof rect } | null>(null);
  const start = (kind: 'move' | 'size') => (e: ReactPointerEvent) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest('button, input, select')) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { kind, px: e.clientX, py: e.clientY, r: rect };
  };
  const during = (e: ReactPointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const [dx, dy] = [e.clientX - d.px, e.clientY - d.py];
    if (d.kind === 'move') setRect({ ...d.r, x: Math.min(Math.max(d.r.x + dx, 80 - d.r.w), window.innerWidth - 80), y: Math.min(Math.max(d.r.y + dy, 0), window.innerHeight - 40) });
    else setRect({ ...d.r, w: Math.max(380, d.r.w + dx), h: Math.max(340, d.r.h + dy) });
  };
  const end = () => { drag.current = null; };
  // Kürzel der Welt dürfen beim Tippen nicht auslösen
  const onKey = (e: ReactKeyboardEvent) => {
    e.stopPropagation();
    if (e.type === 'keydown' && (e.ctrlKey || e.metaKey) && e.key === 'Enter' && canBuild && !progress) { e.preventDefault(); void run(false); }
  };
  const busy = progress !== null;
  const needle = query.trim().toLowerCase();

  return (
    <div className="cp-panel pg-window" data-testid="program-window" style={{ left: rect.x, top: rect.y, width: rect.w, height: rect.h, zIndex }} onPointerDownCapture={() => bringToFront(WINDOW_ID)} onKeyDown={onKey} onKeyUp={onKey} onKeyPress={onKey}>
      <div className="pg-titlebar" onPointerDown={start('move')} onPointerMove={during} onPointerUp={end} onPointerCancel={end}>
        <span className="cp-title pg-title">Bauprogramme</span>
        <button type="button" className="cp-button" aria-label="Schließen" data-testid="program-close" onClick={closePrograms}>Schließen</button>
      </div>
      <div className="pg-list">
        {programs.map((p) => (
          <button key={p.id} type="button" className={`cp-button ${p.id === draft?.id ? 'cp-button-active' : ''}`} onClick={() => { programUi.setState({ id: p.id }); setPicker(false); setReport(null); }}>{p.name}</button>
        ))}
        {draft && !saved && <button type="button" className="cp-button cp-button-active">{draft.name}</button>}
        <button type="button" className={`cp-button ${picker ? 'cp-button-active' : ''}`} data-testid="program-new" disabled={programs.length >= PROGRAM_LIMITS.programs} onClick={() => setPicker(!picker)}>+ Neu</button>
      </div>

      {(picker || !draft) && (
        <div className="pg-pane" data-testid="program-samples">
          <p className="cp-muted pg-hint">Ein Bauprogramm beschreibt einen ganzen Bau in wenigen Zeilen und lässt sich danach mit Reglern verändern. Beginne mit einer Vorlage oder bitte die KI darum („Baue mir ein Haus mit acht Zimmern“).</p>
          {SAMPLES.map((s) => (
            <button key={s.id} type="button" className="pg-sample" data-testid={`program-sample-${s.id}`} onClick={() => create(s)}><strong>{s.name}</strong><span className="cp-muted">{s.text}</span></button>
          ))}
        </div>
      )}

      {draft && !picker && (
        <>
          <div className="pg-tabs" role="tablist">
            {([['werte', 'Einstellungen'], ['code', 'Programm'], ['hilfe', 'Funktionen']] as const).map(([t, label]) => (
              <button key={t} type="button" role="tab" aria-selected={tab === t} data-testid={`program-tab-${t}`} className={`cp-button ${tab === t ? 'cp-button-active' : ''}`} onClick={() => setTab(t)}>{label}</button>
            ))}
            <span className={`pg-dirty ${dirty ? 'pg-dirty-on' : ''}`}>{!saved?.run ? 'noch nicht gebaut' : dirty ? 'geändert' : `${de(parseObjects(saved.run).size)} Objekte`}</span>
          </div>
          {tab === 'werte' && (
            <div className="pg-pane" data-testid="program-params">
              <div className="pg-param"><label htmlFor="pg-name">Name</label><input id="pg-name" className="cp-input" maxLength={PROGRAM_LIMITS.name} value={draft.name} onChange={(e) => patch({ name: e.target.value })} onBlur={() => { const d = draftRef.current; if (d && !d.name.trim()) patch({ name: d.id }); }} /></div>
              {draft.params.map((p) => (
                <ParamRow key={p.name} p={p} value={draft.values[p.name] ?? p.default} onDone={settle}
                  onChange={(v) => { const values = { ...draft.values, [p.name]: v }; if (v === p.default) delete values[p.name]; patch({ values }); }} />
              ))}
              {draft.params.length === 0 && <p className="cp-muted pg-hint">Dieses Programm hat keine eigenen Regler. Im Quelltext legt <code>param(&apos;anzahl&apos;, 6, {'{ min: 1, max: 20 }'})</code> einen an.</p>}
              <h4 className="pg-h">Lage</h4>
              <div className="pg-place">
                {(['x', 'y', 'z'] as const).map((axis, i) => (
                  <label key={axis}>{axis}<input className="cp-input" type="number" step={0.5} value={draft.pos[i]} onChange={(e) => { if (e.target.value === '') return; const pos = [...draft.pos] as ProgramSpec['pos']; pos[i] = Math.max(-PROGRAM_LIMITS.maxCoordinate, Math.min(PROGRAM_LIMITS.maxCoordinate, Number(e.target.value))); patch({ pos }); }} onBlur={settle} /></label>
                ))}
                <label>Drehung<input className="cp-input" type="number" step={15} value={draft.rotY} onChange={(e) => e.target.value !== '' && patch({ rotY: Number(e.target.value) })} onBlur={settle} /></label>
                <label>Zufall<input className="cp-input" type="number" step={1} value={draft.seed} onChange={(e) => e.target.value !== '' && patch({ seed: Math.trunc(Number(e.target.value)) })} onBlur={settle} /></label>
                <button type="button" className="cp-button" title="Anderer Zufall: Bäume, Farben und Möbel fallen anders aus" onClick={() => { patch({ seed: Math.floor(Math.random() * 9999) + 1 }); settle(); }}>Würfeln</button>
              </div>
              <label className="pg-check"><input type="checkbox" checked={auto} onChange={(e) => setAuto(e.target.checked)} /> Änderungen hier sofort bauen</label>
              <label className="pg-check"><input type="checkbox" data-testid="program-overwrite" checked={overwrite} onChange={(e) => setOverwrite(e.target.checked)} /> Beim nächsten Bau auch von Hand geänderte Teile ersetzen</label>
            </div>
          )}
          <div className="pg-code-wrap" style={{ display: tab === 'code' ? 'flex' : 'none' }}><Code value={draft.source} onChange={(source) => { if (draftRef.current && draftRef.current.source !== source) patch({ source }); }} /></div>
          {tab === 'hilfe' && (
            <div className="pg-pane" data-testid="program-help">
              <input className="cp-input" placeholder="Funktion suchen, z. B. Baum, Treppe, param" aria-label="Funktion suchen" value={query} onChange={(e) => setQuery(e.target.value)} />
              {!needle && <pre className="pg-basics">{PROGRAM_BASICS}</pre>}
              {PROGRAM_DOCS.map((s) => {
                const fns = s.fns.filter((f) => !needle || `${s.title} ${f.sig} ${f.text}`.toLowerCase().includes(needle));
                return fns.length === 0 ? null : (
                  <section key={s.id}><h4 className="pg-h">{s.title}</h4>{!needle && s.intro && <p className="cp-muted pg-hint">{s.intro}</p>}{fns.map((f) => <div key={f.sig} className="pg-fn"><code>{f.sig}</code><span className="cp-muted">{f.text}</span></div>)}</section>
                );
              })}
            </div>
          )}
          {removing && (
            <div className="pg-confirm" role="alertdialog">
              <span>„{draft.name}“ löschen?</span>
              <button type="button" className="cp-button" data-testid="program-remove-all" onClick={() => void drop(false)}>Mit allen Objekten</button>
              {saved && <button type="button" className="cp-button" onClick={() => void drop(true)}>Nur das Programm</button>}
              <button type="button" className="cp-button" onClick={() => setRemoving(false)}>Abbrechen</button>
            </div>
          )}
          <div className="pg-actions">
            <button type="button" className="cp-button cp-button-primary" data-testid="program-run" disabled={busy || !canBuild} title="Strg+Eingabe" onClick={() => void run(false)}>{saved?.run ? 'Neu bauen' : 'Bauen'}</button>
            <button type="button" className="cp-button" data-testid="program-dry" disabled={busy} title="Rechnet nur und zeigt Hinweise" onClick={() => void run(true)}>Prüfen</button>
            {dirty && saved && <button type="button" className="cp-button" disabled={!canBuild} title="Speichert das Programm, ohne zu bauen" onClick={() => putProgram(ctx, { ...draft, ...(saved.run ? { run: saved.run } : {}) }, true)}>Nur speichern</button>}
            {saved?.run && <button type="button" className="cp-button" onClick={select}>Auswählen</button>}
            <span className="pg-spacer" />
            <button type="button" className="cp-button" data-testid="program-remove" disabled={busy || !canBuild} onClick={() => (saved ? setRemoving(true) : void drop(false))}>Löschen</button>
          </div>
        </>
      )}
      {(busy || report) && (
        <div className={`pg-log ${report?.error ? 'pg-log-error' : ''}`} role="status" data-testid="program-log">
          {busy ? `Läuft: ${progress}` : report?.lines.map((l, i) => <div key={i}>{l}</div>)}
        </div>
      )}
      <div className="pg-resize" onPointerDown={start('size')} onPointerMove={during} onPointerUp={end} onPointerCancel={end} />
    </div>
  );
}
