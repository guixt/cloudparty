// @vitest-environment jsdom
import { ArcRotateCamera } from '@babylonjs/core/Cameras/arcRotateCamera';
import { NullEngine } from '@babylonjs/core/Engines/nullEngine';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { Scene } from '@babylonjs/core/scene';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Vec2 } from '../../../shared/freeform/types';
import { SITE_EXTENSION_KEY, emptySite, normalizeSite, pointInPolygon, type SiteSpec } from '../../../shared/site';
import { BUILD_CAMERA_NAME } from '../../build/camera';
import type { GameContext } from '../../core/context';
import { EventBus } from '../../core/events';
import { createWorldStore } from '../../core/store';
import { isBuildOnly } from '../../world/entities/parts';
import { saveSite } from '../core/api';
import { focusZone } from './focus';
import { SiteOverlay } from './overlay';
import { LABEL_UPS, OVERLAY_LIFT, buildOverlay, dashes, labelCorners, labelQuadrant, labelSpot, shownLevels, zoneColors, zoneOutline } from './overlay.logic';
import { ALL_LEVELS, setSiteOverlayShown, siteUi } from './state';

const L_ROOM: Vec2[] = [[0, 0], [6, 0], [6, 2], [2, 2], [2, 6], [0, 6]];
const plan = (): SiteSpec =>
  normalizeSite({
    levels: [{ id: 'eg', name: 'Erdgeschoss', floorY: 1, height: 3 }, { id: 'og', name: 'Obergeschoss', floorY: 4.2, height: 2.8 }],
    zones: [
      { id: 'suite', name: 'Suite', level: 'eg', use: 'Zimmer', polygon: L_ROOM, doors: [{ at: [3, 0.1], width: 1 }] },
      { id: 'bad', name: 'Bad', level: 'eg', polygon: [[3, 3], [3, 6], [6, 6], [6, 3]] },
      { id: 'z2', name: 'Zimmer 2', level: 'og', use: 'zimmer', polygon: [[0, 0], [4, 0], [4, 3], [0, 3]] },
    ],
    lines: [{ id: 'achse', name: 'Achse', path: [{ p: [0, 8] }, { p: [6, 8], bulge: 1 }, { p: [9, 8] }] }],
    openings: [{ id: 'auge', levels: ['og'], center: [5, 5], size: [2, 2], shape: 'round' }],
  });

describe('Rechenteil', () => {
  it('Geschosswahl, unbekannte id zeigt alle', () => {
    expect(shownLevels(plan(), 'og').map((l) => l.id)).toEqual(['og']);
    expect(shownLevels(plan(), ALL_LEVELS)).toHaveLength(2);
    expect(shownLevels(plan(), 'weg')).toHaveLength(2);
  });
  it('gleiche Nutzung = gleiche Farbe', () => {
    const c = zoneColors(plan());
    expect(c.get('suite')).toEqual(c.get('z2'));
    expect(c.get('bad')).not.toEqual(c.get('suite'));
  });
  it('Tür wird zur Lücke auf der nächsten Kante', () => {
    const { border, doors } = zoneOutline(plan().zones[0]);
    expect(doors).toEqual([[[2.5, 0], [3.5, 0]]]);
    expect(border).toHaveLength(7);
    expect(border.some(([a, b]) => a[1] === 0 && b[1] === 0 && Math.min(a[0], b[0]) < 3 && Math.max(a[0], b[0]) > 3)).toBe(false);
  });
  it('Striche laufen über Ecken und enden', () => {
    const d = dashes([[0, 0], [1, 0], [1, 1], [0, 1]], true, 0.3);
    const sum = d.reduce((s, [a, b]) => s + Math.hypot(b[0] - a[0], b[1] - a[1]), 0);
    expect(sum).toBeCloseTo(2.1, 3); // 4 m: 6 volle Perioden (1,8 m) + ein ganzer Strich
  });
  it('Beschriftung liegt auch im L-Raum innen und passt in den Raum', () => {
    const spot = labelSpot(L_ROOM);
    expect(pointInPolygon(spot.at, L_ROOM)).toBe(true);
    for (let q = 0; q < 4; q++) {
      const c = labelCorners({ title: 'x', at: [spot.at[0], 0, spot.at[1]], half: spot.half }, q);
      for (let i = 0; i < 12; i += 3) expect(pointInPolygon([c[i], c[i + 2]], L_ROOM)).toBe(true);
    }
  });
  it('im schmalen Flur liegt die Schrift längs, sonst quer zum Betrachter', () => {
    const extent = (half: Vec2) => {
      const c = labelCorners({ title: 'x', at: [0, 0, 0], half }, 0);
      return [Math.abs(c[3] - c[0]), Math.abs(c[5] - c[2])];
    };
    const [fx, fz] = extent([0.8, 4]);
    expect(fz).toBeGreaterThan(fx);
    const [rx, rz] = extent([2, 2.5]);
    expect(rx).toBeGreaterThan(rz);
  });
  it('Schrift dreht zum Betrachter, an der Diagonale ohne Flackern', () => {
    LABEL_UPS.forEach((up, i) => expect(labelQuadrant(up, 0)).toBe(i));
    expect(labelQuadrant([0.72, 0.69], 0)).toBe(0);
    expect(labelQuadrant([0, 0], 2)).toBe(2);
  });
  it('Fläche deckt den Umriss ab, je Geschoss in der richtigen Höhe', () => {
    const g = buildOverlay({ ...plan(), lines: [], openings: [], zones: [{ ...plan().zones[0], doors: undefined }] }, 'eg');
    let area = 0;
    // Die Fläche steht zuerst im Netz: 6 Ecken → 4 Dreiecke.
    for (let t = 0; t < 12; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => g.indices[t + k] * 3).map((i) => [g.positions[i], g.positions[i + 2]]);
      area += Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2;
    }
    expect(area).toBeCloseTo(20, 6);
    expect(new Set(g.positions.filter((_, i) => i % 3 === 1))).toEqual(new Set([1 + OVERLAY_LIFT]));
    expect(g.labels[0]).toMatchObject({ title: 'Suite', sub: '20,0 m²' });
  });
  it('kommt mit leerem Plan und überkreuztem Umriss zurecht', () => {
    expect(buildOverlay(emptySite(), ALL_LEVELS).indices).toHaveLength(0);
    const s = plan();
    s.zones[0].polygon = [[0, 0], [4, 4], [4, 0], [0, 5]];
    expect(buildOverlay(s, ALL_LEVELS).positions.every(Number.isFinite)).toBe(true);
  });
});

