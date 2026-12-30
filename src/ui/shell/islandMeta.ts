/**
 * Zusatzangaben zu Inseln für die Inselverwaltung: Vorschaubild, Notizen, Schlagwörter, Favorit.
 * Liegen getrennt von der Weltdatei (die bleibt klein und wird nicht mit Bildern synchronisiert),
 * je Insel-id in IndexedDB (Datenbank „cloudparty-meta“), Ersatz: localStorage. Gilt für lokale und Server-Inseln.
 */
export interface IslandMeta {
  notes?: string;
  tags?: string[];
  favorite?: boolean;
  /** Vorschaubild als JPEG-Daten-URL (klein, ≤ THUMB_MAX_BYTES). */
  thumb?: string;
  updatedAt?: number;
}

export const META_LIMITS = { notes: 4000, tags: 12, tagLength: 30, thumbWidth: 480, thumbHeight: 270, thumbMaxBytes: 200_000 } as const;
const DB = 'cloudparty-meta';
const STORE = 'islands';
const LS_KEY = 'cloudparty.islandMeta';

/** Bereinigt eine Eingabe (Länge, Steuerzeichen, Schlagwörter klein und eindeutig). */
export function cleanMeta(raw: IslandMeta): IslandMeta {
  const out: IslandMeta = {};
  if (typeof raw.notes === 'string' && raw.notes.trim()) out.notes = raw.notes.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').slice(0, META_LIMITS.notes);
  if (Array.isArray(raw.tags)) {
    const tags = [...new Set(raw.tags.map((t) => String(t).trim().toLowerCase().slice(0, META_LIMITS.tagLength)).filter(Boolean))];
    if (tags.length > 0) out.tags = tags.slice(0, META_LIMITS.tags);
  }
  if (raw.favorite) out.favorite = true;
  if (typeof raw.thumb === 'string' && raw.thumb.startsWith('data:image/') && raw.thumb.length <= META_LIMITS.thumbMaxBytes * 1.4) out.thumb = raw.thumb;
  out.updatedAt = Date.now();
  return out;
}

/** Schlagwörter aus einer Eingabe wie „hotel, test, rund“. */
export function parseTags(text: string): string[] {
  return text.split(/[,;]/).map((t) => t.trim()).filter(Boolean);
}

interface Backend {
  all(): Promise<Record<string, IslandMeta>>;
  put(id: string, meta: IslandMeta | null): Promise<void>;
}

function localBackend(): Backend {
  const read = (): Record<string, IslandMeta> => {
    try {
      const v = JSON.parse(localStorage.getItem(LS_KEY) ?? '{}');
      return v && typeof v === 'object' ? v : {};
    } catch {
      return {};
    }
  };
  return {
    async all() {
      return read();
    },
    async put(id, meta) {
      const all = read();
      if (meta) all[id] = meta;
      else delete all[id];
      try {
        localStorage.setItem(LS_KEY, JSON.stringify(all));
      } catch {
        // Speicher voll: Bild weglassen und erneut versuchen.
        if (meta?.thumb) {
          all[id] = { ...meta, thumb: undefined };
          localStorage.setItem(LS_KEY, JSON.stringify(all));
        }
      }
    },
  };
}

function idbBackend(db: IDBDatabase): Backend {
  const req = <T,>(r: IDBRequest<T>) => new Promise<T>((res, rej) => ((r.onsuccess = () => res(r.result)), (r.onerror = () => rej(r.error))));
  return {
    async all() {
      const s = db.transaction(STORE, 'readonly').objectStore(STORE);
      const [keys, values] = await Promise.all([req(s.getAllKeys()), req(s.getAll())]);
      const out: Record<string, IslandMeta> = {};
      keys.forEach((k, i) => (out[String(k)] = values[i] as IslandMeta));
      return out;
    },
    async put(id, meta) {
      const tx = db.transaction(STORE, 'readwrite');
      const s = tx.objectStore(STORE);
      if (meta) s.put(meta, id);
      else s.delete(id);
      await new Promise<void>((res, rej) => ((tx.oncomplete = () => res()), (tx.onerror = () => rej(tx.error))));
    },
  };
}

let backend: Promise<Backend> | null = null;
function getBackend(): Promise<Backend> {
  if (!backend) {
    backend = new Promise<Backend>((resolve) => {
      if (typeof indexedDB === 'undefined') return resolve(localBackend());
      try {
        const r = indexedDB.open(DB, 1);
        r.onupgradeneeded = () => {
          if (!r.result.objectStoreNames.contains(STORE)) r.result.createObjectStore(STORE);
        };
        r.onsuccess = () => resolve(idbBackend(r.result));
        r.onerror = () => resolve(localBackend());
        r.onblocked = () => resolve(localBackend());
      } catch {
        resolve(localBackend());
      }
    });
  }
  return backend;
}

