// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';
import { FREEFORM_REF } from '../../../../shared/freeform';
import type { EntitySpec } from '../../../../shared/types';
import { FreeformSection } from './FreeformSection';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const T = { pos: [0, 0, 0] as [number, number, number], rot: [0, 0, 0, 1] as [number, number, number, number], scale: [1, 1, 1] as [number, number, number] };
const sweep: EntitySpec = { id: 'a', ref: FREEFORM_REF, transform: T, state: { kind: 'sweep', path: [{ p: [0, 0], bulge: 1 }, { p: [4, 0] }], height: 2.4, thickness: 0.2 } };
const lathe: EntitySpec = { id: 'b', ref: FREEFORM_REF, transform: T, state: { kind: 'lathe', profile: [[0.4, 0], [0.5, 1]] } };
const patchE: EntitySpec = {
  id: 'c',
  ref: FREEFORM_REF,
  transform: T,
  state: { kind: 'patch', grid: [[[0, 0, 0], [1, 0, 0]], [[0, 0, 1], [1, 0, 1]]], degree: 1 },
};

function setup(initial: EntitySpec) {
  const log: EntitySpec[] = [];
  function Host() {
    const [e, setE] = useState(initial);
    return (
      <FreeformSection
        entity={e}
        patch={(p) => {
          const next = { ...e, ...p };
          log.push(next);
          setE(next);
        }}
      />
    );
  }
  const el = document.createElement('div');
  document.body.appendChild(el);
  const root = createRoot(el);
  act(() => root.render(<Host />));
  const q = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;
  const type = (id: string, text: string) => {
    const input = q(id) as HTMLInputElement;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
  };
  const click = (id: string) => act(() => (q(id) as HTMLButtonElement).click());
  const choose = (id: string, value: string) =>
    act(() => {
      const select = q(id) as HTMLSelectElement;
      select.value = value;
      select.dispatchEvent(new Event('change', { bubbles: true }));
    });
  return { el, root, log, q, type, click, choose };
}

