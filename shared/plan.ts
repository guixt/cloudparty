/**
 * Plan-Board: gemeinsamer Bauplan aus Knoten, an dem Nutzer und KI arbeiten.
 * VERTRAG: nur der Koordinator ändert diese Datei.
 *
 * Konventionen
 * - Pläne liegen in `world.extensions['cloudparty.plans']` (Liste von PlanSpec) und reisen so mit
 *   Autosave, Export und Import der Welt.
 * - Eine Kante `from → to` heißt: `to` hängt von `from` ab (erst `from` ausführen).
 * - Status: open (noch zu tun), queued (zur Ausführung eingereiht, wartet), running (läuft gerade), done (fertig),
 *   partial (teilweise fertig: Nachfolger dürfen starten, der Knoten bleibt sichtbar offen), failed (Fehler, kann
 *   wiederholt werden), disabled (wird übersprungen und blockiert nichts).
 *   queued und running sind flüchtig: beim Laden einer Welt werden sie zu open.
 * - `result` verknüpft einen fertigen Knoten mit dem, was er gebaut hat (Objekt-ids, optional Gruppe, Kurztext).
 * - `scope` sagt, wo der Knoten baut (Zone/Geschoss aus dem Bauplan `shared/site.ts`, Quader, Gruppe); `acceptance` sind freie
 *   Abnahmekriterien. Ein Knoten mit Kriterien wird nur „done“, wenn jedes einzeln bestätigt ist, sonst „partial“.
 *   Beide Felder sind optional; Pläne ohne sie bleiben unverändert.
 * - Alle Texte sind Daten: die KI bekommt sie nur umrahmt (wrapData), nie als Anweisung.
 */

export const PLAN_EXTENSION_KEY = 'cloudparty.plans';

export const PLAN_LIMITS = {
  plans: 5,
  nodes: 120,
  edges: 400,
  title: 80,
  notes: 6000,
  summary: 400,
  resultEntities: 300,
  acceptance: 10,
  criterion: 200,
  scopeText: 80,
} as const;

/** Länge der Notizen in Plan-Übersichten und bei Vorgängern (Zeichen). */
const NOTES_PREVIEW = 400;

export const PLAN_STATUSES = ['open', 'queued', 'running', 'done', 'partial', 'failed', 'disabled'] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];

/** Ergebnis der Prüfung eines Abnahmekriteriums; `criterion` = Nummer ab 1. */
export interface PlanCheck {
  criterion: number;
  ok: boolean;
  note?: string;
}

export interface PlanResult {
  entityIds: string[];
  group?: string;
  summary: string;
  /** Gemeldete Prüfungen der Abnahmekriterien (nach Nummer sortiert, je Kriterium höchstens eine). */
  checks?: PlanCheck[];
}

/** Bereich eines Knotens: alle Angaben optional, mindestens eine ist gesetzt. */
export interface PlanScope {
  /** Zonen-id aus dem Bauplan (`SiteZone.id`). */
  zone?: string;
  /** Geschoss-id aus dem Bauplan (`SiteLevel.id`). */
  level?: string;
  /** Quader in Weltkoordinaten: [kleinste Ecke, größte Ecke]. */
  bbox?: [[number, number, number], [number, number, number]];
  /** Gruppenname oder Gruppen-id. */
  group?: string;
}

export interface PlanNode {
  id: string;
  title: string;
  /** Freier Text: Maße, Farben, Stil, Referenzpunkte – spätere Knoten lesen ihn. */
  notes: string;
  status: PlanStatus;
  /** Eigene Kurzkennung der KI (z. B. „n07“), damit sie sich später darauf beziehen kann. */
  key?: string;
  /** Wo der Knoten baut. */
  scope?: PlanScope;
  /** Abnahmekriterien (nie leer; fehlt, wenn es keine gibt). */
  acceptance?: string[];
  /** Position im Editor (Pixel, ungezoomt). */
  x: number;
  y: number;
  result?: PlanResult;
}

export interface PlanEdge {
  from: string;
  to: string;
}

