/**
 * MaterialSpec → PBR-Material. Hauptteile eines Prefabs ("main") werden von
 * `entity.material` eingefärbt, feste Teile behalten ihre eingebaute Farbe.
 *
 * Gleich aussehende Hauptteile teilen sich ein Material (`acquireMainMaterial`, siehe „Material-Pool“). Wer ein Material
 * danach selbst verändert (Freiform, Klemmstein-Master, Spiegel-Baustein), nimmt `createMainMaterial` und bleibt privat.
 */
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { Material } from '@babylonjs/core/Materials/material';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Node } from '@babylonjs/core/node';
import type { Scene } from '@babylonjs/core/scene';
import type { MaterialSpec } from '../../../shared/types';
import { fallbackEnvironment, isFallbackEnvironment } from './fallbackEnv';
import { resolveMaterial } from './materialPresets';
import { acquirePattern, defaultPatternColor, hasBump, patternKey, releasePattern } from './patterns';

export interface MaterialBase {
  color: string;
  emissive?: string;
  /** Leuchtstärke als Anteil der Farbe, wenn kein emissive gesetzt ist (0..1). */
  glow?: number;
  metallic?: number;
  roughness?: number;
  alpha?: number;
}

interface MainMeta {
  cpMain: true;
  base: MaterialBase;
  /** Signatur der aktuell gesetzten Texturen (siehe textureSignature). */
  texSig?: string;
  textureUrl?: string;
  patternKey?: string;
  bumpKey?: string;
}

