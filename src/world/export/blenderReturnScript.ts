/**
 * Rückgabe-Skript: Blender gibt Lage, Rotation, Skalierung (Weltkoordinaten) und Grundfarbe aller Objekte mit `cp_id` als JSON aus.
 * Rotation als Quaternion [w, x, y, z] (Blender-Reihenfolge); die App rechnet Blender → Babylon (siehe blenderImport.ts).
 */
export interface BlenderReturnScriptInput {
  /** Dateiname der Ausgabe (.json), wird neben die .blend-Datei bzw. das Skript geschrieben. */
  jsonFile: string;
}

export function buildBlenderReturnScript({ jsonFile }: BlenderReturnScriptInput): string {
  return `# Blender -> Cloudparty (Rückabgleich, erzeugt von Cloudparty)
# Anleitung: Das Skript in Blender unter "Scripting" laden und mit Alt+P ausführen.
# Es schreibt Lage, Rotation, Skalierung und Grundfarbe aller Objekte mit cp_id als JSON
# (neben die .blend-Datei bzw. dieses Skript) und kopiert den Text in die Zwischenablage.
# In Cloudparty: Export > Blender > "Änderungen aus Blender übernehmen" und diese JSON-Datei wählen.
import bpy, os, json

OUT_NAME = ${JSON.stringify(jsonFile)}
OUT_PATH = ""  # leer = neben die .blend-Datei / dieses Skript schreiben

def to_srgb(c):
    c = max(0.0, min(1.0, float(c)))
    return 12.92 * c if c <= 0.0031308 else 1.055 * (c ** (1.0 / 2.4)) - 0.055

def base_color_hex(obj):
    for slot in getattr(obj, "material_slots", []):
        mat = slot.material
        if mat is None:
            continue
        color = None
        if mat.use_nodes and mat.node_tree:
            bsdf = mat.node_tree.nodes.get("Principled BSDF")
            if bsdf is not None:
                color = bsdf.inputs["Base Color"].default_value
        if color is None:
            color = mat.diffuse_color
        return "#%02x%02x%02x" % tuple(int(round(to_srgb(color[i]) * 255)) for i in range(3))
    return None

def out_path():
    if OUT_PATH:
        return OUT_PATH
    try:
        folder = os.path.dirname(os.path.abspath(__file__))
    except NameError:
        folder = os.path.dirname(bpy.data.filepath) if bpy.data.filepath else os.getcwd()
    return os.path.join(folder, OUT_NAME)

def main():
    items = []
    for obj in bpy.data.objects:
        cp_id = obj.get("cp_id")
        if cp_id is None:
            continue
        loc, rot, scale = obj.matrix_world.decompose()
        items.append({
            "cp_id": str(cp_id),
            "pos": [loc.x, loc.y, loc.z],
            "rot": [rot.w, rot.x, rot.y, rot.z],
            "scale": [scale.x, scale.y, scale.z],
            "color": base_color_hex(obj),
        })
    text = json.dumps({"cloudparty_return": 1, "objects": items}, indent=1)
    path = out_path()
    with open(path, "w", encoding="utf-8") as handle:
        handle.write(text)
    try:
        bpy.context.window_manager.clipboard = text
    except Exception:  # noqa: BLE001
        pass
    print("Cloudparty-Rückgabe:", len(items), "Objekte ->", path)

main()
`;
}
