import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { createDefaultWorld } from '../../../shared/defaultWorld';
import { SITE_EXTENSION_KEY, emptySite, normalizeSite, type SiteSpec } from '../../../shared/site';
import type { EntitySpec, Quat, Vec3 } from '../../../shared/types';
import { INTENDED_KEY } from '../../ai/core/overlap';
import { EventBus } from '../../core/events';
import { createWorldStore } from '../../core/store';
import { blenderToBabylonPos, blenderToBabylonRot } from './blenderImport';
import { buildBlenderScript } from './blenderScript';
import { entityExtras, selectExportEntities, type ExportResult } from './gltf';
import { blenderLightWatts, buildManifest, levelAt, manifestFileName, placeInSite } from './manifest';

const SITE: SiteSpec = {
  ...emptySite(),
  levels: [
    { id: 'eg', name: 'Erdgeschoss', floorY: 0, height: 3 },
    { id: 'og', name: 'Obergeschoss', floorY: 3.6, height: 2.5 },
  ],
  zones: [{ id: 'bad', name: 'Bad', level: 'og', polygon: [[0, 0], [4, 0], [4, 4], [0, 4]] }],
};
const HALF = Math.SQRT1_2;
const ent = (id: string, ref: string, pos: Vec3, extra: Partial<EntitySpec> = {}, rot: Quat = [0, 0, 0, 1], scale: Vec3 = [1, 1, 1]): EntitySpec => ({ id, ref: `EntitySpec.${ref}`, transform: { pos, rot, scale }, ...extra });

const ENTITIES: EntitySpec[] = [
  ent('wand', 'box', [2, 1.5, 0], { name: 'Wand Süd', group: 'g_haus', groupName: 'Haus', material: { preset: 'stein', color: '#cccccc' }, script: { source: 'function onClick() {}', enabled: true } }),
  ent('wanne', 'freeform', [1, 3.6, 1], { name: 'Wanne', state: { kind: 'sweep', path: [{ p: [0, 0] }, { p: [1, 0] }], height: 0.6, thickness: 0.1 } }),
  ent('baum', 'tree', [20, 40, 5]),
  ent('licht', 'light', [1, 5.5, 2], { name: 'Deckenlicht', material: { color: '#ff0000' }, state: { intensity: 2, range: 8 }, group: 'g_haus', groupName: 'Haus' }),
  // um 90° um z gekippt und doppelt so groß: die Lampe sitzt 4,4 m neben dem Fuß
  ent('laterne', 'lantern', [10, 0, 0], { state: { on: false } }, [0, 0, HALF, HALF], [2, 2, 2]),
  ent('teich', 'water', [5, 0, 6], { state: { waves: 0.9 } }, [0, 0, 0, 1], [8, 1, 6]),
  ent('spiegel', 'mirror', [0, 1, 2], { material: { preset: 'spiegel', mirror: true } }, [0, HALF, 0, HALF], [1.6, 2.2, 1]),
  ent('start', 'avatar-spawn', [0, 0, -8]),
];

function setup() {
  const store = createWorldStore(new EventBus());
  store.getState().loadWorld({
    ...createDefaultWorld('Haus am See', 't'),
    entities: ENTITIES,
    extensions: { [SITE_EXTENSION_KEY]: SITE, [INTENDED_KEY]: { pairs: ['wand|wanne', 'baum|weg'], ids: ['g_haus', 'laterne', 'gibtsnicht'] } },
  });
  return { store };
}
const resultFor = (ids?: readonly string[]): ExportResult => {
  const { chosen, skipped } = selectExportEntities(ENTITIES, ids);
  return { blob: new Blob([]), fileName: 'Haus-am-See.glb', entities: chosen.length, skipped };
};
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const manifest = (ids?: readonly string[]): any => JSON.parse(JSON.stringify(buildManifest(setup(), resultFor(ids), ids)));
const idsOf = (list: { id: string }[]) => list.map((x) => x.id);

