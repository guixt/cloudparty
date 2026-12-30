import { describe, expect, it } from 'vitest';
import type { Vec2 } from '../../../shared/freeform/types';
import { polygonArea } from '../../../shared/site';
import { TEMPLATE_NAMES, doorArea, planLayout, rectInPolygon, rectsOverlap, roomCenter, templateName, wallsOf, type Layout, type Room, type TemplateName } from './index';
import { anchorToWorld, rectOf, windowArea } from './geometry';

const box = (w: number, d: number, x = 0, z = 0): Vec2[] => [[x, z], [x + w, z], [x + w, z + d], [x, z + d]];
const room = (polygon: Vec2[], doors: Room['doors'], height = 2.7): Room => ({ polygon, doors, height });
const rotated = (poly: Vec2[], deg: number): Vec2[] => poly.map((p) => anchorToWorld({ x: 3, z: -7, yaw: deg }, p[0], p[1]));

/** Übliche Raumgröße je Vorlage und die Möbel, die dort nicht fehlen dürfen. */
const TYPICAL: Record<TemplateName, { size: Vec2; must: RegExp[] }> = {
  hotelzimmer: { size: [4, 5.5], must: [/bett/i, /Kleiderschrank/, /Schreibtisch/, /Nachttisch/] },
  bad: { size: [2.2, 2.6], must: [/Dusche|Badewanne/, /WC/, /Waschtisch/] },
  wohnzimmer: { size: [5, 5], must: [/Sofa/, /TV-Board/, /Couchtisch/, /Regal/] },
  kueche: { size: [4.5, 4], must: [/Küchenzeile/, /Esstisch/] },
  buero: { size: [4, 4], must: [/Schreibtisch/, /Bürostuhl/, /Aktenschrank/] },
  restaurant: { size: [10, 8], must: [/Tisch für/, /Theke/] },
  schlafzimmer: { size: [4.5, 5], must: [/bett/i, /Kleiderschrank/, /Nachttisch/, /Kommode/] },
  kinderzimmer: { size: [4, 4], must: [/bett/i, /Schreibtisch/, /Kleiderschrank/, /Spielzeugregal/] },
  esszimmer: { size: [4.5, 5], must: [/Esstisch/, /Stuhl/, /Kommode/] },
  flur: { size: [3, 4], must: [/Garderobe/] },
  ankleide: { size: [3, 3.5], must: [/Offener Kleiderschrank/] },
  bibliothek: { size: [5, 4.5], must: [/Regal/, /Sessel/] },
  hauswirtschaft: { size: [2.8, 3], must: [/Waschmaschine/, /Wäscheregal/, /Ausgussbecken/] },
  fitness: { size: [4.5, 5], must: [/Laufband/, /Hantelregal/, /Hantelbank/] },
  musikzimmer: { size: [6, 5.5], must: [/Flügel/, /Sofa/, /lautsprecher/i] },
  heimkino: { size: [5, 6], must: [/Leinwand/, /Kinosessel/] },
  garage: { size: [6, 6.5], must: [/Auto/] },
  terrasse: { size: [6, 5], must: [/Tisch mit Sonnenschirm|Loungesofa/] },
};

