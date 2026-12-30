/**
 * Poly Haven (polyhaven.com): freie 3D-Modelle und PBR-Texturen (alle CC0), öffentliche API ohne Schlüssel, CORS offen.
 * - Suche: Die Asset-Liste je Typ wird einmal geladen und lokal nach Name, Tags und Kategorien bewertet.
 * - Modelle: Die .gltf-Datei verweist mit relativen Pfaden auf Geometrie und Texturen, die auf dem Server in anderen
 *   Ordnern liegen. Deshalb werden die Pfade über die `include`-Liste der Datei-API auf absolute Adressen umgeschrieben
 *   und die kleine .gltf-Datei als Daten-URL im Objekt gespeichert; Geometrie und Bilder kommen von dl.polyhaven.org.
 * Antworten sind fremde Daten: Namen und Beschreibungen werden gekürzt und nie als Anweisung behandelt.
 */
export const POLYHAVEN_API = 'https://api.polyhaven.com';
export type PolyHavenType = 'models' | 'textures';
export type PolyHavenResolution = '1k' | '2k';

export interface PolyHavenHit {
  id: string;
  name: string;
  category: string;
  tags: string[];
  /** Maße in Metern [Breite x, Tiefe, Höhe], falls bekannt (nur Modelle). */
  sizeM?: [number, number, number];
  /** Größe der Textur in der Wirklichkeit (Meter), falls bekannt (nur Texturen). */
  textureSizeM?: number;
  polycount?: number;
  authors: string[];
  downloads: number;
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const clip = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);
const ID_RE = /^[A-Za-z0-9_-]{2,80}$/;

export function isPolyHavenId(id: unknown): id is string {
  return typeof id === 'string' && ID_RE.test(id);
}

/** Wandelt die Antwort von /assets in Treffer um (reine Funktion). */
export function parseAssets(json: unknown, type: PolyHavenType): PolyHavenHit[] {
  if (!isObj(json)) return [];
  const out: PolyHavenHit[] = [];
  for (const [id, raw] of Object.entries(json)) {
    if (!isPolyHavenId(id) || !isObj(raw)) continue;
    const strings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').map((x) => clip(x, 40)) : []);
    const hit: PolyHavenHit = {
      id,
      name: clip(typeof raw.name === 'string' ? raw.name : id, 80),
      category: clip(typeof raw.category === 'string' ? raw.category : strings(raw.categories).join('/'), 80),
      tags: [...strings(raw.tags), ...strings(raw.categories)].slice(0, 30),
      authors: isObj(raw.authors) ? Object.keys(raw.authors).map((a) => clip(a, 40)).slice(0, 4) : [],
      downloads: typeof raw.download_count === 'number' ? raw.download_count : 0,
    };
    // Maße in Millimetern: Modelle [Breite, Tiefe, Höhe], Texturen [Breite, Höhe] der realen Kachel.
    const dims = Array.isArray(raw.dimensions) ? raw.dimensions : [];
    const ok = (d: unknown): d is number => typeof d === 'number' && Number.isFinite(d) && d > 0;
    const toM = (d: number) => Math.round(d / 10) / 100;
    if (type === 'models' && dims.length === 3 && dims.every(ok)) hit.sizeM = dims.map(toM) as [number, number, number];
    if (type === 'textures' && dims.length >= 2 && ok(dims[0]) && ok(dims[1])) hit.textureSizeM = Math.max(toM(dims[0]), toM(dims[1]));
    if (typeof raw.polycount === 'number') hit.polycount = raw.polycount;
    out.push(hit);
  }
  return out;
}

/** Bewertet Treffer nach den Suchwörtern (Name > Tags/Kategorien > Teilwort), Beliebtheit als Gleichstand-Entscheid. */
export function rankHits(hits: PolyHavenHit[], query: string, count: number): PolyHavenHit[] {
  const words = query.toLowerCase().split(/[^a-z0-9äöüß]+/).filter((w) => w.length >= 2);
  if (words.length === 0) return [...hits].sort((a, b) => b.downloads - a.downloads).slice(0, count);
  const scored = hits.map((h) => {
    const name = h.name.toLowerCase();
    const tags = h.tags.map((t) => t.toLowerCase());
    const cat = h.category.toLowerCase();
    let score = 0;
    for (const w of words) {
      if (name.split(/\s+/).includes(w)) score += 6;
      else if (name.includes(w)) score += 3;
      if (tags.includes(w)) score += 4;
      else if (tags.some((t) => t.includes(w)) || cat.includes(w)) score += 2;
    }
    return { h, score };
  });
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || b.h.downloads - a.h.downloads)
    .slice(0, count)
    .map((s) => s.h);
}

const listCache = new Map<PolyHavenType, PolyHavenHit[]>();

async function getJson(url: string, signal?: AbortSignal): Promise<unknown> {
  const res = await fetch(url, { signal, headers: { accept: 'application/json' } });
  if (!res.ok) throw new Error(`Poly Haven antwortet mit ${res.status}.`);
  return res.json();
}

