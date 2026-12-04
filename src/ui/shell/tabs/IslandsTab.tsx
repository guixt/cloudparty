import { useEffect, useMemo, useRef, useState } from 'react';
import type { IslandSummary } from '../../../../shared/protocol';
import type { StoredWorldInfo } from '../../../core/context';
import { ApiError } from '../api';
import {
  META_LIMITS,
  allTags,
  filterIslands,
  loadAllIslandMeta,
  makeThumb,
  parseTags,
  saveIslandMeta,
  sortIslands,
  type IslandListEntry,
  type IslandMeta,
  type IslandSort,
} from '../islandMeta';
import { useShell, type Props } from '../types';

type View = 'kacheln' | 'liste';
const VIEW_KEY = 'cloudparty.islands.view';
const SORT_KEY = 'cloudparty.islands.sort';

function readPref<T extends string>(key: string, allowed: readonly T[], def: T): T {
  try {
    const v = localStorage.getItem(key) as T | null;
    return v && allowed.includes(v) ? v : def;
  } catch {
    return def;
  }
}
function writePref(key: string, v: string): void {
  try {
    localStorage.setItem(key, v);
  } catch {
    /* egal */
  }
}

export function IslandsTab({ shell }: Props) {
  const serverConfigured = !!shell.api;
  const serverOnline = useShell(shell, (s) => s.serverOnline);
  const localRevision = useShell(shell, (s) => s.localRevision);
  const current = useShell(shell, (s) => s.islandId);
  const [remote, setRemote] = useState<IslandSummary[] | null>(null);
  const [remoteError, setRemoteError] = useState<string | null>(null);
  const [local, setLocal] = useState<StoredWorldInfo[]>([]);
  const [meta, setMeta] = useState<Record<string, IslandMeta>>({});
  const [query, setQuery] = useState('');
  const [tag, setTag] = useState('');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [sort, setSort] = useState<IslandSort>(() => readPref(SORT_KEY, ['neu', 'alt', 'name', 'favorit'] as const, 'neu'));
  const [view, setView] = useState<View>(() => readPref(VIEW_KEY, ['kacheln', 'liste'] as const, 'kacheln'));
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    if (shell.api && serverOnline) {
      shell.api
        .listIslands()
        .then((list) => alive && (setRemote(list), setRemoteError(null)))
        .catch((e) => alive && setRemoteError(e instanceof ApiError ? e.message : 'Die Liste konnte nicht geladen werden.'));
    }
    return () => {
      alive = false;
    };
  }, [shell, serverOnline]);
  useEffect(() => {
    let alive = true;
    shell.ctx.persistence
      .list()
      .then((list) => alive && setLocal(list))
      .catch(() => alive && setLocal([]));
    loadAllIslandMeta()
      .then((m) => alive && setMeta(m))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [shell, localRevision]);

  const localEntries: IslandListEntry[] = useMemo(() => local.map((i) => ({ id: i.id, name: i.name || i.id, updatedAt: i.updatedAt, source: 'local' })), [local]);
  const remoteEntries: IslandListEntry[] = useMemo(
    () => (remote ?? []).map((i) => ({ id: i.id, name: i.name, detail: `von ${i.ownerName} · ${i.online} online`, source: 'server' })),
    [remote],
  );
  const filter = { query, tag: tag || undefined, favoritesOnly };
  const shownLocal = sortIslands(filterIslands(localEntries, meta, filter), meta, sort);
  const shownRemote = sortIslands(filterIslands(remoteEntries, meta, filter), meta, sort === 'alt' || sort === 'neu' ? 'name' : sort);
  const tags = allTags(meta, [...localEntries, ...remoteEntries].map((e) => e.id));
  const filtering = !!query || !!tag || favoritesOnly;

  const updateMeta = async (id: string, patch: IslandMeta) => {
    const saved = await saveIslandMeta(id, { ...(meta[id] ?? {}), ...patch });
    setMeta((m) => ({ ...m, [id]: saved }));
  };

  const renderEntry = (e: IslandListEntry) => (
    <IslandCard
      key={`${e.source}:${e.id}`}
      shell={shell}
      entry={e}
      meta={meta[e.id] ?? {}}
      current={e.id === current}
      view={view}
      open={openId === `${e.source}:${e.id}`}
      onToggle={() => setOpenId((o) => (o === `${e.source}:${e.id}` ? null : `${e.source}:${e.id}`))}
      onMeta={(patch) => updateMeta(e.id, patch)}
      onTag={(t) => setTag(t)}
    />
  );

  return (
    <>
      <div className="cpi-toolbar">
        <input className="cp-input cpi-search" placeholder="Suchen (Name, Notizen, Schlagwörter) …" value={query} onChange={(e) => setQuery(e.target.value)} data-testid="islands-search" />
        <select
          className="cp-select"
          value={sort}
          onChange={(e) => {
            setSort(e.target.value as IslandSort);
            writePref(SORT_KEY, e.target.value);
          }}
          data-testid="islands-sort"
          title="Sortierung"
        >
          <option value="neu">Zuletzt geändert</option>
          <option value="alt">Älteste zuerst</option>
          <option value="name">Name A–Z</option>
          <option value="favorit">Favoriten zuerst</option>
        </select>
        <div className="cpi-seg" role="group" aria-label="Ansicht">
          {(['kacheln', 'liste'] as const).map((v) => (
            <button
              key={v}
              className={`cpi-seg-btn${view === v ? ' cpi-seg-on' : ''}`}
              onClick={() => {
                setView(v);
                writePref(VIEW_KEY, v);
              }}
              data-testid={`islands-view-${v}`}
              title={v === 'kacheln' ? 'Kacheln' : 'Liste'}
            >
              {v === 'kacheln' ? '▦' : '☰'}
            </button>
          ))}
        </div>
      </div>
      <div className="cpi-chips">
        <button className={`cpi-chip${favoritesOnly ? ' cpi-chip-on' : ''}`} onClick={() => setFavoritesOnly((f) => !f)} data-testid="islands-fav-filter">
          ★ Favoriten
        </button>
        {tags.slice(0, 16).map(({ tag: t, count }) => (
          <button key={t} className={`cpi-chip${tag === t ? ' cpi-chip-on' : ''}`} onClick={() => setTag((x) => (x === t ? '' : t))} data-testid={`islands-tag-${t}`}>
            #{t} <span className="cp-muted">{count}</span>
          </button>
        ))}
        {filtering && (
          <button
            className="cpi-chip"
            onClick={() => {
              setQuery('');
              setTag('');
              setFavoritesOnly(false);
            }}
          >
            Filter zurücksetzen
          </button>
        )}
      </div>

      <h3 className="cp-heading">Lokal gespeichert <span className="cp-muted cps-small">{filtering ? `${shownLocal.length} von ${local.length}` : local.length}</span></h3>
      {local.length === 0 && <p className="cp-muted">Keine lokalen Inseln gespeichert.</p>}
      {local.length > 0 && shownLocal.length === 0 && <p className="cp-muted">Keine Insel passt zum Filter.</p>}
      <ul className={view === 'kacheln' ? 'cpi-grid' : 'cps-list'} data-testid="local-islands">
        {shownLocal.map(renderEntry)}
      </ul>

      <h3 className="cp-heading cps-gap">Inseln auf dem Server</h3>
      {!serverConfigured && <p className="cp-muted">Du spielst offline. Server-Inseln sind nicht verfügbar.</p>}
      {serverConfigured && !serverOnline && <p className="cp-muted">Der Server ist gerade nicht erreichbar.</p>}
      {remoteError && <p className="cps-error">{remoteError}</p>}
      {serverOnline && remote && remote.length === 0 && <p className="cp-muted">Noch keine Inseln.</p>}
      <ul className={view === 'kacheln' ? 'cpi-grid' : 'cps-list'} data-testid="server-islands">
        {shownRemote.map(renderEntry)}
      </ul>
    </>
  );
}

