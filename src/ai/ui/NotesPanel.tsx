/** Erfahrungsbuch: Liste, Suche, Bearbeiten, Anpinnen, Bereich global/Welt, Import/Export. */
import { useEffect, useState, type KeyboardEvent } from 'react';
import { NOTE_KINDS, NOTE_LIMITS, type Note, type NoteKind, type NoteScope } from '../../../shared/notes';
import type { GameContext } from '../../core/context';
import { addNote, exportNotes, importNotes, listNotes, removeNote, updateNote, type NotesCtx } from '../notes';
import { LearnReport } from './LearnReport';
import { RecipesPanel } from './RecipesPanel';

const STATUS_LABEL: Record<Note['status'], string> = { neu: 'neu', bestaetigt: 'bestätigt', veraltet: 'veraltet' };

function download(text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'cloudparty-erfahrungsbuch.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface Draft {
  id: string | null;
  title: string;
  tip: string;
  tags: string;
  kind: NoteKind;
  scope: NoteScope;
}

export function NotesPanel({ ctx }: { ctx?: NotesCtx } = {}) {
  const [, force] = useState(0);
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<NoteScope | 'all'>('all');
  const [editing, setEditing] = useState<Draft | null>(null);
  const [message, setMessage] = useState('');
  useEffect(() => {
    if (!ctx) return;
    return ctx.bus.on('notes.changed', () => force((n) => n + 1));
  }, [ctx]);
  if (!ctx) return null;
  const q = query.trim().toLowerCase();
  const shown = listNotes(ctx, { scope, includeStale: true })
    .filter((n) => !q || `${n.title} ${n.tip} ${n.tags.join(' ')}`.toLowerCase().includes(q))
    .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.updated - a.updated);
  const refresh = () => force((n) => n + 1);
  const stop = (e: KeyboardEvent) => e.stopPropagation();

  const saveEdit = () => {
    if (!editing || !editing.title.trim() || !editing.tip.trim()) return setMessage('Titel und Tipp dürfen nicht leer sein.');
    const tags = editing.tags.split(',').map((t) => t.trim()).filter(Boolean);
    try {
      let merged = false;
      if (editing.id) updateNote(ctx, editing.id, { title: editing.title.trim(), tip: editing.tip.trim(), tags, kind: editing.kind });
      else merged = addNote(ctx, { title: editing.title.trim(), tip: editing.tip.trim(), tags, kind: editing.kind, scope: editing.scope, source: 'user' }).merged;
      setEditing(null);
      setMessage(merged ? 'In einen ähnlichen vorhandenen Tipp übernommen.' : '');
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    }
    refresh();
  };
  const onImport = async (file: File | undefined) => {
    if (!file) return;
    try {
      const r = importNotes(ctx, await file.text());
      setMessage(`${r.added} importiert, ${r.skipped} übersprungen.`);
    } catch (e) {
      setMessage(e instanceof Error ? e.message : String(e));
    }
    refresh();
  };

  return (
    <div className="ai-notes" data-testid="ai-notes" onKeyDown={stop} onKeyUp={stop}>
      <div className="cp-row">
        <input className="cp-input" data-testid="ai-notes-search" placeholder="Suchen …" value={query} onChange={(e) => setQuery(e.target.value)} />
        <select className="cp-input" data-testid="ai-notes-scope" value={scope} onChange={(e) => setScope(e.target.value as NoteScope | 'all')}>
          <option value="all">Alle</option>
          <option value="global">Global</option>
          <option value="world">Diese Welt</option>
        </select>
      </div>
      <div className="cp-row">
        <button type="button" className="cp-button" data-testid="ai-notes-new" onClick={() => setEditing({ id: null, title: '', tip: '', tags: '', kind: 'tip', scope: 'global' })}>
          Neuer Tipp
        </button>
        <button type="button" className="cp-button" data-testid="ai-notes-export" onClick={() => download(exportNotes(ctx))}>
          Exportieren
        </button>
        <label className="cp-button">
          Importieren
          <input type="file" accept="application/json,.json" hidden data-testid="ai-notes-import" onChange={(e) => { void onImport(e.target.files?.[0]); e.target.value = ''; }} />
        </label>
      </div>
      {message && (
        <div className="cp-muted" data-testid="ai-notes-message">
          {message}
        </div>
      )}
      {editing && (
        <div className="ai-note-edit" data-testid="ai-note-edit">
          <input className="cp-input" data-testid="ai-note-title" placeholder="Titel" maxLength={NOTE_LIMITS.title} value={editing.title} onChange={(e) => setEditing({ ...editing, title: e.target.value })} />
          <textarea className="cp-input" data-testid="ai-note-tip" placeholder="Tipp" maxLength={NOTE_LIMITS.tip} rows={3} value={editing.tip} onChange={(e) => setEditing({ ...editing, tip: e.target.value })} />
          <input className="cp-input" data-testid="ai-note-tags" placeholder="Schlagwörter, mit Komma getrennt" value={editing.tags} onChange={(e) => setEditing({ ...editing, tags: e.target.value })} />
          <div className="cp-row">
            <select className="cp-input" value={editing.kind} onChange={(e) => setEditing({ ...editing, kind: e.target.value as NoteKind })}>
              {NOTE_KINDS.map((k) => (
                <option key={k} value={k}>
                  {k}
                </option>
              ))}
            </select>
            {!editing.id && (
              <select className="cp-input" data-testid="ai-note-scope" value={editing.scope} onChange={(e) => setEditing({ ...editing, scope: e.target.value as NoteScope })}>
                <option value="global">Global</option>
                <option value="world">Diese Welt</option>
              </select>
            )}
            <button type="button" className="cp-button" data-testid="ai-note-save" onClick={saveEdit}>
              Speichern
            </button>
            <button type="button" className="cp-button" onClick={() => setEditing(null)}>
              Abbrechen
            </button>
          </div>
        </div>
      )}
      <ul className="ai-note-list" data-testid="ai-notes-list">
        {shown.length === 0 && <li className="cp-muted">Noch keine Tipps.</li>}
        {shown.map((n) => (
          <li key={n.id} className="ai-note" data-testid="ai-note">
            <div>
              <strong>
                {n.pinned ? '📌 ' : ''}
                {n.title}
              </strong>{' '}
              <span className="cp-muted">
                {n.scope === 'world' ? 'Welt' : 'global'} · {STATUS_LABEL[n.status]} · {n.kind}
              </span>
            </div>
            <div>{n.tip}</div>
            {n.tags.length > 0 && <div className="cp-muted">{n.tags.join(', ')}</div>}
            <div className="cp-muted">
              +{n.helpful} / −{n.unhelpful} · {n.uses}× genutzt
            </div>
            <div className="cp-row">
              <button type="button" className="cp-button" data-testid="ai-note-pin" onClick={() => { updateNote(ctx, n.id, { pinned: !n.pinned }); refresh(); }}>
                {n.pinned ? 'Lösen' : 'Anpinnen'}
              </button>
              <button type="button" className="cp-button" data-testid="ai-note-edit-btn" onClick={() => setEditing({ id: n.id, title: n.title, tip: n.tip, tags: n.tags.join(', '), kind: n.kind, scope: n.scope })}>
                Bearbeiten
              </button>
              <button type="button" className="cp-button" data-testid="ai-note-remove" onClick={() => { removeNote(ctx, n.id); refresh(); }}>
                Löschen
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Fenster „Erfahrungsbuch“: Tipps, Lernbericht und Rezepte. */
export function NotesBook({ ctx, onClose }: { ctx: GameContext; onClose: () => void }) {
  return (
    <div className="cp-modal-backdrop ai-modal-backdrop" data-testid="ai-book-dialog" onKeyDown={(e) => e.stopPropagation()} onKeyUp={(e) => e.stopPropagation()}>
      <div className="cp-modal ai-modal" role="dialog" aria-label="Erfahrungsbuch">
        <div className="cp-title">Erfahrungsbuch</div>
        <NotesPanel ctx={ctx} />
        <LearnReport ctx={ctx} />
        <RecipesPanel ctx={ctx} />
        <div className="cp-row">
          <button type="button" className="cp-button" data-testid="ai-book-close" onClick={onClose}>
            Schließen
          </button>
        </div>
      </div>
    </div>
  );
}
