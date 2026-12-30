import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventBus } from '../../core/events';
import { createWorldStore } from '../../core/store';
import { clearPolyHavenCache, gltfDataUrl, isPolyHavenId, parseAssets, pickDiffuse, pickGltf, rankHits, rewriteGltf } from './polyhaven';
import { executeTool, type RunCounters, type ToolContext } from './tools';

// Nachgestellte Antworten der Poly-Haven-API (gekürzt, Struktur wie im Original)
const ASSETS_MODELS = {
  Barrel_01: { name: 'Barrel 01', type: 2, categories: ['props', 'containers'], tags: ['wood', 'barrel', 'medieval'], dimensions: [563, 563, 880], polycount: 2304, authors: { 'Rico Cilliers': 'All' }, download_count: 5000 },
  ArmChair_01: { name: 'Arm Chair 01', type: 2, categories: ['furniture', 'seating'], tags: ['chair', 'armchair', 'fabric'], dimensions: [848, 766, 1065], polycount: 9000, authors: { Kless: 'All' }, download_count: 9000 },
  GreenChair_01: { name: 'Green Chair 01', type: 2, categories: ['furniture'], tags: ['chair', 'retro'], dimensions: [673, 664, 1058], authors: {}, download_count: 100 },
  'bad id!': { name: 'Hack' },
};
const FILES_MODEL = {
  gltf: {
    '1k': {
      gltf: {
        url: 'https://dl.polyhaven.org/file/ph-assets/Models/gltf/1k/Barrel_01/Barrel_01_1k.gltf',
        include: {
          'Barrel_01.bin': { url: 'https://dl.polyhaven.org/file/ph-assets/Models/gltf/8k/Barrel_01/Barrel_01.bin' },
          'textures/Barrel_01_diff_1k.jpg': { url: 'https://dl.polyhaven.org/file/ph-assets/Models/jpg/1k/Barrel_01/Barrel_01_diff_1k.jpg' },
        },
      },
    },
  },
};
const GLTF = JSON.stringify({ asset: { version: '2.0' }, buffers: [{ uri: 'Barrel_01.bin', byteLength: 10 }], images: [{ uri: 'textures/Barrel_01_diff_1k.jpg' }] });
const FILES_TEXTURE = { Diffuse: { '1k': { jpg: { url: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/plastered_wall_04/plastered_wall_04_diff_1k.jpg' } } }, nor_gl: {} };

describe('Poly Haven: reine Funktionen', () => {
  it('ids: Groß-/Kleinschreibung erlaubt, Sonderzeichen nicht', () => {
    expect(isPolyHavenId('ArmChair_01')).toBe(true);
    expect(isPolyHavenId('plastered_wall_04')).toBe(true);
    expect(isPolyHavenId('../etc')).toBe(false);
    expect(isPolyHavenId('bad id!')).toBe(false);
  });

  it('parseAssets: Maße in Metern (Breite × Tiefe × Höhe), ungültige ids verworfen', () => {
    const hits = parseAssets(ASSETS_MODELS, 'models');
    expect(hits.map((h) => h.id)).not.toContain('bad id!');
    const barrel = hits.find((h) => h.id === 'Barrel_01')!;
    expect(barrel.sizeM).toEqual([0.56, 0.56, 0.88]);
    expect(barrel.authors).toEqual(['Rico Cilliers']);
  });

  it('rankHits: Name und Tags zählen, Beliebtheit entscheidet bei Gleichstand', () => {
    const hits = parseAssets(ASSETS_MODELS, 'models');
    expect(rankHits(hits, 'chair', 5).map((h) => h.id)).toEqual(['ArmChair_01', 'GreenChair_01']);
    expect(rankHits(hits, 'wooden barrel', 5)[0].id).toBe('Barrel_01');
    expect(rankHits(hits, 'spaceship', 5)).toEqual([]);
  });

  it('pickGltf + rewriteGltf: relative Pfade werden zu absoluten Poly-Haven-Adressen', () => {
    const pick = pickGltf(FILES_MODEL, '2k')!; // 2k fehlt → 1k
    expect(pick.url).toMatch(/Barrel_01_1k\.gltf$/);
    const out = JSON.parse(rewriteGltf(GLTF, pick.include));
    expect(out.buffers[0].uri).toBe('https://dl.polyhaven.org/file/ph-assets/Models/gltf/8k/Barrel_01/Barrel_01.bin');
    expect(out.images[0].uri).toMatch(/Models\/jpg\/1k\/Barrel_01\/Barrel_01_diff_1k\.jpg$/);
    expect(() => rewriteGltf(GLTF, {})).toThrow(/fehlt/);
  });

  it('pickGltf nimmt nur Adressen von polyhaven.org/.com an', () => {
    const evil = { gltf: { '1k': { gltf: { url: 'https://evil.example/x.gltf', include: {} } } } };
    expect(pickGltf(evil, '1k')).toBeNull();
  });

  it('gltfDataUrl ist eine glTF-Daten-URL, die Cloudparty als .gltf erkennt', async () => {
    const url = gltfDataUrl('{"asset":{"version":"2.0"},"x":"äöü"}');
    expect(url.startsWith('data:model/gltf+json;base64,')).toBe(true);
    const { pluginExtensionFor } = await import('../../world/entities/model');
    expect(pluginExtensionFor(url)).toBe('.gltf');
    const decoded = new TextDecoder().decode(Uint8Array.from(atob(url.split(',')[1]), (c) => c.charCodeAt(0)));
    expect(decoded).toContain('äöü');
  });

  it('pickDiffuse liefert die Farbtextur', () => {
    expect(pickDiffuse(FILES_TEXTURE, '1k')).toMatch(/plastered_wall_04_diff_1k\.jpg$/);
    expect(pickDiffuse(FILES_MODEL, '1k')).toBeNull();
  });
});

describe('Poly Haven: Werkzeuge', () => {
  const routes: Record<string, unknown> = {
    'https://api.polyhaven.com/assets?t=models': ASSETS_MODELS,
    'https://api.polyhaven.com/files/Barrel_01': FILES_MODEL,
    'https://api.polyhaven.com/info/Barrel_01': ASSETS_MODELS.Barrel_01,
    'https://api.polyhaven.com/files/plastered_wall_04': FILES_TEXTURE,
    'https://api.polyhaven.com/info/plastered_wall_04': { name: 'Plastered Wall 04', type: 1, dimensions: [3199.9998, 3199.9998], authors: {} },
  };
  beforeEach(() => {
    clearPolyHavenCache();
    vi.stubGlobal('fetch', async (url: string) => {
      if (url.endsWith('.gltf')) return new Response(GLTF, { status: 200 });
      if (url in routes) return new Response(JSON.stringify(routes[url]), { status: 200, headers: { 'content-type': 'application/json' } });
      return new Response('nicht gefunden', { status: 404 });
    });
  });
  afterEach(() => vi.unstubAllGlobals());

  function setup(internet = true) {
    const bus = new EventBus();
    const store = createWorldStore(bus);
    store.getState().setCanBuild(true);
    const fetchImage = vi.fn(async () => ({ dataUrl: 'data:image/jpeg;base64,AAA', width: 1024, height: 1024 }));
    const ctx: ToolContext = { store, bus, getAvatar: () => ({ position: [0, 0, 6], yaw: 0 }), confirm: async () => true, imageSearch: internet, fetchImage };
    const counters: RunCounters = { toolCalls: 0, newEntities: 0, removals: 0 };
    return { store, fetchImage, run: (name: string, input: unknown) => executeTool(name, input, ctx, counters) };
  }

  it('ohne Internet-Erlaubnis: freundliche Meldung, kein Abruf', async () => {
    const t = setup(false);
    const r = await t.run('polyhaven_search', { query: 'chair' });
    expect(r.ok).toBe(false);
    expect(r.content).toMatch(/ausgeschaltet/);
  });

  it('polyhaven_search liefert asset_id, Maße und Hinweis', async () => {
    const t = setup();
    const r = await t.run('polyhaven_search', { query: 'chair' });
    expect(r.ok).toBe(true);
    expect(r.content).toContain('ArmChair_01');
    expect(r.content).toMatch(/Breite × Tiefe × Höhe/);
  });

  it('polyhaven_place legt ein Modell mit umgeschriebener glTF-Datei, echten Maßen und Lizenz an', async () => {
    const t = setup();
    const r = await t.run('polyhaven_place', { asset_id: 'Barrel_01', position: [2, 0, 3] });
    expect(r.ok).toBe(true);
    const e = Object.values(t.store.getState().entities).find((x) => x.ref === 'EntitySpec.model')!;
    expect(e.transform.pos).toEqual([2, 0, 3]);
    expect(e.name).toBe('Barrel 01');
    expect(e.state).toMatchObject({ realScale: true, polyhaven: 'Barrel_01' });
    expect(String(e.state?.credit)).toMatch(/CC0/);
    const gltf = atob(e.modelUrl!.split(',')[1]);
    expect(gltf).toContain('https://dl.polyhaven.org/file/ph-assets/Models/gltf/8k/Barrel_01/Barrel_01.bin');
  });

  it('polyhaven_place mit unbekanntem Asset: Fehler ohne neues Objekt', async () => {
    const t = setup();
    const r = await t.run('polyhaven_place', { asset_id: 'Gibtsnicht_01', position: [0, 0, 0] });
    expect(r.ok).toBe(false);
    expect(Object.values(t.store.getState().entities).some((x) => x.ref === 'EntitySpec.model')).toBe(false);
  });

  it('polyhaven_texture setzt die Farbtextur und schätzt uv_scale aus Objekt- und Kachelgröße', async () => {
    const t = setup();
    t.store.getState().addEntity({ id: 'wand', ref: 'EntitySpec.box', transform: { pos: [0, 2, 0], rot: [0, 0, 0, 1], scale: [16, 4, 0.3] }, material: { color: '#ffffff', pattern: 'karo' } });
    const r = await t.run('polyhaven_texture', { id: 'wand', asset_id: 'plastered_wall_04' });
    expect(r.ok).toBe(true);
    expect(t.fetchImage).toHaveBeenCalledWith(expect.stringMatching(/plastered_wall_04_diff_1k\.jpg$/));
    const m = t.store.getState().entities.wand.material!;
    expect(m.textureUrl).toBe('data:image/jpeg;base64,AAA');
    expect(m.uvScale).toBeCloseTo(5, 1); // 16 m / 3,2 m
    expect(m.pattern).toBeUndefined();
  });
});
