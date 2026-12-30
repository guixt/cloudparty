/**
 * Blender-Skript (Option C): richtet nach dem Import der .glb Collections, Sonne, Himmel, Kamera und eine einfache Insel ein.
 * Liegt das Export-Manifest daneben, kommen Punktlichter und Collections je Geschoss (mit den Gruppen darunter) dazu,
 * außerdem jede Kamerafahrt als bewegte Kamera; die Bewegungen der Objekte stehen als Animation in der .glb.
 * Das Skript wird als Text erzeugt (reine Funktion, testbar); ausgeführt wird es in Blenders Skript-Fenster (Alt+P).
 * Koordinaten: Der Babylon-Exporter spiegelt X (links- → rechtshändig, glTF = (−x, y, z)); der Blender-Import macht daraus (x, −z, y). Insgesamt Blender = (−x, −z, y).
 */
import type { WorldSpec } from '../../../shared/types';
import { SKY_PRESETS, customSkyLook, kelvinToRgb, parseLightDirection, sunVector, type Rgb } from '../../engine/environment/presets';
import { MANIFEST_VERSION, manifestFileName } from './manifest';

export { buildBlenderReturnScript, type BlenderReturnScriptInput } from './blenderReturnScript';

export interface BlenderScriptInput {
  /** Dateiname der .glb (liegt neben dem Skript bzw. der .blend-Datei). */
  glbFile: string;
  world: WorldSpec;
}

const py = (n: number) => (Math.round(n * 1000) / 1000).toString();
const tuple = (v: readonly number[]) => `(${v.map(py).join(', ')})`;
const pyString = (s: string) => JSON.stringify(s);

export function skyColors(world: WorldSpec): { top: Rgb; horizon: Rgb } {
  const sky = world.environment.sky;
  const look = sky.preset === 'custom' ? customSkyLook(sky.color) : SKY_PRESETS[sky.preset];
  return { top: look.top, horizon: look.horizon };
}