/** Unabhängige Prüfung: alles im Raum, nichts überschneidet sich, Türen und Bewegungsflächen frei. */
function check(r: Room, l: Layout, label: string): void {
  const doors = r.doors.map((d) => doorArea(d, wallsOf(r.polygon))!);
  // Teile derselben Zusammenstellung (Stuhl unter dem Tisch) dürfen sich in der Grundfläche überdecken.
  const tucked = /stuhl|hocker|tisch|insel|Theke/i;
  l.pieces.forEach((a, i) => {
    expect(rectInPolygon(a.rect, r.polygon), `${label}: ${a.piece.name} im Raum`).toBe(true);
    expect(a.piece.y1, `${label}: ${a.piece.name} Höhe`).toBeLessThanOrEqual(r.height);
    if (a.piece.y0 < 2) for (const d of doors) expect(rectsOverlap(a.rect, d.rect, 0.006), `${label}: ${a.piece.name} vor der Tür`).toBe(false);
    for (const b of l.pieces.slice(i + 1)) {
      if (a.piece.flat || b.piece.flat || a.piece.y0 >= b.piece.y1 - 0.02 || b.piece.y0 >= a.piece.y1 - 0.02) continue;
      const seats = [a, b].filter((p) => /stuhl|hocker/i.test(p.piece.name)).length;
      if (tucked.test(a.piece.name) && tucked.test(b.piece.name) && seats === 1) continue;
      expect(rectsOverlap(a.rect, b.rect, 0.006), `${label}: ${a.piece.name} ↔ ${b.piece.name}`).toBe(false);
    }
    for (const c of a.piece.clear ?? []) {
      const lane = rectOf(a.anchor, c);
      expect(rectInPolygon(lane, r.polygon), `${label}: Platz vor ${a.piece.name}`).toBe(true);
      for (const b of l.pieces) {
        if (b === a || b.piece.flat || b.piece.y0 > 1.9 || b.piece.d <= 0.12 || tucked.test(b.piece.name)) continue;
        expect(rectsOverlap(lane, b.rect, 0.006), `${label}: ${b.piece.name} versperrt ${a.piece.name}`).toBe(false);
      }
    }
  });
}