/** Zeichenfläche ohne Pixel; jsdom hat keinen 2D-Kontext. */
function fakeCanvas() {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => null) as never);
}

describe('SiteOverlay', () => {
  afterEach(() => {
    setSiteOverlayShown(false);
    siteUi.setState({ level: ALL_LEVELS });
    vi.restoreAllMocks();
  });

  it('nur im Baumodus und eingeschaltet; nicht klickbar, buildOnly, rückstandsfrei', () => {
    fakeCanvas();
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const bus = new EventBus();
    const store = createWorldStore(bus);
    const ctx = { scene, bus, store, engine } as unknown as GameContext;
    new ArcRotateCamera(BUILD_CAMERA_NAME, 0, 0.8, 10, Vector3.Zero(), scene); // blickt nach −x: Schrift muss gedreht sein
    const before = { textures: scene.textures.length, materials: scene.materials.length };
    const overlay = new SiteOverlay(ctx);
    overlay.attach();
    saveSite(ctx, plan());
    setSiteOverlayShown(true);
    expect(scene.meshes).toHaveLength(0);
    store.getState().setMode('build');
    expect(scene.meshes.map((m) => m.name)).toEqual(['site.overlay', 'site.overlay.labels']);
    for (const m of scene.meshes) {
      expect(isBuildOnly(m)).toBe(true);
      expect(m.isPickable).toBe(false);
      expect(m.isVisible).toBe(true);
    }
    const p = scene.meshes[1].getVerticesData('position') as ArrayLike<number>;
    expect(p[3] - p[0]).toBeCloseTo(0);
    expect(p[5] - p[2]).toBeGreaterThan(0.1);
    const all = scene.meshes[0].getTotalVertices();
    siteUi.setState({ level: 'og' });
    expect(scene.meshes[0].getTotalVertices()).toBeLessThan(all);
    saveSite(ctx, emptySite());
    expect(scene.meshes).toHaveLength(0);
    // Zurückrollen eines Stapels schreibt nur den Wert, ohne site.changed.
    store.getState().setExtension(SITE_EXTENSION_KEY, plan());
    expect(scene.meshes).toHaveLength(2);
    store.getState().setMode('play');
    expect(scene.meshes).toHaveLength(0);
    store.getState().setMode('build');
    overlay.dispose();
    saveSite(ctx, plan());
    expect(scene.meshes).toHaveLength(0);
    expect({ textures: scene.textures.length, materials: scene.materials.length }).toEqual(before);
    scene.dispose();
    engine.dispose();
  });

  it('focusZone richtet die Kamera auf die Zone und blickt von oben', () => {
    const engine = new NullEngine();
    const scene = new Scene(engine);
    const cam = new ArcRotateCamera('c', 0.4, 1.5, 30, Vector3.Zero(), scene);
    focusZone(cam, plan().zones[2], plan().levels[1]);
    expect(cam.target.asArray()).toEqual([2, 4.2, 1.5]);
    expect(cam.alpha).toBeCloseTo(0.4);
    expect(cam.beta).toBeLessThan(1);
    expect(cam.radius).toBeCloseTo(8);
    scene.dispose();
    engine.dispose();
  });
});