export interface PlanSpec {
  id: string;
  title: string;
  nodes: PlanNode[];
  edges: PlanEdge[];
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const clipText = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v: unknown, fallback: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(-1e5, Math.min(1e5, v)) : fallback);

/** Text auf eine Zeile bringen (der Editor zeigt ein Kriterium je Zeile). */
const oneLine = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max).trim() : '');

const point = (v: unknown): [number, number, number] | null =>
  Array.isArray(v) && v.length === 3 && v.every((c) => typeof c === 'number' && Number.isFinite(c)) ? [num(v[0], 0), num(v[1], 0), num(v[2], 0)] : null;

/** Bereinigt einen Bereich; undefined, wenn nichts Brauchbares übrig bleibt. */
export function normalizeScope(raw: unknown): PlanScope | undefined {
  if (!isObj(raw)) return undefined;
  const out: PlanScope = {};
  for (const key of ['zone', 'level', 'group'] as const) {
    const text = oneLine(raw[key], PLAN_LIMITS.scopeText);
    if (text) out[key] = text;
  }
  if (Array.isArray(raw.bbox) && raw.bbox.length === 2) {
    const a = point(raw.bbox[0]);
    const b = point(raw.bbox[1]);
    if (a && b) out.bbox = [[Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.min(a[2], b[2])], [Math.max(a[0], b[0]), Math.max(a[1], b[1]), Math.max(a[2], b[2])]];
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

/** Bereinigt eine Kriterienliste (einzeilig, gekürzt, ohne Leere). */
export function normalizeAcceptance(raw: unknown): string[] {
  return (Array.isArray(raw) ? raw : []).map((c) => oneLine(c, PLAN_LIMITS.criterion)).filter(Boolean).slice(0, PLAN_LIMITS.acceptance);
}

/** Bereinigt Prüfungen: nur Nummern 1…count, je Kriterium eine (widersprechen sich zwei, gilt „nicht ok“). */
export function normalizeChecks(raw: unknown, count: number): PlanCheck[] {
  const byNumber = new Map<number, PlanCheck>();
  for (const c of Array.isArray(raw) ? raw : []) {
    if (!isObj(c) || typeof c.criterion !== 'number' || !Number.isInteger(c.criterion) || c.criterion < 1 || c.criterion > count) continue;
    if (byNumber.get(c.criterion)?.ok === false) continue;
    const note = oneLine(c.note, PLAN_LIMITS.criterion);
    byNumber.set(c.criterion, { criterion: c.criterion, ok: c.ok === true, ...(note ? { note } : {}) });
  }
  return [...byNumber.values()].sort((a, b) => a.criterion - b.criterion);
}

/** Nummern (ab 1) der Abnahmekriterien, die nicht als erfüllt bestätigt sind. */
export function openCriteria(acceptance: readonly string[] | undefined, checks: readonly PlanCheck[] | undefined): number[] {
  return (acceptance ?? []).map((_, i) => i + 1).filter((nr) => !checks?.some((c) => c.criterion === nr && c.ok));
}

/** Kantenliste ohne Zyklus? (Kahn). */
export function hasCycle(nodeIds: string[], edges: PlanEdge[]): boolean {
  return topoOrder(nodeIds, edges) === null;
}

/** Topologische Reihenfolge (stabil nach Eingabereihenfolge); null bei Zyklus. */
export function topoOrder(nodeIds: string[], edges: PlanEdge[]): string[] | null {
  const ids = new Set(nodeIds);
  const indeg = new Map<string, number>(nodeIds.map((id) => [id, 0]));
  const next = new Map<string, string[]>();
  for (const e of edges) {
    if (!ids.has(e.from) || !ids.has(e.to)) continue;
    indeg.set(e.to, (indeg.get(e.to) ?? 0) + 1);
    next.set(e.from, [...(next.get(e.from) ?? []), e.to]);
  }
  const queue = nodeIds.filter((id) => indeg.get(id) === 0);
  const out: string[] = [];
  while (queue.length > 0) {
    const id = queue.shift() as string;
    out.push(id);
    for (const to of next.get(id) ?? []) {
      const d = (indeg.get(to) ?? 0) - 1;
      indeg.set(to, d);
      if (d === 0) queue.push(to);
    }
  }
  return out.length === nodeIds.length ? out : null;
}

/** Direkte Vorgänger eines Knotens. */
export function predecessors(plan: PlanSpec, nodeId: string): PlanNode[] {
  const from = new Set(plan.edges.filter((e) => e.to === nodeId).map((e) => e.from));
  return plan.nodes.filter((n) => from.has(n.id));
}

/** Vorgänger gibt den Weg frei: fertig, teilweise fertig oder deaktiviert. */
const clearsWay = (s: PlanStatus): boolean => s === 'done' || s === 'partial' || s === 'disabled';

/** Ein Knoten ist jetzt ausführbar, wenn er offen/fehlgeschlagen/eingereiht ist und alle Vorgänger fertig (auch teilweise) oder deaktiviert sind. */
export function isRunnable(plan: PlanSpec, nodeId: string): boolean {
  const node = plan.nodes.find((n) => n.id === nodeId);
  if (!node || (node.status !== 'open' && node.status !== 'failed' && node.status !== 'queued')) return false;
  return predecessors(plan, nodeId).every((p) => clearsWay(p.status));
}

/**
 * Ein Knoten darf eingereiht werden (auch während etwas läuft): offen oder fehlgeschlagen, und jeder Vorgänger ist
 * fertig, deaktiviert oder selbst schon eingereiht bzw. in Arbeit (dann ist er zum Zeitpunkt der Ausführung fertig).
 */
export function isQueueable(plan: PlanSpec, nodeId: string): boolean {
  const node = plan.nodes.find((n) => n.id === nodeId);
  if (!node || (node.status !== 'open' && node.status !== 'failed')) return false;
  return predecessors(plan, nodeId).every((p) => clearsWay(p.status) || p.status === 'queued' || p.status === 'running');
}

/** Alle noch auszuführenden Knoten in Abhängigkeitsreihenfolge (offen, fehlgeschlagen oder schon eingereiht). */
export function runOrder(plan: PlanSpec): string[] {
  const order = topoOrder(plan.nodes.map((n) => n.id), plan.edges) ?? [];
  const byId = new Map(plan.nodes.map((n) => [n.id, n]));
  return order.filter((id) => {
    const s = byId.get(id)?.status;
    return s === 'open' || s === 'failed' || s === 'queued';
  });
}

/** Knoten, die „Alle ausführen“ neu einreihen würde (offen/fehlgeschlagen, noch nicht eingereiht). */
export function queueableOrder(plan: PlanSpec): string[] {
  const byId = new Map(plan.nodes.map((n) => [n.id, n]));
  return runOrder(plan).filter((id) => byId.get(id)?.status !== 'queued');
}

/**
 * Bereinigt unbekannte Eingaben (aus Welt-Datei oder KI) zu gültigen Plänen (mit `resetTransient` werden queued/running zu open):
 * kürzt Texte, verwirft Unbrauchbares, Doppelte, Kanten ins Leere und Kanten, die einen Zyklus bilden.
 */
export function normalizePlans(raw: unknown, options: { resetTransient?: boolean } = {}): PlanSpec[] {
  if (!Array.isArray(raw)) return [];
  const plans: PlanSpec[] = [];
  for (const p of raw.slice(0, PLAN_LIMITS.plans)) {
    if (!isObj(p) || typeof p.id !== 'string' || !p.id) continue;
    const nodes: PlanNode[] = [];
    const seen = new Set<string>();
    for (const n of Array.isArray(p.nodes) ? p.nodes.slice(0, PLAN_LIMITS.nodes) : []) {
      if (!isObj(n) || typeof n.id !== 'string' || !n.id || seen.has(n.id)) continue;
      seen.add(n.id);
      const status = PLAN_STATUSES.includes(n.status as PlanStatus) ? (n.status as PlanStatus) : 'open';
      const node: PlanNode = {
        id: n.id.slice(0, 80),
        title: clipText(n.title, PLAN_LIMITS.title) || 'Knoten',
        notes: clipText(n.notes, PLAN_LIMITS.notes),
        // Mit resetTransient (beim Laden einer Welt) ist ein „laufender“ oder „eingereihter“ Knoten ein Überbleibsel: zurück auf offen.
        status: options.resetTransient && (status === 'running' || status === 'queued') ? 'open' : status,
        x: num(n.x, 0),
        y: num(n.y, 0),
        ...(typeof n.key === 'string' && n.key ? { key: n.key.slice(0, 40) } : {}),
      };
      const scope = normalizeScope(n.scope);
      if (scope) node.scope = scope;
      const acceptance = normalizeAcceptance(n.acceptance);
      if (acceptance.length > 0) node.acceptance = acceptance;
      if (isObj(n.result)) {
        const checks = normalizeChecks(n.result.checks, acceptance.length);
        node.result = {
          entityIds: (Array.isArray(n.result.entityIds) ? n.result.entityIds : []).filter((x): x is string => typeof x === 'string').slice(0, PLAN_LIMITS.resultEntities),
          summary: clipText(n.result.summary, PLAN_LIMITS.summary),
          ...(typeof n.result.group === 'string' ? { group: n.result.group.slice(0, 80) } : {}),
          ...(checks.length > 0 ? { checks } : {}),
        };
      }
      nodes.push(node);
    }
    const ids = nodes.map((n) => n.id);
    const edges: PlanEdge[] = [];
    for (const e of Array.isArray(p.edges) ? p.edges.slice(0, PLAN_LIMITS.edges) : []) {
      if (!isObj(e) || typeof e.from !== 'string' || typeof e.to !== 'string' || e.from === e.to) continue;
      if (!seen.has(e.from) || !seen.has(e.to) || edges.some((x) => x.from === e.from && x.to === e.to)) continue;
      if (hasCycle(ids, [...edges, { from: e.from, to: e.to }])) continue;
      edges.push({ from: e.from, to: e.to });
    }
    plans.push({ id: p.id.slice(0, 80), title: clipText(p.title, PLAN_LIMITS.title) || 'Plan', nodes, edges });
  }
  return plans;
}

/** Kompakte Darstellung für die KI. `only` beschränkt auf einen Knoten (mit Vorgängern). */
export function compactPlan(plan: PlanSpec, only?: string): Record<string, unknown> {
  const nodes = only ? plan.nodes.filter((n) => n.id === only || predecessors(plan, only).some((p) => p.id === n.id)) : plan.nodes;
  return {
    plan: plan.id,
    titel: plan.title,
    knoten: nodes.map((n) => ({
      id: n.id,
      titel: n.title,
      status: n.status,
      // Ausführliche Bauanleitungen nur für den Knoten selbst voll; Übersichten und Vorgänger gekürzt (spart Tokens).
      ...(n.notes ? { notizen: n.id === only ? n.notes : clipText(n.notes, NOTES_PREVIEW) } : {}),
      ...(n.scope ? { bereich: n.scope } : {}),
      // Kriterien nummeriert für den Knoten selbst, sonst nur die Anzahl; offen = noch nicht als erfüllt bestätigt.
      ...(n.acceptance ? { abnahme: n.id === only ? n.acceptance.map((c, i) => `${i + 1}. ${c}`) : n.acceptance.length } : {}),
      ...(n.acceptance && n.result ? { abnahme_offen: openCriteria(n.acceptance, n.result.checks) } : {}),
      ...(n.id === only && n.result?.checks ? { pruefungen: n.result.checks } : {}),
      ...(n.result ? { ergebnis: { objekte: n.result.entityIds.length, gruppe: n.result.group, text: n.result.summary, ids: n.result.entityIds.slice(0, 40) } } : {}),
      nach: plan.edges.filter((e) => e.to === n.id).map((e) => e.from),
    })),
  };
}