interface CardProps extends Props {
  entry: IslandListEntry;
  meta: IslandMeta;
  current: boolean;
  view: View;
  open: boolean;
  onToggle(): void;
  onMeta(patch: IslandMeta): Promise<void>;
  onTag(tag: string): void;
}

function IslandCard({ shell, entry, meta, current, view, open, onToggle, onMeta, onTag }: CardProps) {
  const [confirm, setConfirm] = useState(false);
  const local = entry.source === 'local';
  const date = entry.updatedAt ? new Date(entry.updatedAt).toLocaleString('de-DE', { dateStyle: 'short', timeStyle: 'short' }) : '';
  const id = entry.id;
  return (
    <li className={`${view === 'kacheln' ? 'cpi-card' : 'cps-item cpi-row'}${current ? ' cpi-current' : ''}${open ? ' cpi-open' : ''}`} data-testid={`island-${id}`}>
      {view === 'kacheln' && !open && (
        <button className="cpi-thumb" onClick={onToggle} title="Details">
          {meta.thumb ? <img src={meta.thumb} alt="" /> : <span className="cpi-thumb-empty">Kein Bild</span>}
        </button>
      )}
      {view === 'liste' && meta.thumb && <img className="cpi-mini" src={meta.thumb} alt="" />}
      <div className="cps-item-main cpi-main">
        <strong title={entry.name}>
          {meta.favorite ? '★ ' : ''}
          {entry.name}
          {current ? <span className="cpi-badge">offen</span> : null}
        </strong>
        <span className="cp-muted cps-small">{entry.detail ?? date}</span>
        {meta.tags && meta.tags.length > 0 && (
          <span className="cpi-tags">
            {meta.tags.map((t) => (
              <button key={t} className="cpi-tag" onClick={() => onTag(t)}>
                #{t}
              </button>
            ))}
          </span>
        )}
        {view === 'kacheln' && meta.notes && !open && <span className="cpi-note-preview cps-small">{meta.notes}</span>}
      </div>
      <div className="cp-row cpi-actions">
        <button
          className="cp-button cp-button-primary"
          data-testid={`${local ? 'open' : 'visit'}-${id}`}
          onClick={() => void shell.visit(id)}
        >
          {current ? 'Hier' : local ? 'Öffnen' : 'Besuchen'}
        </button>
        <button className="cp-button" onClick={onToggle} data-testid={`details-${id}`}>
          {open ? 'Zu' : 'Details'}
        </button>
        {local &&
          (confirm ? (
            <button
              className="cp-button cp-button-danger"
              data-testid={`delete-confirm-${id}`}
              onClick={() => {
                setConfirm(false);
                void shell.deleteLocal(id);
              }}
            >
              Wirklich löschen?
            </button>
          ) : (
            <button className="cp-button cp-button-danger" data-testid={`delete-${id}`} onClick={() => setConfirm(true)}>
              Löschen
            </button>
          ))}
      </div>
      {open && <IslandDetails shell={shell} entry={entry} meta={meta} current={current} onMeta={onMeta} />}
    </li>
  );
}

