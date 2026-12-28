/** Abschnitt „Bauplan“ in den Welt-Einstellungen: Grundriss anzeigen, Geschosse und Zonen ansehen, ändern, löschen. */
import { useMemo, useState } from 'react';
import { useStore } from 'zustand';
import { SITE_EXTENSION_KEY, SITE_LIMITS, isEmptySite, normalizeSite, type SiteLevel, type SiteSpec, type SiteZone } from '../../../shared/site';
import { Field, Section } from '../../build/fields';
import { runtime } from '../../build/runtime';
import type { GameContext } from '../../core/context';
import { siteWithWindows } from '../core/windows';
import { getSite, saveSite } from '../core/api';
import { focusZone } from './focus';
import { cssColor, formatArea, shownLevels, zoneColors } from './overlay.logic';
import { ALL_LEVELS, setSiteOverlayShown, siteUi } from './state';
import './site.css';

const meters = (n: number) => `${n.toLocaleString('de-DE', { maximumFractionDigits: 3 })} m`;
const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Was mit einem Geschoss verschwindet, für die Rückfrage („ mit 2 Zonen, 1 Linie“ oder leer). */
function levelContents(site: SiteSpec, id: string): string {
  const parts = [
    [site.zones.filter((z) => z.level === id).length, 'Zone', 'Zonen'] as const,
    [site.lines.filter((l) => l.level === id).length, 'Linie', 'Linien'] as const,
    [site.openings.filter((o) => o.levels.every((l) => l === id)).length, 'Deckenöffnung', 'Deckenöffnungen'] as const,
  ].filter(([n]) => n > 0);
  return parts.length > 0 ? ` mit ${parts.map(([n, one, many]) => count(n, one, many)).join(', ')}` : '';
}

/** Textfeld, das erst beim Verlassen oder mit Enter übernimmt (Escape verwirft). */
function CommitField({ label, value, onCommit, maxLength, testId, numeric }: { label: string; value: string; onCommit(v: string): void; maxLength?: number; testId: string; numeric?: boolean }) {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <Field label={label}>
      <input
        className="cp-input"
        type="text"
        inputMode={numeric ? 'decimal' : undefined}
        maxLength={maxLength}
        data-testid={testId}
        value={draft ?? value}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft !== null && draft.trim() !== value) onCommit(draft.trim());
          setDraft(null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') setDraft(null);
        }}
      />
    </Field>
  );
}

/** Zahl aus deutscher oder englischer Schreibweise; undefined, wenn unlesbar oder außerhalb der Grenzen. */
export function parseMeters(text: string, min: number, max: number): number | undefined {
  const n = Number(text.replace(',', '.'));
  return text.trim() !== '' && Number.isFinite(n) && n >= min && n <= max ? n : undefined;
}

/** Knöpfe unter den Feldern: Löschen mit Rückfrage und Fertig. */
function EditActions({ question, onDelete, onDone }: { question: string; onDelete(): void; onDone(): void }) {
  const [ask, setAsk] = useState(false);
  if (ask)
    return (
      <div className="site-confirm" role="alertdialog" data-testid="site-confirm">
        <span>{question} Das lässt sich nicht rückgängig machen.</span>
        <div className="cpb-actions">
          <button type="button" className="cp-button cp-button-danger" data-testid="site-delete-yes" onClick={onDelete}>
            Ja, löschen
          </button>
          <button type="button" className="cp-button" data-testid="site-delete-no" onClick={() => setAsk(false)}>
            Abbrechen
          </button>
        </div>
      </div>
    );
  return (
    <div className="cpb-actions">
      <button type="button" className="cp-button" data-testid="site-done" onClick={onDone}>
        Fertig
      </button>
      <button type="button" className="cp-button cp-button-danger" data-testid="site-delete" onClick={() => setAsk(true)}>
        Löschen
      </button>
    </div>
  );
}

