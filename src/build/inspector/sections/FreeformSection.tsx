import { Fragment, useState } from 'react';
import { FREEFORM_LIMITS, FREEFORM_REF, sanitizeFreeformState, type CutOp, type ExtrudeParams, type FreeformState, type LoftSection, type PathPoint, type Vec2, type Vec3 } from '../../../../shared/freeform';
import type { EntitySpec } from '../../../../shared/types';
import { Field, Section } from '../../fields';
import { convertSection, newHole, nextLoftSection, nextTubePoint, splitClosingSegment } from '../../freeform/edits.logic';
import { formatNumber } from '../../logic';

const KIND_LABEL = { lathe: 'Drehkörper', sweep: 'Sweep', patch: 'Fläche', extrude: 'Extrusion', rbox: 'Runder Quader', tube: 'Rohr', loft: 'Übergang' } as const;

/** Beispiel-State je Art (für „Als Vorlage zurücksetzen“). */
const TEMPLATES: Record<FreeformState['kind'], FreeformState> = {
  lathe: {
    kind: 'lathe',
    profile: [
      [0.4, 0],
      [0.5, 0.4],
      [0.3, 0.9],
      [0.35, 1.2],
    ],
    sweepDeg: 360,
    segments: 32,
  },
  sweep: { kind: 'sweep', path: [{ p: [0, 0], bulge: 1 }, { p: [4, 0] }], height: 2.4, thickness: 0.2 },
  patch: {
    kind: 'patch',
    grid: [
      [[0, 0, 0], [1, 0.4, 0], [2, 0, 0]],
      [[0, 0.2, 1], [1, 0.8, 1], [2, 0.2, 1]],
      [[0, 0, 2], [1, 0.4, 2], [2, 0, 2]],
    ],
    degree: 2,
    thickness: 0.1,
  },
  extrude: { kind: 'extrude', outline: [{ p: [-0.8, -0.4] }, { p: [0.8, -0.4], bulge: -0.2 }, { p: [0.8, 0.4] }, { p: [-0.8, 0.4], bulge: -0.2 }], height: 0.05, y0: 0.7, bevel: 0.015 },
  rbox: { kind: 'rbox', size: [1.6, 0.45, 0.8], radius: 0.12 },
  tube: { kind: 'tube', path: [[-0.6, 0, 0], [-0.6, 1, 0], [0.6, 1, 0], [0.6, 0, 0]], radius: 0.03, smooth: true },
  loft: { kind: 'loft', smooth: true, sections: [{ at: [0, 0, 0], shape: 'rect', size: [0.3, 0.3], corner: 0.04 }, { at: [0, 0.4, 0], shape: 'circle', size: [0.45, 0.45] }, { at: [0, 0.8, 0], shape: 'circle', size: [0.2, 0.2] }] },
};

/** Textfeld mit Übernahme beim Verlassen/Enter; `onCommit` liefert eine Fehlermeldung oder null. */
function Cell({ value, onCommit, testId }: { value: string; onCommit(text: string): string | null; testId: string }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    const err = onCommit(draft);
    setError(err);
    setDraft(null);
  };
  return (
    <span className="cpb-ff-cell" style={{ flex: "1 1 0", minWidth: 0 }}>
      <input
        className="cp-input cpb-num-input"
        type="text"
        inputMode="decimal"
        data-testid={testId}
        aria-invalid={error ? true : undefined}
        value={draft ?? value}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Enter') commit();
          if (e.key === 'Escape') {
            setDraft(null);
            setError(null);
          }
        }}
      />
      {error && (
        <span className="cpb-error" role="alert" data-testid={`${testId}-error`} style={{ color: '#d33', display: 'block' }}>
          {error}
        </span>
      )}
    </span>
  );
}

const ROW = { display: "flex", gap: 4, alignItems: "center", flexWrap: "wrap" } as const;
/** Schmale Symbolknöpfe (↑ ↓ ✕), damit die Zahlenfelder der Zeile lesbar bleiben. */
const ICON_BTN = { padding: '4px 5px', minWidth: 0 } as const;
const fmt = (n: number | undefined) => (n === undefined ? '' : formatNumber(n));

function parseNum(text: string): number {
  const n = Number(text.trim().replace(',', '.'));
  if (text.trim() === '' || !Number.isFinite(n)) throw new Error('Keine gültige Zahl.');
  return n;
}

type Draft = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

