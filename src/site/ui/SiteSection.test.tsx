// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { normalizeSite } from '../../../shared/site';
import type { GameContext } from '../../core/context';
import { EventBus } from '../../core/events';
import { createWorldStore } from '../../core/store';
import { getSite, saveSite } from '../core/api';
import { SiteSection, parseMeters } from './SiteSection';
import { ALL_LEVELS, setSiteOverlayShown, siteUi } from './state';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root;
let host: HTMLElement;
let ctx: GameContext;
const q = <T extends HTMLElement>(id: string) => host.querySelector<T>(`[data-testid="${id}"]`);
const click = (id: string) => act(() => q(id)!.click());
function type(id: string, value: string) {
  const input = q<HTMLInputElement>(id)!;
  act(() => input.focus());
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  act(() => input.blur());
}

beforeEach(() => {
  const bus = new EventBus();
  ctx = { bus, store: createWorldStore(bus) } as unknown as GameContext;
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  act(() => root.render(<SiteSection ctx={ctx} />));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  setSiteOverlayShown(false);
  siteUi.setState({ level: ALL_LEVELS });
});

const fill = () =>
  act(() => {
    saveSite(ctx, normalizeSite({
      levels: [{ id: 'eg', name: 'Erdgeschoss', floorY: 0, height: 3 }, { id: 'og', name: 'Obergeschoss', floorY: 3.2, height: 2.8 }],
      zones: [{ id: 'a', name: 'Bad', use: 'bad', level: 'eg', polygon: [[0, 0], [2, 0], [2, 3], [0, 3]] }, { id: 'b', name: 'Flur', level: 'og', polygon: [[0, 0], [5, 0], [5, 1], [0, 1]] }],
      lines: [{ id: 'l1', name: 'Achse', level: 'og', path: [{ p: [0, 0] }, { p: [1, 0] }] }, { id: 'l2', name: 'Weg', path: [{ p: [0, 0] }, { p: [1, 0] }] }],
      openings: [{ id: 'o1', levels: ['og'], center: [1, 1], size: [1, 1], shape: 'rect' }],
    }));
  });

describe('SiteSection', () => {
  it('leerer Plan: erklärender Satz ohne Bedienung', () => {
    expect(q('site-empty')?.textContent).toContain('Noch kein Bauplan');
    expect(q('site-show')).toBeNull();
  });

  it('zeigt Geschosse und Zonen, Schalter wird gemerkt, Geschosswahl filtert', () => {
    fill();
    expect(q('site-zone-a')?.textContent).toContain('6,0 m²');
    expect(q('site-level-og')?.textContent).toContain('Boden 3,2 m · Höhe 2,8 m');
    click('site-show');
    expect(siteUi.getState().show).toBe(true);
    expect(localStorage.getItem('cloudparty.site.overlay')).toBe('1');
    act(() => siteUi.setState({ level: 'og' }));
    expect(q('site-zone-a')).toBeNull();
    expect(q('site-zone-b')).not.toBeNull();
  });

  it('ändert Name, Höhen und Nutzung erst beim Verlassen; Ungültiges bleibt draußen', () => {
    fill();
    const toast = vi.fn();
    ctx.bus.on('ui.toast', toast);
    click('site-edit-level-og');
    type('site-level-name', '1. Stock');
    type('site-level-floor', '3,5');
    type('site-level-height', '0');
    expect(getSite(ctx).levels[1]).toEqual({ id: 'og', name: '1. Stock', floorY: 3.5, height: 2.8 });
    expect(toast).toHaveBeenCalledOnce();
    click('site-edit-zone-a');
    type('site-zone-name', 'Gäste WC');
    type('site-zone-use', '');
    const zone = getSite(ctx).zones[0];
    expect(zone.name).toBe('Gäste WC');
    expect(zone.use).toBeUndefined();
    type('site-zone-name', '  ');
    expect(getSite(ctx).zones[0].name).toBe('Gäste WC');
  });

  it('löscht erst nach Rückfrage; ein Geschoss nimmt seine Zonen mit', () => {
    fill();
    click('site-edit-level-og');
    click('site-delete');
    expect(q('site-confirm')?.textContent).toContain('mit 1 Zone, 1 Linie, 1 Deckenöffnung löschen?');
    click('site-delete-no');
    expect(getSite(ctx).levels).toHaveLength(2);
    click('site-delete');
    click('site-delete-yes');
    expect(getSite(ctx).levels.map((l) => l.id)).toEqual(['eg']);
    expect(getSite(ctx).zones.map((z) => z.id)).toEqual(['a']);
    expect(getSite(ctx).lines.map((l) => l.id)).toEqual(['l2']);
    expect(getSite(ctx).openings).toHaveLength(0);
  });

  it('parseMeters', () => {
    expect(parseMeters('2,75', 0, 10)).toBe(2.75);
    expect(parseMeters('', 0, 10)).toBeUndefined();
    expect(parseMeters('11', 0, 10)).toBeUndefined();
  });
});