describe('FreeformSection', () => {
  it('erscheint nicht bei anderen Refs', () => {
    const { el, root } = setup({ ...sweep, ref: 'EntitySpec.box' });
    expect(el.innerHTML).toBe('');
    act(() => root.unmount());
  });

  it('zeigt je Art die passenden Felder', () => {
    const a = setup(sweep);
    expect(a.q('freeform-kind')!.textContent).toContain('Sweep');
    expect(a.q('freeform-height')).toBeTruthy();
    expect(a.q('freeform-path-1-x')).toBeTruthy();
    expect(a.q('freeform-profile-0-r')).toBeNull();
    act(() => a.root.unmount());
    const b = setup(lathe);
    expect(b.q('freeform-kind')!.textContent).toContain('Drehkörper');
    expect(b.q('freeform-profile-1-y')).toBeTruthy();
    expect(b.q('freeform-sweep-deg')).toBeTruthy();
    expect(b.q('freeform-height')).toBeNull();
    act(() => b.root.unmount());
    const c = setup(patchE);
    expect(c.q('freeform-kind')!.textContent).toContain('Fläche');
    expect(c.q('freeform-grid-1-1-z')).toBeTruthy();
    expect(c.q('freeform-degree')).toBeTruthy();
    act(() => c.root.unmount());
  });

  it('Eingabe schreibt den neuen State', () => {
    const { root, log, type } = setup(sweep);
    type('freeform-height', '3,5');
    expect((log.at(-1)!.state as { height: number }).height).toBe(3.5);
    type('freeform-path-0-x', '1.5');
    expect((log.at(-1)!.state as { path: { p: number[] }[] }).path[0].p[0]).toBe(1.5);
    type('freeform-height-end', '1');
    expect((log.at(-1)!.state as { heightEnd: number }).heightEnd).toBe(1);
    type('freeform-height-end', '');
    // Leer = kein Höhenverlauf: die Prüfung setzt heightEnd auf die Höhe.
    const last = log.at(-1)!.state as { height: number; heightEnd?: number };
    expect(last.heightEnd ?? last.height).toBe(last.height);
    act(() => root.unmount());
  });

  it('ungültige Eingabe zeigt Fehler und ändert nichts', () => {
    const { root, log, type, q } = setup(sweep);
    type('freeform-height', 'abc');
    expect(log.length).toBe(0);
    expect(q('freeform-height-error')).toBeTruthy();
    act(() => root.unmount());
  });

  it('Punkt hinzufügen, verschieben und löschen', () => {
    const { root, log, click } = setup(sweep);
    click('freeform-path-add');
    expect((log.at(-1)!.state as { path: unknown[] }).path.length).toBe(3);
    click('freeform-path-0-down');
    expect((log.at(-1)!.state as { path: { p: number[] }[] }).path[1].p[0]).toBe(0);
    click('freeform-path-2-del');
    expect((log.at(-1)!.state as { path: unknown[] }).path.length).toBe(2);
    act(() => root.unmount());
  });

  it('Schnitte: hinzufügen bis maxCuts, löschen', () => {
    const { root, log, click, q } = setup(sweep);
    for (let i = 0; i < 8; i++) click('freeform-cut-add');
    expect((log.at(-1)!.state as { cuts: unknown[] }).cuts.length).toBe(8);
    expect((q('freeform-cut-add') as HTMLButtonElement).disabled).toBe(true);
    click('freeform-cut-0-del');
    expect((log.at(-1)!.state as { cuts: unknown[] }).cuts.length).toBe(7);
    act(() => root.unmount());
  });

  it('Zurücksetzen stellt die Vorlage der Art her', () => {
    const { root, log, click } = setup({ ...lathe, state: { kind: 'lathe', profile: [[1, 0], [1, 1]], cuts: [{ shape: 'box', pos: [0, 0, 0], size: [1, 1, 1] }] } });
    click('freeform-reset');
    const st = log.at(-1)!.state as { kind: string; profile: unknown[]; cuts?: unknown };
    expect(st.kind).toBe('lathe');
    expect(st.profile.length).toBe(4);
    expect(st.cuts).toBeUndefined();
    act(() => root.unmount());
  });

  const withState = (state: Record<string, unknown>) => {
    const h = setup({ id: 'n', ref: FREEFORM_REF, transform: T, state });
    return { ...h, last: () => h.log.at(-1)!.state as Record<string, any> }; // eslint-disable-line @typescript-eslint/no-explicit-any
  };

  it('Extrusion: Umriss, Löcher und Maße; jede Änderung ist ein Schritt', () => {
    const { root, log, last, type, click, q } = withState({ kind: 'extrude', outline: [{ p: [0, 0] }, { p: [4, 0] }, { p: [4, 2] }, { p: [0, 2] }], height: 0.2 });
    expect(q('freeform-kind')!.textContent).toContain('Extrusion');
    type('freeform-outline-1-x', '5');
    expect(last().outline[1].p).toEqual([5, 0]);
    type('freeform-outline-1-bulge', '-0,5');
    expect(last().outline[1].bulge).toBe(-0.5);
    click('freeform-outline-add');
    expect(last().outline[4].p).toEqual([0, 1]);
    click('freeform-hole-add');
    expect(last().holes).toHaveLength(1);
    click('freeform-hole-0-add');
    expect(last().holes[0]).toHaveLength(5);
    type('freeform-bevel', '0.02');
    expect(last().bevel).toBeCloseTo(0.02);
    expect(log).toHaveLength(6);
    click('freeform-hole-0-del');
    expect(last().holes ?? []).toHaveLength(0);
    act(() => root.unmount());
  });

  it('Runder Quader: Größe und Radius', () => {
    const { root, last, type } = withState({ kind: 'rbox', size: [1, 1, 1], radius: 0.1 });
    type('freeform-size-y', '0.5');
    expect(last().size).toEqual([1, 0.5, 1]);
    type('freeform-radius', '0.2');
    expect(last().radius).toBeCloseTo(0.2);
    act(() => root.unmount());
  });

  it('Rohr: Punkte, Radien und Schalter', () => {
    const { root, last, type, click, q } = withState({ kind: 'tube', path: [[0, 0, 0], [0, 1, 0]], radius: 0.05 });
    expect((q('freeform-tube-0-del') as HTMLButtonElement).disabled).toBe(true);
    click('freeform-tube-add');
    expect(last().path[2]).toEqual([0, 2, 0]);
    type('freeform-tube-2-x', '1');
    expect(last().path[2]).toEqual([1, 2, 0]);
    type('freeform-radius-end', '0.02');
    expect(last().radiusEnd).toBeCloseTo(0.02);
    click('freeform-smooth');
    expect(last().smooth).toBe(true);
    click('freeform-closed');
    expect(last().closed).toBe(true);
    click('freeform-closed');
    expect(last().closed ?? false).toBe(false);
    act(() => root.unmount());
  });

  it('Übergang: Querschnitte, Formwechsel und Deckel', () => {
    const { root, last, type, click, choose, q } = withState({
      kind: 'loft',
      sections: [{ at: [0, 0, 0], shape: 'rect', size: [1, 1], corner: 0.1 }, { at: [0, 1, 0], shape: 'circle', size: [0.5, 0.5] }],
    });
    expect(q('freeform-section-0-corner')).toBeTruthy();
    expect(q('freeform-section-1-corner')).toBeNull();
    type('freeform-section-1-size-x', '0.8');
    expect(last().sections[1].size).toEqual([0.8, 0.5]);
    click('freeform-section-add');
    expect(last().sections[2].at).toEqual([0, 2, 0]);
    type('freeform-section-2-at-y', '3');
    expect(last().sections[2].at).toEqual([0, 3, 0]);
    choose('freeform-section-0-shape', 'points');
    expect(last().sections[0].points).toHaveLength(4);
    click('freeform-section-0-point-add');
    expect(last().sections[0].points).toHaveLength(5);
    click('freeform-caps');
    expect(last().caps).toBe(false);
    click('freeform-section-2-del');
    expect(last().sections).toHaveLength(2);
    act(() => root.unmount());
  });

  it.each(['extrude', 'rbox', 'tube', 'loft'])('Zurücksetzen für %s', (kind) => {
    const start: Record<string, Record<string, unknown>> = {
      extrude: { outline: [{ p: [0, 0] }, { p: [1, 0] }, { p: [1, 1] }], height: 3 },
      rbox: { size: [9, 9, 9], radius: 1 },
      tube: { path: [[0, 0, 0], [0, 9, 0]], radius: 1 },
      loft: { sections: [{ at: [0, 0, 0], shape: 'circle', size: [1, 1] }, { at: [0, 9, 0], shape: 'circle', size: [1, 1] }] },
    };
    const { root, last, click } = withState({ kind, ...start[kind] });
    click('freeform-reset');
    expect(last().kind).toBe(kind);
    expect(last()).not.toMatchObject(start[kind]);
    act(() => root.unmount());
  });
});