export function SiteSection({ ctx }: { ctx: GameContext }): JSX.Element | null {
  const raw = useStore(ctx.store, (s) => s.world.extensions?.[SITE_EXTENSION_KEY]);
  const site = useMemo(() => normalizeSite(raw), [raw]);
  const { show, level: choice } = useStore(siteUi);
  /** Geöffneter Eintrag: „level:id“ oder „zone:id“. */
  const [editing, setEditing] = useState<string | null>(null);
  // Mit den gebauten Fenstern; nur zum Anzeigen, gespeichert wird der reine Bauplan.
  const windows = new Map(siteWithWindows(ctx).zones.map((z) => [z.id, z.windows?.length ?? 0]));
  const colors = useMemo(() => zoneColors(site), [site]);

  if (isEmptySite(site))
    return (
      <Section title="Bauplan">
        <span className="cp-muted" data-testid="site-empty">
          Noch kein Bauplan. Bitte die KI, einen Bauplan mit Geschossen und Räumen anzulegen; danach kannst du ihn hier als Grundriss anzeigen und ändern.
        </span>
      </Section>
    );

  const levels = shownLevels(site, choice);
  // Immer vom gespeicherten Stand ausgehen: Die KI kann den Plan gleichzeitig ändern.
  const change = (fn: (s: SiteSpec) => SiteSpec) => saveSite(ctx, fn(getSite(ctx)));
  const patchLevel = (id: string, patch: Partial<SiteLevel>) => change((s) => ({ ...s, levels: s.levels.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));
  const patchZone = (id: string, patch: Partial<SiteZone>) => change((s) => ({ ...s, zones: s.zones.map((z) => (z.id === id ? { ...z, ...patch } : z)) }));
  const badNumber = (min: number, max: number) => ctx.bus.emit('ui.toast', { text: `Bitte eine Zahl von ${min} bis ${max} (Meter) eingeben.`, kind: 'error' });
  const toggle = (key: string) => setEditing(editing === key ? null : key);
  const focus = (zone: SiteZone, level: SiteLevel) => {
    const cam = runtime.camera;
    if (cam?.isActive) focusZone(cam.camera, zone, level);
  };
  const extras = [site.lines.length > 0 ? count(site.lines.length, 'Linie', 'Linien') : '', site.openings.length > 0 ? count(site.openings.length, 'Deckenöffnung', 'Deckenöffnungen') : ''].filter(Boolean).join(' und ');

  return (
    <Section title={`Bauplan (${count(site.zones.length, 'Zone', 'Zonen')})`}>
      <label className="cpb-check">
        <input type="checkbox" data-testid="site-show" checked={show} onChange={(e) => setSiteOverlayShown(e.target.checked)} /> Grundriss anzeigen
      </label>
      {site.levels.length > 0 && (
        <Field label="Geschoss">
          <select className="cp-select" data-testid="site-level" value={levels.length === 1 && choice !== ALL_LEVELS ? levels[0].id : ALL_LEVELS} onChange={(e) => siteUi.setState({ level: e.target.value })}>
            <option value={ALL_LEVELS}>Alle Geschosse</option>
            {site.levels.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </Field>
      )}
      <div className="site-list">
        {levels.map((level) => {
          const zones = site.zones.filter((z) => z.level === level.id);
          const levelKey = `level:${level.id}`;
          return (
            <div key={level.id} className="site-level" data-testid={`site-level-${level.id}`}>
              <div className="site-row">
                <span className="site-level-name">
                  <b>{level.name}</b>
                  <span className="cp-muted">
                    Boden {meters(level.floorY)} · Höhe {meters(level.height)}
                  </span>
                </span>
                <button type="button" className="cp-button cpb-small" data-testid={`site-edit-level-${level.id}`} aria-expanded={editing === levelKey} aria-label={`Geschoss ${level.name} ändern`} onClick={() => toggle(levelKey)}>
                  Ändern
                </button>
              </div>
              {editing === levelKey && (
                <div className="site-edit">
                  <CommitField label="Name" testId="site-level-name" maxLength={SITE_LIMITS.name} value={level.name} onCommit={(v) => v && patchLevel(level.id, { name: v })} />
                  <div className="cpb-vec-row">
                    <CommitField
                      label="Bodenhöhe (m)"
                      testId="site-level-floor"
                      numeric
                      value={String(level.floorY).replace('.', ',')}
                      onCommit={(v) => {
                        const n = parseMeters(v, -SITE_LIMITS.maxCoordinate, SITE_LIMITS.maxCoordinate);
                        if (n === undefined) badNumber(-SITE_LIMITS.maxCoordinate, SITE_LIMITS.maxCoordinate);
                        else patchLevel(level.id, { floorY: n });
                      }}
                    />
                    <CommitField
                      label="Lichte Höhe (m)"
                      testId="site-level-height"
                      numeric
                      value={String(level.height).replace('.', ',')}
                      onCommit={(v) => {
                        const n = parseMeters(v, 0.1, 60);
                        if (n === undefined) badNumber(0.1, 60);
                        else patchLevel(level.id, { height: n });
                      }}
                    />
                  </div>
                  <EditActions
                    question={`Geschoss „${level.name}“${levelContents(site, level.id)} löschen?`}
                    onDelete={() => {
                      setEditing(null);
                      // Linien mitnehmen: Ohne ihr Geschoss gälten sie sonst für alle. Zonen und Öffnungen räumt normalizeSite ab.
                      change((s) => ({ ...s, levels: s.levels.filter((l) => l.id !== level.id), lines: s.lines.filter((l) => l.level !== level.id) }));
                    }}
                    onDone={() => setEditing(null)}
                  />
                </div>
              )}
              {zones.map((zone) => {
                const zoneKey = `zone:${zone.id}`;
                return (
                  <div key={zone.id}>
                    <div className="site-row">
                      <button type="button" className="cpb-list-item site-zone" data-testid={`site-zone-${zone.id}`} title="Kamera auf diese Zone richten" onClick={() => focus(zone, level)}>
                        <span className="site-dot" style={{ background: cssColor(colors.get(zone.id) ?? [1, 1, 1]) }} />
                        <span className="site-zone-name">
                          {zone.name}
                          {zone.use && <span className="cp-muted"> {zone.use}</span>}
                        </span>
                        <span className="cp-muted">{formatArea(zone)}</span>
                      </button>
                      <button type="button" className="cp-button cpb-small" data-testid={`site-edit-zone-${zone.id}`} aria-expanded={editing === zoneKey} aria-label={`Zone ${zone.name} ändern`} onClick={() => toggle(zoneKey)}>
                        Ändern
                      </button>
                    </div>
                    {editing === zoneKey && (
                      <div className="site-edit">
                        <CommitField label="Name" testId="site-zone-name" maxLength={SITE_LIMITS.name} value={zone.name} onCommit={(v) => v && patchZone(zone.id, { name: v })} />
                        <CommitField label="Nutzung (z. B. bad, flur)" testId="site-zone-use" maxLength={SITE_LIMITS.use} value={zone.use ?? ''} onCommit={(v) => patchZone(zone.id, { use: v })} />
                        <span className="cp-muted" data-testid="site-zone-openings">
                          {count(zone.doors?.length ?? 0, 'Tür', 'Türen')}, {count(windows.get(zone.id) ?? 0, 'Fenster', 'Fenster')}
                        </span>
                        <EditActions
                          question={`Zone „${zone.name}“ löschen?`}
                          onDelete={() => {
                            setEditing(null);
                            change((s) => ({ ...s, zones: s.zones.filter((z) => z.id !== zone.id) }));
                          }}
                          onDone={() => setEditing(null)}
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
      </div>
      {extras && <div className="cp-muted cpb-hint">Dazu {extras}. Ändern kann sie die KI.</div>}
    </Section>
  );
}