describe('Geschoss und Zone', () => {
  it('Höhen: im Raum, Bodenplatte zwischen den Geschossen, außerhalb', () => {
    expect([1.5, -0.2, 3.2, 5, 9, -2].map((y) => levelAt(SITE, y))).toEqual(['eg', 'eg', 'og', 'og', undefined, undefined]);
  });
  it('Freiform zählt mit ihrer Mitte, nicht mit dem Ursprung', () => {
    const fern = ent('f', 'freeform', [0, 0, 0], { state: { kind: 'sweep', path: [{ p: [1, 2] }, { p: [3, 2] }], height: 1, thickness: 0.2, y: 0 } });
    expect(placeInSite(SITE, { ...fern, transform: { ...fern.transform, pos: [0, 3.2, 0] } })).toEqual({ level: 'og', zone: 'bad' });
    expect(placeInSite(SITE, { ...fern, transform: { ...fern.transform, pos: [30, 0, 0] } })).toEqual({ level: 'eg' });
  });
  it('Teil knapp unter der Decke bleibt im unteren Geschoss, auch wenn nur darüber eine Zone liegt', () => {
    const dicht: SiteSpec = { ...SITE, levels: [{ ...SITE.levels[0], height: 2.8 }, { ...SITE.levels[1], floorY: 3 }] };
    expect(placeInSite(dicht, ent('l', 'light', [1, 2.75, 1]))).toEqual({ level: 'eg' });
    expect(placeInSite(dicht, ent('p', 'box', [1, 2.9, 1]))).toEqual({ level: 'og', zone: 'bad' });
  });
  it('Extras nur mit Bauplan', () => {
    const e = ent('x', 'box', [1, 4, 1]);
    expect(entityExtras(e, SITE)).toMatchObject({ cp_id: 'x', cp_level: 'og', cp_zone: 'bad' });
    expect(entityExtras(e)).toEqual({ cp_id: 'x', cp_ref: 'EntitySpec.box' });
    expect(entityExtras(e, emptySite())).toEqual(entityExtras(e));
  });
});