function parseColor(hex: string | undefined, fallback: Color3): Color3 {
  if (!hex || !/^#[0-9a-fA-F]{6}$/.test(hex)) return fallback;
  return Color3.FromHexString(hex);
}

/** Höchste Leuchtstärke, die der Glow noch sinnvoll darstellt. */
const MAX_EMISSIVE = 5;

const clampUv = (v: number | undefined) => Math.min(50, Math.max(0.1, v ?? 1));

/** Ein Wert, der entscheidet, ob die Texturen eines Hauptmaterials neu aufgebaut werden müssen. */
export function textureSignature(r: MaterialSpec, fallbackColor = '#cccccc'): string {
  const pattern = r.pattern && r.pattern !== 'none' ? r.pattern : '';
  if (r.textureUrl) return `url|${r.textureUrl}|${clampUv(r.uvScale)}`;
  if (!pattern) return '';
  const c1 = r.color ?? fallbackColor;
  return patternKey(pattern, c1, r.patternColor ?? defaultPatternColor(c1), undefined, false, clampUv(r.uvScale));
}

function clearTextures(mat: PBRMaterial, meta: MainMeta): void {
  const scene = mat.getScene();
  if (meta.patternKey) releasePattern(scene, meta.patternKey);
  if (meta.bumpKey) releasePattern(scene, meta.bumpKey);
  if (meta.textureUrl) mat.albedoTexture?.dispose();
  meta.patternKey = meta.bumpKey = meta.textureUrl = undefined;
  mat.albedoTexture = null;
  mat.bumpTexture = null;
}

/** Wendet Spec (inkl. Voreinstellung) + Basiswerte auf ein PBR-Material an. */
export function applyMaterialSpec(mat: PBRMaterial, spec: MaterialSpec | undefined, base: MaterialBase): void {
  const r = resolveMaterial(spec);
  const meta = mat.metadata as MainMeta | null;
  const isMain = !!meta?.cpMain;
  const color = parseColor(r.color, parseColor(base.color, Color3.White()));
  mat.albedoColor = color;
  // Leuchten: emissive (oder Anteil der Farbe) mal emissiveIntensity.
  const emissive = r.emissive ?? base.emissive;
  const gain = Math.min(MAX_EMISSIVE, Math.max(0, r.emissiveIntensity ?? 1));
  const emissiveBase = emissive ? parseColor(emissive, Color3.Black()) : base.glow ? color.scale(base.glow) : Color3.Black();
  mat.emissiveColor = emissiveBase.scale(gain);
  let metallic = r.metallic ?? base.metallic ?? 0;
  let roughness = r.roughness ?? base.roughness ?? 0.75;
  const reflect = r.reflect;
  // Echtzeit-Spiegel (oder Rückfall ohne Spiegel-Textur): sehr glatt und spiegelnd.
  if (r.mirror) {
    metallic = Math.max(metallic, 0.9);
    roughness = Math.min(roughness, 0.05);
  }
  mat.metallic = metallic;
  mat.roughness = roughness;
  // Reflexionsstärke: 0.6 ist der Grundwert der Bausteine; reflect 1 verdoppelt ihn ungefähr.
  mat.environmentIntensity = reflect === undefined ? (r.mirror ? 1.2 : 0.6) : 0.15 + reflect * 1.35;
  // Klarlack
  const coat = Math.min(1, Math.max(0, r.clearcoat ?? 0));
  mat.clearCoat.isEnabled = coat > 0;
  mat.clearCoat.intensity = coat;
  mat.clearCoat.roughness = 0.04;
  // Deckkraft / Glas. Rückfall statt Sub-Surface-Brechung (braucht ein Renderziel pro Glas und ist unter
  // Software-GL unzuverlässig): Alpha + kräftige Spiegelung/Fresnel über den Brechungsindex.
  const glass = Math.min(1, Math.max(0, r.glass ?? 0));
  let alpha = Math.min(1, Math.max(0, r.alpha ?? base.alpha ?? 1));
  if (glass > 0) alpha = Math.min(alpha, 1 - glass * 0.85);
  mat.alpha = alpha;
  mat.transparencyMode = alpha < 1 ? PBRMaterial.PBRMATERIAL_ALPHABLEND : PBRMaterial.PBRMATERIAL_OPAQUE;
  mat.indexOfRefraction = glass > 0 ? Math.min(2.5, Math.max(1, r.ior ?? 1.5)) : 1.5;
  mat.useRadianceOverAlpha = glass > 0;
  mat.useSpecularOverAlpha = glass > 0;
  mat.backFaceCulling = glass === 0;
  mat.twoSidedLighting = glass > 0;
  // Ohne Umgebung der Szene (Reflexionssonde) bekommen spiegelnde Materialien einen einfachen Himmelsverlauf.
  const scene = mat.getScene();
  const wantsEnv = metallic > 0.3 || (reflect ?? 0) > 0 || glass > 0;
  if (wantsEnv && !scene.environmentTexture && !mat.reflectionTexture) mat.reflectionTexture = fallbackEnvironment(scene);
  else if ((!wantsEnv || scene.environmentTexture) && isFallbackEnvironment(scene, mat.reflectionTexture)) mat.reflectionTexture = null;
  if (!isMain || !meta) return;

  // Texturen: textureUrl hat Vorrang vor dem Muster.
  const sig = textureSignature(r, base.color);
  if (meta.texSig !== sig) {
    clearTextures(mat, meta);
    meta.texSig = sig;
    const uv = clampUv(r.uvScale);
    if (r.textureUrl) {
      const tex = new Texture(r.textureUrl, scene);
      tex.hasAlpha = false;
      tex.uScale = tex.vScale = uv;
      mat.albedoTexture = tex;
      meta.textureUrl = r.textureUrl;
    } else if (r.pattern && r.pattern !== 'none') {
      const c1 = r.color ?? base.color;
      const c2 = r.patternColor ?? defaultPatternColor(c1);
      const got = acquirePattern(scene, r.pattern, c1, c2, false, uv);
      if (got) {
        mat.albedoTexture = got.tex;
        meta.patternKey = got.key;
        if (hasBump(r.pattern)) {
          const bump = acquirePattern(scene, r.pattern, c1, c2, true, uv);
          if (bump) {
            mat.bumpTexture = bump.tex;
            mat.invertNormalMapX = mat.invertNormalMapY = false;
            meta.bumpKey = bump.key;
          }
        }
      }
    }
  }
  // Texturen werden mit weißer Grundfarbe nicht eingefärbt (Muster tragen ihre Farbe selbst).
  if (mat.albedoTexture && (meta.patternKey || !r.color)) mat.albedoColor = Color3.White();
}

/** Privates Material für den Hauptteil eines Prefabs (folgt entity.material, auch später in place). */
export function createMainMaterial(scene: Scene, name: string, spec: MaterialSpec | undefined, base: MaterialBase): PBRMaterial {
  const mat = new PBRMaterial(name, scene);
  mat.metadata = { cpMain: true, base } satisfies MainMeta;
  mat.environmentIntensity = 0.6;
  applyMaterialSpec(mat, spec, base);
  return mat;
}

/** Festes Material (Eigenfarbe des Prefabs, ignoriert entity.material). */
export function createFixedMaterial(scene: Scene, name: string, color: string, opts: Partial<MaterialBase> = {}): PBRMaterial {
  const mat = new PBRMaterial(name, scene);
  mat.albedoColor = Color3.FromHexString(color);
  mat.metallic = opts.metallic ?? 0;
  mat.roughness = opts.roughness ?? 0.75;
  mat.environmentIntensity = 0.6;
  if (opts.emissive) mat.emissiveColor = Color3.FromHexString(opts.emissive);
  if (opts.alpha !== undefined && opts.alpha < 1) {
    mat.alpha = opts.alpha;
    mat.transparencyMode = PBRMaterial.PBRMATERIAL_ALPHABLEND;
  }
  return mat;
}

// ---------------------------------------------------------------------------
// Material-Pool: gleiches Aussehen = ein Material, gezählt nach Besitzern (Entity-Wurzelknoten)
// ---------------------------------------------------------------------------

interface PoolEntry {
  mat: PBRMaterial;
  /** Schlüssel im Pool; null = privat (Echtzeit-Spiegel hängen ihre eigene Textur an das Material). */
  key: string | null;
  owners: Set<Node>;
}
interface Pool {
  byKey: Map<string, PoolEntry>;
  byOwner: Map<Node, Set<PoolEntry>>;
}

const pools = new WeakMap<Scene, Pool>();
/** Bewusst nicht in `mat.metadata`: die Besitzer sind Knoten und dürfen nicht in Export oder Serialisierung geraten. */
const entryOf = new WeakMap<Material, PoolEntry>();

function poolOf(scene: Scene): Pool {
  let pool = pools.get(scene);
  if (!pool) pools.set(scene, (pool = { byKey: new Map(), byOwner: new Map() }));
  return pool;
}

/** JSON mit sortierten Schlüsseln; nicht gesetzte Felder zählen nicht. */
function canonical(value: object | undefined): string {
  return JSON.stringify(Object.entries(value ?? {}).filter(([, v]) => v !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)));
}