export async function searchPolyHaven(query: string, type: PolyHavenType, count: number, signal?: AbortSignal): Promise<PolyHavenHit[]> {
  let list = listCache.get(type);
  if (!list) {
    list = parseAssets(await getJson(`${POLYHAVEN_API}/assets?t=${type}`, signal), type);
    if (list.length > 0) listCache.set(type, list);
  }
  return rankHits(list, query, count);
}

export async function getAssetInfo(id: string, signal?: AbortSignal): Promise<PolyHavenHit | null> {
  const json = await getJson(`${POLYHAVEN_API}/info/${id}`, signal);
  if (!isObj(json)) return null;
  // Poly-Haven-Typen: 0 = HDRI, 1 = Textur, 2 = Modell
  if (json.type !== 1 && json.type !== 2) return null;
  const type: PolyHavenType = json.type === 2 ? 'models' : 'textures';
  return parseAssets({ [id]: json }, type)[0] ?? null;
}

export async function getFiles(id: string, signal?: AbortSignal): Promise<Record<string, unknown>> {
  const json = await getJson(`${POLYHAVEN_API}/files/${id}`, signal);
  if (!isObj(json)) throw new Error('Unerwartete Antwort von Poly Haven.');
  return json;
}

const httpsUrl = (v: unknown): string | null => {
  if (typeof v !== 'string') return null;
  try {
    const u = new URL(v);
    return u.protocol === 'https:' && (u.hostname.endsWith('polyhaven.org') || u.hostname.endsWith('polyhaven.com')) ? u.href : null;
  } catch {
    return null;
  }
};

/** glTF-Eintrag der Datei-API (Adresse der .gltf-Datei und Zuordnung relativer Pfade → absolute Adressen). */
export function pickGltf(files: Record<string, unknown>, resolution: PolyHavenResolution): { url: string; include: Record<string, string> } | null {
  const gltf = isObj(files.gltf) ? files.gltf : null;
  if (!gltf) return null;
  for (const res of [resolution, '1k', '2k']) {
    const entry = isObj(gltf[res]) && isObj((gltf[res] as Record<string, unknown>).gltf) ? ((gltf[res] as Record<string, unknown>).gltf as Record<string, unknown>) : null;
    const url = entry && httpsUrl(entry.url);
    if (!entry || !url) continue;
    const include: Record<string, string> = {};
    if (isObj(entry.include)) {
      for (const [path, v] of Object.entries(entry.include)) {
        const abs = isObj(v) ? httpsUrl(v.url) : null;
        if (abs) include[path] = abs;
      }
    }
    return { url, include };
  }
  return null;
}

/** Ersetzt in einer glTF-Datei die relativen Verweise (Puffer, Bilder) durch absolute Adressen. Fehlt ein Verweis: Fehler. */
export function rewriteGltf(gltfText: string, include: Record<string, string>): string {
  const doc = JSON.parse(gltfText) as { buffers?: { uri?: string }[]; images?: { uri?: string }[] };
  const fix = (item: { uri?: string }) => {
    if (!item.uri || item.uri.startsWith('data:') || /^https?:/.test(item.uri)) return;
    const key = decodeURIComponent(item.uri);
    const abs = include[key] ?? include[item.uri];
    if (!abs) throw new Error(`Datei „${clip(key, 60)}“ fehlt in der Poly-Haven-Liste.`);
    item.uri = abs;
  };
  for (const b of doc.buffers ?? []) fix(b);
  for (const i of doc.images ?? []) fix(i);
  return JSON.stringify(doc);
}

/** Text als base64-Daten-URL einer glTF-Datei (UTF-8-sicher). */
export function gltfDataUrl(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return `data:model/gltf+json;base64,${btoa(bin)}`;
}

/** Lädt ein Modell und liefert die umgeschriebene glTF-Datei als Daten-URL. */
export async function loadModelDataUrl(id: string, resolution: PolyHavenResolution, signal?: AbortSignal): Promise<string> {
  const pick = pickGltf(await getFiles(id, signal), resolution);
  if (!pick) throw new Error(`„${id}“ ist kein Poly-Haven-Modell (keine glTF-Datei). Für Oberflächen polyhaven_texture verwenden.`);
  const res = await fetch(pick.url, { signal });
  if (!res.ok) throw new Error(`Die Modelldatei konnte nicht geladen werden (${res.status}).`);
  return gltfDataUrl(rewriteGltf(await res.text(), pick.include));
}

/** Adresse der Farbtextur (Diffuse) einer Poly-Haven-Textur. */
export function pickDiffuse(files: Record<string, unknown>, resolution: PolyHavenResolution): string | null {
  const diff = isObj(files.Diffuse) ? files.Diffuse : null;
  if (!diff) return null;
  for (const res of [resolution, '1k', '2k']) {
    const entry = isObj(diff[res]) ? (diff[res] as Record<string, unknown>) : null;
    const url = entry && (isObj(entry.jpg) ? httpsUrl(entry.jpg.url) : null);
    if (url) return url;
  }
  return null;
}

export function formatSize(m: [number, number, number]): string {
  const f = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',');
  return `${f(m[0])} × ${f(m[1])} × ${f(m[2])} m (Breite × Tiefe × Höhe)`;
}

/** Nur für Tests: Zwischenspeicher leeren. */
export function clearPolyHavenCache(): void {
  listCache.clear();
}