describe('Manifest', () => {
  it('Kopf, Bauplan und Objekte der .glb', () => {
    const m = manifest();
    expect(m).toMatchObject({ cloudparty_manifest: 1, world: { name: 'Haus am See' }, glb: 'Haus-am-See.glb', partial: false, unit: 'm', axes: { rule: 'Blender = (-x, -z, y)' }, site: normalizeSite(SITE) });
    expect(idsOf(m.objects)).toEqual(['wand', 'wanne', 'baum', 'laterne']);
    expect(m.objects[0]).toEqual({ id: 'wand', ref: 'EntitySpec.box', name: 'Wand Süd', group: 'g_haus', groupName: 'Haus', level: 'eg', role: 'Struktur', material: { preset: 'stein', color: '#cccccc' }, script: { length: 21, enabled: true } });
    expect(m.objects[1]).toMatchObject({ level: 'og', zone: 'bad', freeform: 'sweep' });
    expect(m.objects[2]).toEqual({ id: 'baum', ref: 'EntitySpec.tree', role: 'Natur' });
    expect(m.scripts).toEqual([{ id: 'wand', name: 'Wand Süd', enabled: true, length: 21, source: 'function onClick() {}' }]);
  });
  it('Lichter mit Lage in beiden Systemen, Farbe und Leistung', () => {
    const [licht, laterne] = manifest().lights;
    expect(licht).toMatchObject({ id: 'licht', level: 'og', zone: 'bad', enabled: true, color: '#ff0000', intensity: 2, range: 8, cloudparty: { pos: [1, 5.5, 2] }, blender: { pos: [-1, -2, 5.5], color: [1, 0, 0], watts: 226.2 } });
    expect(laterne).toMatchObject({ id: 'laterne', enabled: false, range: 14, cloudparty: { pos: [5.6, 0, 0] }, blender: { pos: [-5.6, 0, 0] } });
  });
  it('Leistung: gleiche Helligkeit bei einem Viertel der Reichweite', () => {
    const [i, r] = [1.5, 12];
    const d = r / 4;
    expect(blenderLightWatts(i, r) / (4 * Math.PI ** 2 * d * d)).toBeCloseTo((3 * i * (1 - d / r)) / Math.PI, 9);
  });
  it('Wasser, Spiegel und Startpunkt mit Parametern; Umrechnung ist umkehrbar', () => {
    const m = manifest();
    expect(m.water[0]).toMatchObject({ id: 'teich', state: { waves: 0.9 }, cloudparty: { scale: [8, 1, 6] }, blender: { pos: [-5, -6, 0], scale: [8, 6, 1] } });
    expect(idsOf(m.spawns)).toEqual(['start']);
    const s = m.mirrors[0];
    expect(s).toMatchObject({ id: 'spiegel', material: { preset: 'spiegel' } });
    blenderToBabylonPos(s.blender.pos).forEach((v, i) => expect(v).toBeCloseTo(s.cloudparty.pos[i], 4));
    blenderToBabylonRot(s.blender.rot).forEach((v, i) => expect(v).toBeCloseTo(s.cloudparty.rot[i], 4));
  });
  it('gewollte Durchdringungen nur mit vorhandenen Teilen', () => {
    expect(manifest().intended).toEqual({ pairs: ['wand|wanne'], ids: ['g_haus', 'laterne'] });
  });
  it('Teil-Export enthält nur die Auswahl', () => {
    const m = manifest(['wanne', 'teich']);
    expect(m.partial).toBe(true);
    expect(idsOf(m.objects)).toEqual(['wanne']);
    expect(idsOf(m.water)).toEqual(['teich']);
    expect([m.lights, m.mirrors, m.spawns, m.scripts]).toEqual([[], [], [], []]);
    expect(m.intended).toEqual({ pairs: [], ids: [] });
  });
});

/** Kleiner Ersatz für Blenders `bpy`: echte Sammlungen, Objekte und Lichter, alles Übrige als Attrappe. */
const FAKE_BPY = `
import sys, json
from unittest.mock import MagicMock
class Kids(list):
    link = list.append
class Coll(dict):
    __hash__ = object.__hash__
    __eq__ = object.__eq__
    def __init__(self, name):
        super().__init__(); self.name = name; self.kids = self.children = Kids(); self.objs = []
        self.objects = MagicMock(); self.objects.link = self.link; self.objects.unlink = self.unlink
    def link(self, o): self.objs.append(o); o.users_collection.append(self)
    def unlink(self, o): self.objs.remove(o); o.users_collection.remove(self)
class Obj(dict):
    def __init__(self, name, data=None, **props):
        super().__init__(props); self.name = name; self.data = data; self.type = 'EMPTY'
        self.users_collection = []; self.hide_render = False; self.constraints = MagicMock(); objects.append(self)
    __hash__ = object.__hash__
objects = []
bpy = MagicMock()
root = Coll('Szene')
bpy.context.scene.collection = root
bpy.data.filepath = ''
class Objects(list):
    def new(self, name, data): return Obj(name, data)
objects = Objects()
bpy.data.objects = objects
bpy.data.collections.new = Coll
bpy.data.lights.new = lambda name, kind: type('Light', (), {'kind': kind})()
sys.modules['bpy'] = bpy
sys.modules['mathutils'] = MagicMock()
import math
math.asin = lambda v: 0
math.atan2 = lambda a, b: 0
max_, min_ = max, min
def count(c): return sum(1 + count(k) for k in c.kids)
def tree(c): return {'objs': [o.name for o in c.objs], 'kids': {k.name: tree(k) for k in c.kids}}
for name, props in [('Wand', {'cp_id': 'wand', 'cp_group': 'g_haus', 'cp_group_name': 'Haus'}), ('Wanne', {'cp_id': 'wanne'}), ('Baum', {'cp_id': 'baum'}), ('Haus', {'cp_group': 'g_haus', 'cp_group_name': 'Haus'})]:
    root.link(Obj(name, **props))
import builtins
builtins.max = lambda *a: 0 if any(isinstance(x, MagicMock) for x in a) else max_(*a)
source = open(sys.argv[1], encoding='utf-8').read()
runs = []
for _ in range(int(sys.argv[2])):
    exec(compile(source, sys.argv[1], 'exec'), {'__file__': sys.argv[1], '__name__': '__main__'})
lamps = [{'name': o.name, 'kind': o.data.kind, 'pos': o.location, 'watts': o.data.energy, 'hidden': o.hide_render} for o in objects if o.get('cp_light')]
print('ERGEBNIS' + json.dumps({'collections': count(root), 'tree': tree(root), 'lamps': lamps}))
`;
const hasPython = spawnSync('python3', ['--version']).status === 0;