function poolKey(name: string, spec: MaterialSpec | undefined, base: MaterialBase): string | null {
  return resolveMaterial(spec).mirror ? null : `${name}|${canonical(base)}|${canonical(spec)}`;
}

function createEntry(scene: Scene, key: string | null, name: string, spec: MaterialSpec | undefined, base: MaterialBase): PoolEntry {
  const pool = poolOf(scene);
  const entry: PoolEntry = { mat: createMainMaterial(scene, name, spec, base), key, owners: new Set() };
  entryOf.set(entry.mat, entry);
  if (key !== null) pool.byKey.set(key, entry);
  // Auch wenn jemand anderes das Material entsorgt (z. B. die Szene), bleibt kein toter Eintrag zurück.
  entry.mat.onDisposeObservable.addOnce(() => {
    if (entry.key !== null && pool.byKey.get(entry.key) === entry) pool.byKey.delete(entry.key);
    for (const owner of [...entry.owners]) forget(pool, entry, owner);
    entryOf.delete(entry.mat);
  });
  return entry;
}

function attach(pool: Pool, entry: PoolEntry, owner: Node): void {
  entry.owners.add(owner);
  const own = pool.byOwner.get(owner);
  if (own) own.add(entry);
  else pool.byOwner.set(owner, new Set([entry]));
}

function forget(pool: Pool, entry: PoolEntry, owner: Node): void {
  entry.owners.delete(owner);
  const own = pool.byOwner.get(owner);
  own?.delete(entry);
  if (own?.size === 0) pool.byOwner.delete(owner);
}

function detach(pool: Pool, entry: PoolEntry, owner: Node): void {
  forget(pool, entry, owner);
  if (entry.owners.size === 0) disposeOwnMaterial(entry.mat);
}