export function buildBlenderScript({ glbFile, world }: BlenderScriptInput): string {
  const env = world.environment;
  const dir = parseLightDirection(env.light.direction);
  const sun = sunVector(dir);
  const sunBlender: [number, number, number] = [-sun[0], -sun[2], sun[1]];
  const sunColor = kelvinToRgb(env.light.temperatureK);
  const sky = skyColors(world);
  const island = world.island ?? { radius: 40, depth: 18 };
  const radius = island.radius;
  const depth = island.depth;
  const energy = Math.max(0.5, env.light.intensity * 2.2);

  return `# Cloudparty -> Blender (erzeugt von Cloudparty)
# Anleitung: In Blender "Scripting" öffnen, diese Datei laden und mit Alt+P ausführen.
# Die .glb-Datei muss im selben Ordner liegen wie diese Datei (oder die .blend-Datei);
# sonst GLB_PATH unten auf den vollständigen Pfad setzen.
# Liegt auch die Manifest-Datei (…-manifest.json) dort, entstehen zusätzlich Punktlichter und eine Collection je Geschoss.
import bpy, os, math, json
from mathutils import Vector

GLB_NAME = ${pyString(glbFile)}
GLB_PATH = ""  # leer = neben dieser Datei / der .blend suchen
MANIFEST_NAME = ${pyString(manifestFileName(glbFile))}
SUN_DIRECTION = ${tuple(sunBlender)}   # Richtung zur Sonne (Blender-Koordinaten)
SUN_COLOR = ${tuple(sunColor)}
SUN_ENERGY = ${py(energy)}
SKY_TOP = ${tuple(sky.top)}
SKY_HORIZON = ${tuple(sky.horizon)}
ISLAND_RADIUS = ${py(radius)}
ISLAND_DEPTH = ${py(depth)}

def find_file(name):
    folders = []
    if GLB_PATH:
        folders.append(os.path.dirname(os.path.abspath(GLB_PATH)))
    try:
        folders.append(os.path.dirname(os.path.abspath(__file__)))
    except NameError:
        pass
    if bpy.data.filepath:
        folders.append(os.path.dirname(bpy.data.filepath))
    folders.append(os.getcwd())
    for folder in folders:
        candidate = os.path.join(folder, name)
        if os.path.exists(candidate):
            return candidate
    return os.path.join(folders[0], name)

def load_manifest():
    path = find_file(MANIFEST_NAME)
    if not os.path.exists(path):
        print("Cloudparty: kein Manifest gefunden (", path, "), Lichter und Geschosse entfallen.")
        return None
    try:
        with open(path, encoding="utf-8") as handle:
            data = json.load(handle)
        if data.get("cloudparty_manifest") != ${MANIFEST_VERSION}:
            raise ValueError("unbekannte Version")
        return data
    except Exception as error:  # noqa: BLE001
        print("Cloudparty: Manifest nicht lesbar:", error)
        return None

def collection_in(parent, name, key):
    # Vorhandene Sammlung aus einem früheren Lauf wiederverwenden (Kennung cp_key), sonst anlegen
    for coll in parent.children:
        if coll.get("cp_key") == key:
            return coll
    coll = bpy.data.collections.new(str(name))
    coll["cp_key"] = key
    parent.children.link(coll)
    return coll

def move_to(obj, coll):
    for old in list(obj.users_collection):
        old.objects.unlink(obj)
    coll.objects.link(obj)

def add_point_light(item, coll):
    # Lage, Farbe und Leistung sind im Manifest schon in Blender-Werte umgerechnet.
    target = item["blender"]
    name = item.get("name") or "Licht"
    data = bpy.data.lights.new(name, 'POINT')
    data.energy = target["watts"]
    data.color = target["color"]
    data.shadow_soft_size = 0.1
    obj = bpy.data.objects.new(name, data)
    obj.location = target["pos"]
    obj["cp_light"] = item["id"]
    if not item.get("enabled", True):
        obj.hide_viewport = True
        obj.hide_render = True
    coll.objects.link(obj)

def add_camera(item, coll):
    # Kamerafahrt: je Bild Ort, Blickziel und senkrechter Bildwinkel
    data = bpy.data.cameras.new(item["name"])
    data.sensor_fit = 'VERTICAL'
    data.clip_end = 2000
    cam = bpy.data.objects.new(item["name"], data)
    cam["cp_tour"] = item["id"]
    cam.rotation_mode = 'QUATERNION'
    coll.objects.link(cam)
    last = None
    for i, values in enumerate(item["frames"]):
        cam.location = values[0:3]
        look = Vector(values[3:6]) - Vector(values[0:3])
        if look.length > 1e-6:
            turn = look.to_track_quat('-Z', 'Y')
            if last is not None and turn.dot(last) < 0:
                turn.negate()
            last = turn
            cam.rotation_quaternion = turn
        data.angle_y = math.radians(values[6])
        cam.keyframe_insert("location", frame=i)
        cam.keyframe_insert("rotation_quaternion", frame=i)
        data.keyframe_insert("lens", frame=i)
    return cam

def import_glb(path):
    # Mehrere Aufrufarten, weil sich die Operator-Parameter zwischen Blender-Versionen unterscheiden.
    folder, name = os.path.split(path)
    attempts = [
        {"filepath": path},
        {"filepath": path, "directory": folder + os.sep, "files": [{"name": name}]},
    ]
    last = None
    for kwargs in attempts:
        try:
            bpy.ops.import_scene.gltf(**kwargs)
            return True
        except Exception as error:  # noqa: BLE001
            last = error
            print("Import-Versuch fehlgeschlagen:", sorted(kwargs.keys()), "->", error)
    print("Der automatische Import ist fehlgeschlagen:", last)
    return False

def main():
    path = os.path.normpath(GLB_PATH or find_file(GLB_NAME))
    print("Cloudparty: suche", path, "vorhanden:", os.path.exists(path), "Größe:", os.path.getsize(path) if os.path.exists(path) else "-")
    manifest = load_manifest() or {}
    animation = manifest.get("animation")
    cameras = manifest.get("cameras", [])
    # Bildrate vor dem Import setzen: Der Importer rechnet die Zeiten der Bewegungen damit in Bilder um.
    if animation or cameras:
        bpy.context.scene.render.fps = int(animation["fps"] if animation else cameras[0]["fps"])
        bpy.context.scene.render.fps_base = 1.0
    already = [o for o in bpy.data.objects if o.get("cp_id") is not None]
    if not already:
        if not os.path.exists(path):
            raise FileNotFoundError("Datei nicht gefunden: " + path + " (GLB_PATH im Skript setzen)")
        if not import_glb(path):
            raise RuntimeError(
                "Import nicht möglich. Importiere die Datei von Hand (Datei > Importieren > glTF 2.0, "
                + path + ") und führe dieses Skript danach erneut aus: es erkennt die importierten Objekte."
            )
    else:
        print("Cloudparty: vorhandene importierte Objekte gefunden, Import wird übersprungen.")
    imported = [o for o in bpy.data.objects if o.get("cp_id") is not None]

    scene = bpy.context.scene
    scene.unit_settings.system = 'METRIC'
    scene.unit_settings.scale_length = 1.0

    # Beziehungslinien (gestrichelt vom Objekt zum Gruppen-Elternteil) ausblenden; sie sind nur Ansichtshilfe.
    try:
        for window in bpy.context.window_manager.windows:
            for area in window.screen.areas:
                if area.type == 'VIEW_3D':
                    for space in area.spaces:
                        if space.type == 'VIEW_3D':
                            space.overlay.show_relationship_lines = False
    except Exception as error:  # noqa: BLE001
        print("Beziehungslinien nicht ausgeblendet:", error)

    # Collections nach Gruppen (Eigenschaft cp_group_name aus dem Export); mit Manifest liegen sie unter ihrem Geschoss.
    objects = manifest.get("objects", [])
    lights = manifest.get("lights", [])
    level_of = {item["id"]: item.get("level") for item in objects}
    used_levels = {item.get("level") for item in objects + lights}
    level_colls = {}
    for level in manifest.get("site", {}).get("levels", []):
        if level["id"] in used_levels:
            level_colls[level["id"]] = collection_in(scene.collection, level["name"], "level:" + level["id"])
    groups = {}

    def collection_for(level, group):
        # Sammlung für Geschoss und Gruppe; None = weder noch (Objekt bleibt, wo es ist)
        parent = level_colls.get(level)
        if not group:
            return parent
        key = (level if parent else None, group)
        if key not in groups:
            groups[key] = collection_in(parent or scene.collection, group, "group:" + str(group))
        return groups[key]

    group_level = {}
    for obj in imported:
        level = level_of.get(obj["cp_id"])
        if obj.get("cp_group"):
            group_level.setdefault(obj["cp_group"], level)
        coll = collection_for(level, obj.get("cp_group_name") or obj.get("cp_group"))
        if coll:
            move_to(obj, coll)
    if level_colls:
        # Eltern-Knoten der Gruppen zu ihren Mitgliedern legen
        for obj in list(bpy.data.objects):
            if obj.get("cp_group") in group_level and obj.get("cp_id") is None:
                move_to(obj, collection_for(group_level[obj["cp_group"]], obj.get("cp_group_name") or obj["cp_group"]))

    # Punktlichter (nicht in der .glb); beim erneuten Ausführen nicht doppelt anlegen
    present = {obj.get("cp_light") for obj in bpy.data.objects}
    lights_coll = None
    for item in lights:
        if item["id"] in present:
            continue
        coll = collection_for(item.get("level"), item.get("groupName") or item.get("group"))
        if coll is None:
            lights_coll = lights_coll or collection_in(scene.collection, "Lichter", "lights")
            coll = lights_coll
        add_point_light(item, coll)

    # Glatte Normalen für Rundungen, Materialien sauber benennen
    for obj in imported:
        if obj.type == 'MESH':
            for poly in obj.data.polygons:
                poly.use_smooth = False

    # Einfache Insel (grüne Oberseite) als Boden
    bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=ISLAND_RADIUS, depth=ISLAND_DEPTH, location=(0, 0, -ISLAND_DEPTH / 2))
    island = bpy.context.active_object
    island.name = "Insel"
    green = bpy.data.materials.new("Insel Gras")
    green.diffuse_color = (0.18, 0.5, 0.15, 1)
    if green.use_nodes:
        bsdf = green.node_tree.nodes.get("Principled BSDF")
        if bsdf:
            bsdf.inputs["Base Color"].default_value = (0.18, 0.5, 0.15, 1)
            bsdf.inputs["Roughness"].default_value = 0.9
    island.data.materials.append(green)

    # Sonne
    sun_data = bpy.data.lights.new("Sonne", 'SUN')
    sun_data.energy = SUN_ENERGY
    sun_data.color = SUN_COLOR
    sun_obj = bpy.data.objects.new("Sonne", sun_data)
    scene.collection.objects.link(sun_obj)
    toward_sun = Vector(SUN_DIRECTION).normalized()
    sun_obj.rotation_euler = Vector((0, 0, -1)).rotation_difference(-toward_sun).to_euler()

    # Himmel
    world = scene.world or bpy.data.worlds.new("Himmel")
    scene.world = world
    world.use_nodes = True
    nodes = world.node_tree.nodes
    links = world.node_tree.links
    nodes.clear()
    out = nodes.new("ShaderNodeOutputWorld")
    bg = nodes.new("ShaderNodeBackground")
    try:
        sky_tex = nodes.new("ShaderNodeTexSky")
        sky_tex.sky_type = 'NISHITA'
        sky_tex.sun_elevation = math.asin(max(-1.0, min(1.0, toward_sun.z)))
        sky_tex.sun_rotation = math.atan2(toward_sun.x, toward_sun.y)
        links.new(sky_tex.outputs["Color"], bg.inputs["Color"])
    except Exception:
        bg.inputs["Color"].default_value = (SKY_HORIZON[0], SKY_HORIZON[1], SKY_HORIZON[2], 1)
    links.new(bg.outputs["Background"], out.inputs["Surface"])

    # Kamera (schaut aus Südwesten auf die Mitte der Insel)
    cam_data = bpy.data.cameras.new("Kamera")
    cam_data.lens = 35
    cam = bpy.data.objects.new("Kamera", cam_data)
    scene.collection.objects.link(cam)
    cam.location = (-ISLAND_RADIUS * 0.45, -ISLAND_RADIUS * 0.7, ISLAND_RADIUS * 0.35)
    target = bpy.data.objects.new("Kamera-Ziel", None)
    target.location = (0, 0, 1)
    scene.collection.objects.link(target)
    track = cam.constraints.new('TRACK_TO')
    track.target = target
    track.track_axis = 'TRACK_NEGATIVE_Z'
    track.up_axis = 'UP_Y'
    scene.camera = cam

    # Kamerafahrten aus der Welt; die erste wird die aktive Kamera
    known = {obj.get("cp_tour"): obj for obj in bpy.data.objects if obj.get("cp_tour")}
    for index, item in enumerate(cameras):
        tour_cam = known.get(item["id"]) or add_camera(item, collection_in(scene.collection, "Kamerafahrten", "tours"))
        if index == 0:
            scene.camera = tour_cam
    if animation or cameras:
        last_frame = round(animation["seconds"] * animation["fps"]) if animation else 0
        scene.frame_start = 0
        scene.frame_end = max([last_frame] + [len(item["frames"]) - 1 for item in cameras[:1]])
        scene.frame_set(0)

    # Renderer (EEVEE; Name hängt von der Blender-Version ab)
    for engine in ('BLENDER_EEVEE_NEXT', 'BLENDER_EEVEE'):
        try:
            scene.render.engine = engine
            break
        except TypeError:
            continue

    print("Cloudparty-Import fertig:", len({o["cp_id"] for o in imported}), "Objekte,", len(groups), "Gruppen,", len(level_colls), "Geschosse,", len(lights), "Lichter,", len(cameras), "Kamerafahrten,", animation["objects"] if animation else 0, "bewegte Objekte")

main()
`;
}