describe.skipIf(!hasPython)('Blender-Skript mit Manifest', () => {
  const world = createDefaultWorld('Haus am See', 't');
  const script = buildBlenderScript({ glbFile: 'Haus-am-See.glb', world });
  function run(files: Record<string, string>, runs = 1) {
    const dir = mkdtempSync(join(tmpdir(), 'cp-blender-'));
    try {
      for (const [name, text] of Object.entries({ 'skript.py': script, 'attrappe.py': FAKE_BPY, ...files })) writeFileSync(join(dir, name), text);
      const r = spawnSync('python3', [join(dir, 'attrappe.py'), join(dir, 'skript.py'), String(runs)], { encoding: 'utf-8', cwd: dir, env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
      expect(r.stderr).toBe('');
      return JSON.parse(r.stdout.split('ERGEBNIS')[1]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }
  it('ist gültiges Python', () => {
    const r = spawnSync('python3', ['-c', 'import ast, sys; ast.parse(sys.stdin.buffer.read())'], { input: script, encoding: 'utf-8' });
    expect(r.stderr).toBe('');
    expect(script).toContain(`MANIFEST_NAME = "${manifestFileName('Haus-am-See.glb')}"`);
  });
  it('legt Collections je Geschoss mit Gruppen darunter und Punktlichter an, auch beim zweiten Lauf nur einmal', () => {
    const files = { 'Haus-am-See-manifest.json': JSON.stringify(manifest()) };
    const { tree, lamps } = run(files);
    expect(tree.objs.slice(0, 1)).toEqual(['Baum']);
    expect(tree.kids['Erdgeschoss']).toEqual({ objs: ['Licht'], kids: { Haus: { objs: ['Wand', 'Haus'], kids: {} } } });
    // Das Licht der Gruppe „Haus“ hängt im Obergeschoss; die liegende Laterne steht auf Höhe des Erdgeschosses.
    expect(tree.kids['Obergeschoss']).toMatchObject({ objs: ['Wanne'], kids: { Haus: { objs: ['Deckenlicht'] } } });
    expect(lamps).toHaveLength(2);
    expect(lamps[0]).toEqual({ name: 'Deckenlicht', kind: 'POINT', pos: [-1, -2, 5.5], watts: 226.2, hidden: false });
    expect(lamps[1].hidden).toBe(true);
    const again = run(files, 2);
    expect(again.lamps).toHaveLength(2);
    expect(again.tree.kids).toEqual(tree.kids);
    expect(again.collections).toBe(4);
  });
  it('ohne oder mit unlesbarem Manifest wie bisher: nur Gruppen', () => {
    for (const files of [{}, { 'Haus-am-See-manifest.json': '{kaputt' }] as Record<string, string>[]) {
      const { tree, lamps } = run(files);
      expect(tree.kids).toEqual({ Haus: { objs: ['Wand'], kids: {} } });
      expect(tree.objs.slice(0, 3)).toEqual(['Wanne', 'Baum', 'Haus']);
      expect(lamps).toEqual([]);
    }
  });
});