describe('Raumvorlagen', () => {
  it.each(TEMPLATE_NAMES)('%s: typischer Raum ist vollständig, je Drehung und Startwert', (name) => {
    const { size: [w, d], must } = TYPICAL[name];
    for (const deg of [0, 90, 33])
      for (let seed = 0; seed < 4; seed++) {
        const r = room(rotated(box(w, d), deg), [{ at: rotated([[0.7, 0]], deg)[0], width: 0.9 }]);
        const l = planLayout(name, r, seed);
        const names = l.pieces.map((p) => p.piece.name).join(', ');
        for (const m of must) expect(names, `${name} ${deg}° seed ${seed}; fehlt: ${l.skipped.join(', ')}`).toMatch(m);
        check(r, l, `${name} ${deg}° seed ${seed}`);
      }
  });
  it.each(TEMPLATE_NAMES)('%s: viele Raumgrößen und Formen bleiben kollisionsfrei', (name) => {
    const shapes: Vec2[][] = [box(1.5, 2), box(2.5, 3), box(3, 6), box(7, 4), box(14, 9), [[0, 0], [6, 0], [6, 3], [3, 3], [3, 6], [0, 6]], Array.from({ length: 24 }, (_, i): Vec2 => [Math.cos((i * Math.PI) / 12) * 3.5, Math.sin((i * Math.PI) / 12) * 3.5])];
    shapes.forEach((poly, i) => {
      const [a, b] = [poly[0], poly[1]];
      const r = room(poly, [{ at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], width: 0.9 }, { at: poly[Math.floor(poly.length / 2)], width: 0.8 }], i % 2 ? 2.4 : 3);
      check(r, planLayout(name, r, i + 5), `${name} Form ${i}`);
    });
  });
  it('gleicher Startwert ergibt dasselbe, anderer etwas anderes', () => {
    const r = room(box(4, 5.5), [{ at: [0.7, 0], width: 0.9 }]);
    expect(planLayout('hotelzimmer', r, 3)).toEqual(planLayout('hotelzimmer', r, 3));
    expect(planLayout('hotelzimmer', r, 3)).not.toEqual(planLayout('hotelzimmer', r, 4));
  });
  it('meidet vorhandene Hindernisse und nennt Weggelassenes', () => {
    const block = { rect: { x: 2, z: 2.75, hw: 1.6, hd: 2, yaw: 0 }, y0: 0, y1: 1 };
    const r = { ...room(box(4, 5.5), [{ at: [0.7, 0] as Vec2, width: 0.9 }]), obstacles: [block] };
    const l = planLayout('hotelzimmer', r, 1);
    expect(l.skipped).toContain('Bett');
    for (const p of l.pieces) if (!p.piece.flat && p.piece.y0 < 1) expect(rectsOverlap(p.rect, block.rect)).toBe(false);
  });
  it('beachtet Optionen', () => {
    const r = room(box(5, 6), [{ at: [0.7, 0], width: 0.9 }]);
    const names = (l: Layout) => l.pieces.map((p) => p.piece.name);
    expect(names(planLayout('hotelzimmer', r, 1, { beds: 'twin' })).filter((n) => n === 'Einzelbett')).toHaveLength(2);
    expect(names(planLayout('bad', r, 1, { bath: 'tub' }))).toContain('Badewanne');
    const lit = (o: object) => planLayout('buero', r, 1, o).pieces.flatMap((p) => p.piece.parts).some((q) => q.shape.kind === 'light');
    expect([lit({}), lit({ light: false })]).toEqual([true, false]);
    const big = room(box(14, 10), [{ at: [1, 0], width: 1 }]);
    expect(names(planLayout('restaurant', big, 1, { max: 3 })).filter((n) => n.startsWith('Tisch'))).toHaveLength(3);
  });
  it('hängt auch bei niedriger Decke eine Lampe auf', () => {
    const names = planLayout('kueche', room(box(3, 2.5), [{ at: [0.6, 0], width: 0.9 }], 2.5), 1).pieces.map((p) => p.piece.name);
    expect(names).toContain('Pendelleuchte');
  });
  it('stellt so viele Stühle, wie der Tisch Plätze nennt', () => {
    const l = planLayout('restaurant', room(box(8, 7), [{ at: [1, 0], width: 1 }]), 2);
    const seats = l.pieces.reduce((n, p) => n + Number(/Tisch für (\d)/.exec(p.piece.name)?.[1] ?? 0), 0);
    expect(l.pieces.filter((p) => p.piece.name === 'Stuhl')).toHaveLength(seats);
    expect(l.notes.join()).toContain(`${seats} Plätze`);
  });
  it('bringt in kleinen Bädern Dusche, WC und Becken unter', () => {
    for (const [w, d] of [[1.7, 2], [2, 2], [1.8, 2.2]]) {
      const r = room(box(w, d), [{ at: [0.8, 0], width: 0.8 }], 2.5);
      const l = planLayout('bad', r, 1);
      expect(l.skipped, `${w} × ${d}`).toEqual([]);
      check(r, l, `Bad ${w} × ${d}`);
    }
  });
  it('kennt Namen mit Umlauten', () => {
    expect(['Küche', 'BÜRO', 'Bad', 'constructor'].map(templateName)).toEqual(['kueche', 'buero', 'bad', undefined]);
  });
});