function IslandDetails({ shell, entry, meta, current, onMeta }: Props & { entry: IslandListEntry; meta: IslandMeta; current: boolean; onMeta(patch: IslandMeta): Promise<void> }) {
  const [name, setName] = useState(entry.name);
  const [notes, setNotes] = useState(meta.notes ?? '');
  const [tags, setTags] = useState((meta.tags ?? []).join(', '));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const local = entry.source === 'local';
  const dirty = name.trim() !== entry.name || notes !== (meta.notes ?? '') || tags !== (meta.tags ?? []).join(', ');

  const setThumb = async (src: Blob | string | null) => {
    setBusy(true);
    setMsg(null);
    try {
      await onMeta({ thumb: src ? await makeThumb(src) : undefined });
      setMsg(src ? 'Bild gespeichert.' : 'Bild entfernt.');
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Bild konnte nicht gespeichert werden.');
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await onMeta({ notes, tags: parseTags(tags) });
      if (local && name.trim() && name.trim() !== entry.name) await shell.renameLocal(entry.id, name);
      setMsg('Gespeichert.');
    } catch {
      setMsg('Speichern fehlgeschlagen.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="cpi-details" data-testid={`island-details-${entry.id}`} onKeyDown={(e) => e.stopPropagation()} onKeyUp={(e) => e.stopPropagation()}>
      <div className="cpi-details-img">
        {meta.thumb ? <img src={meta.thumb} alt={`Vorschau von ${entry.name}`} /> : <div className="cpi-thumb-empty cpi-big">Noch kein Bild</div>}
        <div className="cp-row cpi-wrap">
          <button className="cp-button" disabled={busy} onClick={() => fileRef.current?.click()} data-testid={`thumb-upload-${entry.id}`}>
            Bild hochladen
          </button>
          {current && (
            <button
              className="cp-button"
              disabled={busy}
              onClick={() => {
                const shot = shell.captureCurrentView();
                if (shot) void setThumb(shot);
                else setMsg('Die Ansicht konnte nicht aufgenommen werden.');
              }}
              data-testid={`thumb-capture-${entry.id}`}
              title="Nimmt die aktuelle Ansicht dieser Insel auf (Menü verdeckt sie nicht)"
            >
              Aktuelle Ansicht
            </button>
          )}
          {meta.thumb && (
            <button className="cp-button" disabled={busy} onClick={() => void setThumb(null)}>
              Bild entfernen
            </button>
          )}
          <button
            className={`cp-button${meta.favorite ? ' cp-button-primary' : ''}`}
            disabled={busy}
            onClick={() => void onMeta({ favorite: !meta.favorite })}
            data-testid={`fav-${entry.id}`}
          >
            {meta.favorite ? '★ Favorit' : '☆ Favorit'}
          </button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          data-testid={`thumb-file-${entry.id}`}
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void setThumb(f);
          }}
        />
      </div>
      <div className="cpi-details-form">
        <label className="cp-label">
          Name
          <input className="cp-input" value={name} maxLength={80} disabled={!local} onChange={(e) => setName(e.target.value)} data-testid={`rename-${entry.id}`} />
        </label>
        {!local && <span className="cp-muted cps-small">Server-Inseln benennt der Besitzer unter „Diese Insel“ um.</span>}
        <label className="cp-label">
          Schlagwörter (mit Komma getrennt)
          <input className="cp-input" value={tags} placeholder="z. B. hotel, test, rund" onChange={(e) => setTags(e.target.value)} data-testid={`tags-${entry.id}`} />
        </label>
        <label className="cp-label">
          Notizen
          <textarea className="cp-textarea cpi-notes" value={notes} maxLength={META_LIMITS.notes} rows={4} onChange={(e) => setNotes(e.target.value)} data-testid={`notes-${entry.id}`} />
        </label>
        <div className="cp-row">
          <button className="cp-button cp-button-primary" disabled={busy || !dirty} onClick={() => void save()} data-testid={`save-meta-${entry.id}`}>
            Speichern
          </button>
          {msg && <span className="cp-muted cps-small">{msg}</span>}
        </div>
        <span className="cp-muted cps-small">
          id: <span className="cps-id">{entry.id}</span>
        </span>
      </div>
    </div>
  );
}