/**
 * Entsorgt ein Material samt eigener Texturen. Der Himmelsverlauf (für die ganze Szene geteilt) und die Spiegel-Textur
 * (gehört der Spiegel-Verwaltung) sind nur geliehen und werden vorher gelöst.
 */
export function disposeOwnMaterial(mat: Material): void {
  if (mat instanceof PBRMaterial && (entryOf.has(mat) || isFallbackEnvironment(mat.getScene(), mat.reflectionTexture))) mat.reflectionTexture = null;
  mat.dispose(false, true);
}

/**
 * Hauptmaterial aus dem Pool. `owner` ist der Wurzelknoten der Entity; er hält das Material, bis `releaseMaterials(owner)`
 * es freigibt. Mehrfaches Holen durch denselben Besitzer zählt nur einmal.
 */
export function acquireMainMaterial(scene: Scene, owner: Node, name: string, spec: MaterialSpec | undefined, base: MaterialBase): PBRMaterial {
  const pool = poolOf(scene);
  const key = poolKey(name, spec, base);
  const entry = (key !== null ? pool.byKey.get(key) : undefined) ?? createEntry(scene, key, name, spec, base);
  attach(pool, entry, owner);
  return entry.mat;
}

/** Gibt alle Pool-Materialien eines Besitzers frei; entsorgt wird nur, was niemand sonst benutzt. */
export function releaseMaterials(owner: Node): void {
  const pool = poolOf(owner.getScene());
  for (const entry of [...(pool.byOwner.get(owner) ?? [])]) detach(pool, entry, owner);
}

/** Wird das Material vom Pool verwaltet (dann nie direkt entsorgen)? */
export function isPooledMaterial(mat: Material): boolean {
  return entryOf.has(mat);
}

/**
 * Aktualisiert alle Hauptmaterialien unterhalb von `root`. Gehört ein Material nur dieser Entity, wird es in place geändert
 * (Farbanimationen bleiben billig); ein geteiltes bleibt unberührt, und nur die Meshes dieser Entity wechseln.
 * `assign` setzt ein neues Material auf ein Mesh (Instanzen können das nicht selbst, sie werden ausgetauscht).
 */
export function updateMainMaterials(
  root: Node,
  spec: MaterialSpec | undefined,
  assign: (mesh: AbstractMesh, mat: PBRMaterial) => void = (mesh, mat) => void (mesh.material = mat),
): void {
  const users = new Map<PBRMaterial, AbstractMesh[]>();
  for (const mesh of root.getChildMeshes(false) as AbstractMesh[]) {
    const mat = mesh.material;
    if (!(mat instanceof PBRMaterial) || !(mat.metadata as MainMeta | null)?.cpMain) continue;
    const list = users.get(mat);
    if (list) list.push(mesh);
    else users.set(mat, [mesh]);
  }
  for (const [mat, meshes] of users) {
    const { base } = mat.metadata as MainMeta;
    const entry = entryOf.get(mat);
    if (!entry) {
      applyMaterialSpec(mat, spec, base);
      continue;
    }
    const pool = poolOf(mat.getScene());
    const key = poolKey(mat.name, spec, base);
    const owned = entry.owners.has(root);
    if (owned && key !== null && key === entry.key) continue;
    const hit = key !== null ? pool.byKey.get(key) : undefined;
    // Ein früherer Spiegel kommt nicht in den Pool zurück: an ihm hängt noch die Spiegel-Textur.
    const leavesMirror = entry.key === null && key !== null;
    if (!hit && !leavesMirror && owned && entry.owners.size === 1) {
      if (entry.key !== null) pool.byKey.delete(entry.key);
      entry.key = key;
      if (key !== null) pool.byKey.set(key, entry);
      applyMaterialSpec(mat, spec, base);
      continue;
    }
    const next = hit ?? createEntry(mat.getScene(), key, mat.name, spec, base);
    attach(pool, next, root);
    for (const mesh of meshes) assign(mesh, next.mat);
    if (owned) detach(pool, entry, root);
  }
}

/** Farbe für Lichter: Leuchtfarbe, sonst Farbe, sonst Vorgabe. */
export function lightColor(spec: MaterialSpec | undefined, fallback: string): Color3 {
  return parseColor(spec?.emissive ?? spec?.color, Color3.FromHexString(fallback));
}