describe('Fenster', () => {
  const win = (at: Vec2, width: number, sill = 0.9) => ({ at, width, sill, height: 1.3 });
  /** Teile über 1,2 m vor einem Fenster (ohne Glas, Pflanzen, Stehlampen, Dünnes). */
  const blocking = (r: Room, l: Layout) => l.pieces.filter((p) => {
    if (p.piece.airy || p.piece.flat) return false;
    return p.piece.parts.some((q) => {
      if (q.shape.kind !== 'box' && q.shape.kind !== 'rbox') return false;
      const [w, h, d] = q.shape.size;
      const rect = rectOf(p.anchor, { x: q.pos[0], z: q.pos[2], w, d });
      return q.pos[1] + h > 1.2 && Math.max(w, d) >= 0.1 && (q.material?.alpha ?? 1) > 0.5 && r.windows!.some((v) => q.pos[1] < v.sill + v.height - 0.05 && q.pos[1] + h > v.sill + 0.05 && rectsOverlap(rect, windowArea(v, wallsOf(r.polygon))!.rect));
    });
  }).map((p) => p.piece.name);

  it.each(TEMPLATE_NAMES)('%s: nichts Hohes vor Fenstern, der Raum bleibt vollständig', (name) => {
    const { size: [w, d], must } = TYPICAL[name];
    for (const deg of [0, 33])
      for (let seed = 0; seed < 4; seed++) {
        const at = (p: Vec2): Vec2 => rotated([p], deg)[0];
        const r: Room = { ...room(rotated(box(w, d), deg), [{ at: at([0.7, 0]), width: 0.9 }]), windows: [win(at([w / 2, d]), w * 0.55), win(at([w, d / 2]), Math.min(1.4, d * 0.3))] };
        const l = planLayout(name, r, seed);
        const label = `${name} ${deg}° seed ${seed}`;
        check(r, l, label);
        expect(blocking(r, l), label).toEqual([]);
        const names = l.pieces.map((p) => p.piece.name).join(', ');
        for (const m of must) expect(names, `${label}; fehlt: ${l.skipped.join(', ')}`).toMatch(m);
      }
  });
  it('Waschtisch unter dem einzigen freien Fenster verliert nur den Spiegel', () => {
    const r: Room = { ...room(box(2.2, 2.6), [{ at: [0.7, 0], width: 0.9 }]), windows: [win([1.1, 2.6], 2.2), win([0, 1.3], 2.6), win([2.2, 1.3], 2.6), win([1.7, 0], 1)] };
    const l = planLayout('bad', r, 1);
    const stand = l.pieces.find((p) => /Wasch/.test(p.piece.name))!;
    expect(stand.piece.parts.some((p) => p.name.startsWith('Spiegel'))).toBe(false);
    expect(stand.piece.parts.some((p) => p.name === 'Becken')).toBe(true);
  });
});

describe('Grundriss-Geometrie', () => {
  it('Wände schauen in den Raum, unabhängig vom Umlaufsinn', () => {
    for (const poly of [box(4, 3), box(4, 3).reverse()]) {
      const walls = wallsOf(poly);
      expect(polygonArea(poly)).not.toBe(0);
      const north = walls.find((w) => w.n[1] > 0.9)!;
      expect(north.a[1]).toBe(0);
      expect(north.yaw).toBeCloseTo(0);
      expect(walls.every((w) => w.startCorner && w.endCorner)).toBe(true);
    }
  });
  it('Türbereich liegt im Raum, auch wenn die Tür in der Wandmitte eingetragen ist', () => {
    const a = doorArea({ at: [1, -0.15], width: 1 }, wallsOf(box(4, 3)))!;
    expect(a.at).toEqual([1, 0]);
    expect(a.rect.z).toBeGreaterThan(0.4);
  });
  it('Raummitte liegt auch in einem L im Raum', () => {
    const l: Vec2[] = [[0, 0], [6, 0], [6, 1.5], [1.5, 1.5], [1.5, 6], [0, 6]];
    const c = roomCenter(l);
    expect(c[0] < 1.5 || c[1] < 1.5).toBe(true);
  });
});

describe('Vorlage aus dem Raumnamen', () => {
  it('versteht Zusammensetzungen und Zusätze, rät aber nicht', () => {
    const cases: [string, string | undefined][] = [
      ['Küche', 'kueche'], ['Elternschlafzimmer', 'schlafzimmer'], ['Elternbad', 'bad'], ['Gäste-WC', 'bad'], ['Fitnessraum', 'fitness'], ['Kinderzimmer Mia', 'kinderzimmer'], ['Eingangshalle', 'flur'],
      ['Galerie oben', 'flur'], ['Wohnküche', 'kueche'], ['Bad 2', 'bad'], ['Salon', 'wohnzimmer'], ['Dachterrasse', 'terrasse'], ['Schrankraum', undefined], ['Turmzimmer', undefined], ['Tresor', undefined],
    ];
    for (const [name, want] of cases) expect(templateName(name), name).toBe(want);
  });
});