/** Nur für Tests: Speicher neu wählen. */
export function resetIslandMetaBackend(): void {
  backend = null;
}

export async function loadAllIslandMeta(): Promise<Record<string, IslandMeta>> {
  return (await getBackend()).all();
}

export async function saveIslandMeta(id: string, meta: IslandMeta): Promise<IslandMeta> {
  const clean = cleanMeta(meta);
  const empty = !clean.notes && !clean.tags && !clean.favorite && !clean.thumb;
  await (await getBackend()).put(id, empty ? null : clean);
  return clean;
}

export async function removeIslandMeta(id: string): Promise<void> {
  await (await getBackend()).put(id, null);
}

// ------------------------------------------------------------------ Filtern und Sortieren (reine Funktionen)

export interface IslandListEntry {
  id: string;
  name: string;
  updatedAt?: number;
  /** Zusatzzeile, z. B. „von Anna · 2 online“. */
  detail?: string;
  source: 'local' | 'server';
}
export type IslandSort = 'neu' | 'alt' | 'name' | 'favorit';
export interface IslandFilter {
  query?: string;
  tag?: string;
  favoritesOnly?: boolean;
  withNotes?: boolean;
  withThumb?: boolean;
}

/** Durchsucht Name, Notizen und Schlagwörter (Groß/Klein egal, alle Wörter müssen vorkommen). */
export function filterIslands(list: IslandListEntry[], meta: Record<string, IslandMeta>, f: IslandFilter): IslandListEntry[] {
  const words = (f.query ?? '').toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter((e) => {
    const m = meta[e.id] ?? {};
    if (f.favoritesOnly && !m.favorite) return false;
    if (f.withNotes && !m.notes) return false;
    if (f.withThumb && !m.thumb) return false;
    if (f.tag && !(m.tags ?? []).includes(f.tag)) return false;
    if (words.length === 0) return true;
    const hay = `${e.name} ${m.notes ?? ''} ${(m.tags ?? []).join(' ')} ${e.detail ?? ''}`.toLowerCase();
    return words.every((w) => hay.includes(w));
  });
}

export function sortIslands(list: IslandListEntry[], meta: Record<string, IslandMeta>, sort: IslandSort): IslandListEntry[] {
  const byName = (a: IslandListEntry, b: IslandListEntry) => a.name.localeCompare(b.name, 'de', { sensitivity: 'base' });
  const byNew = (a: IslandListEntry, b: IslandListEntry) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0);
  const copy = [...list];
  switch (sort) {
    case 'name':
      return copy.sort(byName);
    case 'alt':
      return copy.sort((a, b) => -byNew(a, b));
    case 'favorit':
      return copy.sort((a, b) => Number(!!meta[b.id]?.favorite) - Number(!!meta[a.id]?.favorite) || byNew(a, b));
    default:
      return copy.sort(byNew);
  }
}

/** Alle vorkommenden Schlagwörter mit Anzahl, häufigste zuerst. */
export function allTags(meta: Record<string, IslandMeta>, ids?: Iterable<string>): Array<{ tag: string; count: number }> {
  const counts = new Map<string, number>();
  const keys = ids ? [...ids] : Object.keys(meta);
  for (const id of keys) for (const t of meta[id]?.tags ?? []) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts].map(([tag, count]) => ({ tag, count })).sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag));
}

// ------------------------------------------------------------------ Bilder

/** Verkleinert ein Bild (Datei oder Daten-URL) auf das Vorschauformat 16:9 (Ausschnitt mittig) als JPEG. */
export async function makeThumb(source: Blob | string): Promise<string> {
  const url = typeof source === 'string' ? source : URL.createObjectURL(source);
  try {
    const img = await new Promise<HTMLImageElement>((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('Das Bild konnte nicht gelesen werden.'));
      i.src = url;
    });
    const W = META_LIMITS.thumbWidth;
    const H = META_LIMITS.thumbHeight;
    const canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const g = canvas.getContext('2d');
    if (!g) throw new Error('Kein Zeichenkontext.');
    const scale = Math.max(W / img.naturalWidth, H / img.naturalHeight);
    const sw = W / scale;
    const sh = H / scale;
    g.drawImage(img, (img.naturalWidth - sw) / 2, (img.naturalHeight - sh) / 2, sw, sh, 0, 0, W, H);
    for (const q of [0.8, 0.65, 0.5]) {
      const data = canvas.toDataURL('image/jpeg', q);
      if (data.length <= META_LIMITS.thumbMaxBytes) return data;
    }
    return canvas.toDataURL('image/jpeg', 0.35);
  } finally {
    if (typeof source !== 'string') URL.revokeObjectURL(url);
  }
}