export function FreeformSection({ entity, patch }: { entity: EntitySpec; patch(p: Partial<EntitySpec>): void }) {
  const [listError, setListError] = useState<string | null>(null);
  if (entity.ref !== FREEFORM_REF) return null;
  const raw = entity.state as FreeformState | undefined;
  const kind = raw?.kind;
  if (!kind || !Object.hasOwn(KIND_LABEL, kind)) return null;
  const s = raw as unknown as Draft;

  /** Wendet `fn` auf eine Kopie an, prüft und schreibt den State; liefert eine Fehlermeldung oder null. */
  const edit = (fn: (d: Draft) => void): string | null => {
    try {
      const d = structuredClone(raw) as unknown as Draft;
      fn(d);
      patch({ state: sanitizeFreeformState(d) as unknown as Record<string, unknown> });
      return null;
    } catch (e) {
      return e instanceof Error ? e.message : 'Ungültige Eingabe.';
    }
  };
  const run = (fn: (d: Draft) => void) => setListError(edit(fn));

  const num = (key: string, testId: string, opts: { optional?: boolean; int?: boolean } = {}) => (
    <Cell
      testId={testId}
      value={fmt(s[key])}
      onCommit={(t) =>
        edit((d) => {
          if (opts.optional && t.trim() === '') delete d[key];
          else d[key] = opts.int ? Math.round(parseNum(t)) : parseNum(t);
        })
      }
    />
  );
  /** Zelle in verschachtelter Struktur: `set` wirkt auf die Kopie. */
  const cell = (testId: string, current: number | undefined, set: (d: Draft, v: number | undefined) => void, optional = false) => (
    <Cell testId={testId} value={fmt(current)} onCommit={(t) => edit((d) => set(d, optional && t.trim() === '' ? undefined : parseNum(t)))} />
  );
  const btn = (testId: string, text: string, onClick: () => void, disabled = false, title?: string) => (
    <button type="button" className="cp-button cpb-small" data-testid={testId} disabled={disabled} title={title ?? text} onClick={onClick} style={text.length === 1 ? ICON_BTN : undefined}>
      {text}
    </button>
  );
  const move = <T,>(arr: T[], i: number, dir: number) => {
    const j = i + dir;
    if (j < 0 || j >= arr.length) return;
    [arr[i], arr[j]] = [arr[j], arr[i]];
  };

  /** Schalter: beim Standardwert wird das Feld entfernt. */
  const check = (key: string, testId: string, label: string, def = false) => (
    <label className="cpb-check">
      <input
        type="checkbox"
        data-testid={testId}
        checked={(s[key] ?? def) === true}
        onChange={(e) => {
          const on = e.target.checked;
          run((d) => {
            if (on === def) delete d[key];
            else d[key] = on;
          });
        }}
      />{' '}
      {label}
    </label>
  );
  /** Tabelle für Grundriss-Punkte { p: [x, z], bulge? }; `list` liefert die Liste in der Kopie. */
  const pathTable = (prefix: string, title: string, points: PathPoint[], list: (d: Draft) => PathPoint[], min: number, add: (d: Draft) => void) => (
    <div className="cpb-ff-table" data-testid={prefix}>
      <strong>{title}</strong>
      {points.map((pt, i) => (
        <div key={i} className="cpb-ff-row" style={ROW}>
          <span>{i + 1}</span>
          {cell(`${prefix}-${i}-x`, pt.p[0], (d, v) => (list(d)[i].p[0] = v!))}
          {cell(`${prefix}-${i}-z`, pt.p[1], (d, v) => (list(d)[i].p[1] = v!))}
          {cell(
            `${prefix}-${i}-bulge`,
            pt.bulge,
            (d, v) => {
              if (v === undefined) delete list(d)[i].bulge;
              else list(d)[i].bulge = v;
            },
            true,
          )}
          {btn(`${prefix}-${i}-up`, '↑', () => run((d) => move(list(d), i, -1)), i === 0, 'Nach oben')}
          {btn(`${prefix}-${i}-down`, '↓', () => run((d) => move(list(d), i, 1)), i === points.length - 1, 'Nach unten')}
          {btn(`${prefix}-${i}-del`, '✕', () => run((d) => list(d).splice(i, 1)), points.length <= min, 'Punkt löschen')}
        </div>
      ))}
      <div className="cp-muted">Spalten: x, z, Bogen (Pfeilhöhe zum nächsten Punkt)</div>
      {btn(`${prefix}-add`, '+ Punkt', () => run(add), points.length >= FREEFORM_LIMITS.maxPoints)}
    </div>
  );

  const cuts: CutOp[] = (s.cuts as CutOp[] | undefined) ?? [];

  return (
    <Section title="Freiform" open>
      <div className="cpb-ref" data-testid="freeform-kind">
        Art: <strong>{KIND_LABEL[kind]}</strong>
      </div>

      {kind === 'sweep' && (
        <>
          {pathTable('freeform-path', 'Pfadpunkte', s.path, (d) => d.path, 2, (d) => {
            const last = d.path[d.path.length - 1].p;
            d.path.push({ p: [last[0] + 1, last[1]] });
          })}
          {check('closedPath', 'freeform-closed', 'Pfad geschlossen')}
          <Field label="Höhe">{num('height', 'freeform-height')}</Field>
          <Field label="Höhe Ende">{num('heightEnd', 'freeform-height-end', { optional: true })}</Field>
          <Field label="Dicke">{num('thickness', 'freeform-thickness')}</Field>
          <Field label="Unterkante">{num('y0', 'freeform-y0', { optional: true })}</Field>
          <Field label="Segmente je Bogen">{num('segments', 'freeform-segments', { optional: true, int: true })}</Field>
          <Field label="Welle Amplitude">
            {cell(
              'freeform-wave-amplitude',
              s.wave?.amplitude,
              (d, v) => {
                if (v === undefined) delete d.wave;
                else d.wave = { amplitude: v, length: d.wave?.length ?? 1 };
              },
              true,
            )}
          </Field>
          <Field label="Welle Länge">
            {cell(
              'freeform-wave-length',
              s.wave?.length,
              (d, v) => {
                if (v === undefined) delete d.wave;
                else d.wave = { amplitude: d.wave?.amplitude ?? 0.1, length: v };
              },
              true,
            )}
          </Field>
        </>
      )}

      {kind === 'lathe' && (
        <>
          <div className="cpb-ff-table" data-testid="freeform-profile">
            <strong>Profilpunkte</strong>
            {(s.profile as [number, number][]).map((pt, i, arr) => (
              <div key={i} className="cpb-ff-row" style={ROW}>
                <span>{i + 1}</span>
                {cell(`freeform-profile-${i}-r`, pt[0], (d, v) => (d.profile[i][0] = v))}
                {cell(`freeform-profile-${i}-y`, pt[1], (d, v) => (d.profile[i][1] = v))}
                {btn(`freeform-profile-${i}-del`, '✕', () => run((d) => d.profile.splice(i, 1)), arr.length <= 2, 'Punkt löschen')}
              </div>
            ))}
            <div className="cp-muted">Spalten: Radius, y</div>
            {btn(
              'freeform-profile-add',
              '+ Punkt',
              () =>
                run((d) => {
                  const last = d.profile[d.profile.length - 1];
                  d.profile.push([last[0], last[1] + 0.5]);
                }),
              s.profile.length >= FREEFORM_LIMITS.maxPoints,
            )}
          </div>
          <Field label="Winkel (°)">{num('sweepDeg', 'freeform-sweep-deg', { optional: true })}</Field>
          <Field label="Startwinkel (°)">{num('startDeg', 'freeform-start-deg', { optional: true })}</Field>
          <Field label="Segmente">{num('segments', 'freeform-segments', { optional: true, int: true })}</Field>
          <Field label="Ellipse (z/x)">{num('ellipse', 'freeform-ellipse', { optional: true })}</Field>
        </>
      )}

      {kind === 'patch' && (
        <>
          <div className="cpb-ff-table" data-testid="freeform-grid">
            <strong>Gitter (Zeile × Spalte)</strong>
            {(s.grid as Vec3[][]).map((row, r) => (
              <div key={r} className="cpb-ff-gridrow">
                {row.map((pt, c) => (
                  <div key={c} className="cpb-ff-row" style={ROW}>
                    <span>
                      {r + 1}/{c + 1}
                    </span>
                    {cell(`freeform-grid-${r}-${c}-x`, pt[0], (d, v) => (d.grid[r][c][0] = v))}
                    {cell(`freeform-grid-${r}-${c}-y`, pt[1], (d, v) => (d.grid[r][c][1] = v))}
                    {cell(`freeform-grid-${r}-${c}-z`, pt[2], (d, v) => (d.grid[r][c][2] = v))}
                  </div>
                ))}
              </div>
            ))}
            <div className="cp-muted">Spalten: x, y, z</div>
            <div className="cpb-actions">
              {btn(
                'freeform-grid-add-row',
                '+ Zeile',
                () =>
                  run((d) => {
                    const last = d.grid[d.grid.length - 1] as Vec3[];
                    d.grid.push(last.map((p) => [p[0], p[1], p[2] + 1]));
                  }),
                s.grid.length >= FREEFORM_LIMITS.maxGrid,
              )}
              {btn('freeform-grid-del-row', '− Zeile', () => run((d) => d.grid.pop()), s.grid.length <= 2)}
              {btn(
                'freeform-grid-add-col',
                '+ Spalte',
                () =>
                  run((d) => {
                    for (const row of d.grid as Vec3[][]) {
                      const l = row[row.length - 1];
                      row.push([l[0] + 1, l[1], l[2]]);
                    }
                  }),
                s.grid[0].length >= FREEFORM_LIMITS.maxGrid,
              )}
              {btn('freeform-grid-del-col', '− Spalte', () => run((d) => (d.grid as Vec3[][]).forEach((row) => row.pop())), s.grid[0].length <= 2)}
            </div>
          </div>
          <Field label="Grad (1–3)">
            <Cell
              testId="freeform-degree"
              value={fmt(s.degree)}
              onCommit={(t) =>
                edit((d) => {
                  if (t.trim() === '') delete d.degree;
                  else d.degree = Math.round(parseNum(t));
                })
              }
            />
          </Field>
          <Field label="Dicke">{num('thickness', 'freeform-thickness', { optional: true })}</Field>
          <Field label="Unterteilung u">
            {cell(
              'freeform-subdiv-u',
              s.subdivisions?.[0],
              (d, v) => {
                if (v === undefined) delete d.subdivisions;
                else d.subdivisions = [Math.round(v), d.subdivisions?.[1] ?? 24];
              },
              true,
            )}
          </Field>
          <Field label="Unterteilung v">
            {cell(
              'freeform-subdiv-v',
              s.subdivisions?.[1],
              (d, v) => {
                if (v === undefined) delete d.subdivisions;
                else d.subdivisions = [d.subdivisions?.[0] ?? 24, Math.round(v)];
              },
              true,
            )}
          </Field>
        </>
      )}

      {kind === 'extrude' && (
        <>
          {pathTable('freeform-outline', 'Umriss', s.outline, (d) => d.outline, 3, (d) => (d.outline = splitClosingSegment(d.outline)))}
          {((s.holes ?? []) as PathPoint[][]).map((hole, h) => (
            <div key={h}>
              {pathTable(`freeform-hole-${h}`, `Loch ${h + 1}`, hole, (d) => d.holes[h], 3, (d) => (d.holes[h] = splitClosingSegment(d.holes[h])))}
              {btn(`freeform-hole-${h}-del`, 'Loch löschen', () =>
                run((d) => {
                  d.holes.splice(h, 1);
                  if (d.holes.length === 0) delete d.holes;
                }),
              )}
            </div>
          ))}
          {btn(
            'freeform-hole-add',
            '+ Loch',
            () => run((d) => (d.holes = [...(d.holes ?? []), newHole(d as ExtrudeParams)])),
            (s.holes?.length ?? 0) >= FREEFORM_LIMITS.maxHoles,
          )}
          <Field label="Höhe">{num('height', 'freeform-height')}</Field>
          <Field label="Unterkante">{num('y0', 'freeform-y0', { optional: true })}</Field>
          <Field label="Kantenradius">{num('bevel', 'freeform-bevel', { optional: true })}</Field>
          <Field label="Stufen der Kante">{num('bevelSegments', 'freeform-bevel-segments', { optional: true, int: true })}</Field>
          <Field label="Segmente je Bogen">{num('segments', 'freeform-segments', { optional: true, int: true })}</Field>
        </>
      )}

      {kind === 'rbox' && (
        <>
          {(['Breite', 'Höhe', 'Tiefe'] as const).map((label, k) => (
            <Field key={label} label={label}>
              {cell(`freeform-size-${'xyz'[k]}`, s.size[k], (d, v) => (d.size[k] = v))}
            </Field>
          ))}
          <Field label="Kantenradius">{num('radius', 'freeform-radius')}</Field>
          <Field label="Stufen der Kante">{num('segments', 'freeform-segments', { optional: true, int: true })}</Field>
        </>
      )}

      {kind === 'tube' && (
        <>
          <div className="cpb-ff-table" data-testid="freeform-tube">
            <strong>Pfadpunkte</strong>
            {(s.path as Vec3[]).map((pt, i, arr) => (
              <div key={i} className="cpb-ff-row" style={ROW}>
                <span>{i + 1}</span>
                {pt.map((v, k) => (
                  <Fragment key={k}>{cell(`freeform-tube-${i}-${'xyz'[k]}`, v, (d, n) => (d.path[i][k] = n))}</Fragment>
                ))}
                {btn(`freeform-tube-${i}-up`, '↑', () => run((d) => move(d.path, i, -1)), i === 0, 'Nach oben')}
                {btn(`freeform-tube-${i}-down`, '↓', () => run((d) => move(d.path, i, 1)), i === arr.length - 1, 'Nach unten')}
                {btn(`freeform-tube-${i}-del`, '✕', () => run((d) => d.path.splice(i, 1)), arr.length <= (s.closed ? 3 : 2), 'Punkt löschen')}
              </div>
            ))}
            <div className="cp-muted">Spalten: x, y, z</div>
            {btn('freeform-tube-add', '+ Punkt', () => run((d) => d.path.push(nextTubePoint(d.path, d.closed === true))), s.path.length >= FREEFORM_LIMITS.maxPoints)}
          </div>
          {check('smooth', 'freeform-smooth', 'Glatte Kurve')}
          {check('closed', 'freeform-closed', 'Pfad geschlossen')}
          <Field label="Radius">{num('radius', 'freeform-radius')}</Field>
          <Field label="Radius Ende">{num('radiusEnd', 'freeform-radius-end', { optional: true })}</Field>
          <Field label="Innenradius">{num('inner', 'freeform-inner', { optional: true })}</Field>
          <Field label="Ecken">{num('sides', 'freeform-sides', { optional: true, int: true })}</Field>
          <Field label="Segmente je Abschnitt">{num('segments', 'freeform-segments', { optional: true, int: true })}</Field>
        </>
      )}

      {kind === 'loft' && (
        <>
          <div className="cpb-ff-table" data-testid="freeform-sections">
            <strong>
              Querschnitte ({s.sections.length}/{FREEFORM_LIMITS.maxSections})
            </strong>
            {(s.sections as LoftSection[]).map((sec, i, arr) => {
              const id = `freeform-section-${i}`;
              return (
                <div key={i} data-testid={id}>
                  <div className="cpb-ff-row" style={ROW}>
                    <span>{i + 1}</span>
                    <select
                      className="cp-input"
                      data-testid={`${id}-shape`}
                      style={{ flex: '1 1 0', width: 'auto', minWidth: 0 }}
                      value={sec.shape}
                      onChange={(e) => {
                        const shape = e.target.value as LoftSection['shape'];
                        run((d) => (d.sections[i] = convertSection(d.sections[i], shape)));
                      }}
                    >
                      <option value="circle">Kreis/Oval</option>
                      <option value="rect">Rechteck</option>
                      <option value="points">Punkte</option>
                    </select>
                    {btn(`${id}-del`, '✕', () => run((d) => d.sections.splice(i, 1)), arr.length <= 2, 'Querschnitt löschen')}
                  </div>
                  <Field label="Mitte x/y/z">
                    <span style={ROW}>
                      {sec.at.map((v, k) => (
                        <Fragment key={k}>{cell(`${id}-at-${'xyz'[k]}`, v, (d, n) => (d.sections[i].at[k] = n))}</Fragment>
                      ))}
                    </span>
                  </Field>
                  {sec.shape !== 'points' && (
                    <Field label="Breite/Tiefe">
                      <span style={ROW}>
                        {([0, 1] as const).map((k) => (
                          <Fragment key={k}>
                            {cell(`${id}-size-${'xz'[k]}`, sec.size?.[k], (d, n) => {
                              const size = d.sections[i].size ?? [n, n];
                              size[k] = n;
                              d.sections[i].size = size;
                            })}
                          </Fragment>
                        ))}
                      </span>
                    </Field>
                  )}
                  {sec.shape === 'rect' && (
                    <Field label="Eckenradius">
                      {cell(`${id}-corner`, sec.corner, (d, n) => {
                        if (n === undefined) delete d.sections[i].corner;
                        else d.sections[i].corner = n;
                      }, true)}
                    </Field>
                  )}
                  {sec.shape === 'points' && (
                    <>
                      {(sec.points ?? []).map((pt, j, pts) => (
                        <div key={j} className="cpb-ff-row" style={ROW}>
                          <span>{j + 1}</span>
                          {([0, 1] as const).map((k) => (
                            <Fragment key={k}>{cell(`${id}-point-${j}-${'xz'[k]}`, pt[k], (d, n) => (d.sections[i].points[j][k] = n))}</Fragment>
                          ))}
                          {btn(`${id}-point-${j}-del`, '✕', () => run((d) => d.sections[i].points.splice(j, 1)), pts.length <= 3, 'Punkt löschen')}
                        </div>
                      ))}
                      <div className="cp-muted">Spalten: x, z (relativ zur Mitte)</div>
                      {btn(
                        `${id}-point-add`,
                        '+ Punkt',
                        () =>
                          run((d) => {
                            const pts = d.sections[i].points as Vec2[];
                            d.sections[i].points = splitClosingSegment(pts.map((p) => ({ p }))).map((q) => q.p);
                          }),
                        (sec.points?.length ?? 0) >= FREEFORM_LIMITS.maxPoints,
                      )}
                    </>
                  )}
                  <Field label="Drehung Y (°)">
                    {cell(`${id}-rot`, sec.rotY, (d, n) => {
                      if (n === undefined) delete d.sections[i].rotY;
                      else d.sections[i].rotY = n;
                    }, true)}
                  </Field>
                </div>
              );
            })}
            {btn('freeform-section-add', '+ Querschnitt', () => run((d) => d.sections.push(nextLoftSection(d.sections))), s.sections.length >= FREEFORM_LIMITS.maxSections)}
          </div>
          {check('smooth', 'freeform-smooth', 'Weicher Verlauf')}
          {check('caps', 'freeform-caps', 'Boden und Deckel', true)}
          <Field label="Ecken">{num('sides', 'freeform-sides', { optional: true, int: true })}</Field>
        </>
      )}

      <div className="cpb-ff-table" data-testid="freeform-cuts">
        <strong>
          Schnitte ({cuts.length}/{FREEFORM_LIMITS.maxCuts})
        </strong>
        {cuts.map((cut, i) => (
          <div key={i} className="cpb-ff-cut" style={ROW}>
            <select className="cp-input" data-testid={`freeform-cut-${i}-shape`} value={cut.shape} onChange={(e) => run((d) => (d.cuts[i].shape = e.target.value))}>
              <option value="box">Quader</option>
              <option value="cylinder">Zylinder</option>
              <option value="sphere">Kugel</option>
            </select>
            {(['x', 'y', 'z'] as const).map((ax, k) => (
              <span key={`p${ax}`}>{cell(`freeform-cut-${i}-pos-${ax}`, cut.pos[k], (d, v) => (d.cuts[i].pos[k] = v))}</span>
            ))}
            {(['x', 'y', 'z'] as const).map((ax, k) => (
              <span key={`s${ax}`}>{cell(`freeform-cut-${i}-size-${ax}`, cut.size[k], (d, v) => (d.cuts[i].size[k] = v))}</span>
            ))}
            {cell(
              `freeform-cut-${i}-rot`,
              cut.rotY,
              (d, v) => {
                if (v === undefined) delete d.cuts[i].rotY;
                else d.cuts[i].rotY = v;
              },
              true,
            )}
            {btn(
              `freeform-cut-${i}-del`,
              '✕',
              () =>
                run((d) => {
                  d.cuts.splice(i, 1);
                  if (d.cuts.length === 0) delete d.cuts;
                }),
              false,
              'Schnitt löschen',
            )}
          </div>
        ))}
        {cuts.length > 0 && <div className="cp-muted">Form, Position x/y/z, Größe x/y/z, Drehung Y (°)</div>}
        {btn(
          'freeform-cut-add',
          '+ Schnitt',
          () => run((d) => (d.cuts = [...(d.cuts ?? []), { shape: 'box', pos: [0, 1, 0], size: [0.8, 1.2, 0.8] }])),
          cuts.length >= FREEFORM_LIMITS.maxCuts,
        )}
      </div>

      {listError && (
        <div className="cpb-error" role="alert" data-testid="freeform-error" style={{ color: '#d33' }}>
          {listError}
        </div>
      )}
      <button
        type="button"
        className="cp-button cpb-small"
        data-testid="freeform-reset"
        onClick={() =>
          run((d) => {
            for (const k of Object.keys(d)) delete d[k];
            Object.assign(d, structuredClone(TEMPLATES[kind]));
          })
        }
      >
        Als Vorlage zurücksetzen
      </button>
    </Section>
  );
}
