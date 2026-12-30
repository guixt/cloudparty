/**
 * Export der Welt (oder der Auswahl) als .glb für Blender.
 * Es wird die laufende Szene exportiert, gefiltert auf Entity-Knoten (ohne Marker, Gizmos, Himmel, Gras, Avatare).
 * Materialien werden für den Export kurz angepasst (Glas → Transmission) und danach zurückgesetzt.
 */
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { PBRMaterial } from '@babylonjs/core/Materials/PBR/pbrMaterial';
import type { Node } from '@babylonjs/core/node';
import { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import '@babylonjs/serializers/glTF/2.0/Extensions/KHR_materials_clearcoat';
import '@babylonjs/serializers/glTF/2.0/Extensions/KHR_materials_transmission';
import '@babylonjs/serializers/glTF/2.0/Extensions/KHR_materials_ior';
import '@babylonjs/serializers/glTF/2.0/Extensions/KHR_materials_emissive_strength';
import '@babylonjs/serializers/glTF/2.0/Extensions/KHR_texture_transform';
import { GLTF2Export } from '@babylonjs/serializers/glTF/2.0/glTFSerializer';
import type { SiteSpec } from '../../../shared/site';
import type { EntitySpec } from '../../../shared/types';
import { entityIdOf, type GameContext } from '../../core/context';
import { getSite } from '../../site/core/api';
import { gameClock } from '../../core/clock';
import { ANIMATION_LIMITS, MotionRecorder, buildAnimationGroup } from './animation';
import { isBuildOnly } from '../entities/parts';
import { placeInSite } from './manifest';
import { exportMaterialPlan } from './materialPlan';

/** Entity-Arten ohne eigene Geometrie oder mit Effekten, die glTF nicht kennt. */
export const NOT_EXPORTED_REFS = new Set(['EntitySpec.light', 'EntitySpec.sound', 'EntitySpec.avatar-spawn', 'EntitySpec.water', 'EntitySpec.waterfall', 'EntitySpec.mirror']);

export interface ExportOptions {
  /** Nur diese Entity-ids (Auswahl); sonst alle. */
  ids?: readonly string[];
  /** Bewegungen aufzeichnen: Die Welt läuft dafür so viele Sekunden weiter, Bild für Bild. */
  animation?: { seconds: number; fps?: number; onProgress?(done: number, total: number): void; signal?: AbortSignal };
}

export interface ExportResult {
  blob: Blob;
  fileName: string;
  /** Anzahl exportierter Entities. */
  entities: number;
  /** Aufgezeichnete Bewegungen: Zahl der Objekte, Dauer, Bilder je Sekunde. */
  animation?: { objects: number; seconds: number; fps: number };
  /** Entities ohne Export (Licht, Wasser …) mit Grund. */
  skipped: { id: string; name: string; reason: string }[];
}

/** Welche Entities werden exportiert? (rein, testbar) */
export function selectExportEntities(all: readonly EntitySpec[], ids?: readonly string[]): { chosen: EntitySpec[]; skipped: { id: string; name: string; reason: string }[] } {
  const wanted = ids ? new Set(ids) : null;
  const chosen: EntitySpec[] = [];
  const skipped: { id: string; name: string; reason: string }[] = [];
  for (const e of all) {
    if (wanted && !wanted.has(e.id)) continue;
    if (NOT_EXPORTED_REFS.has(e.ref)) {
      skipped.push({ id: e.id, name: e.name ?? e.ref, reason: 'Effekt oder Licht ohne glTF-Entsprechung' });
      continue;
    }
    chosen.push(e);
  }
  return { chosen, skipped };
}

interface Pose {
  position: [number, number, number];
  rotation: [number, number, number];
  quaternion: [number, number, number, number] | null;
  scaling: [number, number, number];
}
function poseOf(n: TransformNode): Pose {
  const q = n.rotationQuaternion;
  return { position: [n.position.x, n.position.y, n.position.z], rotation: [n.rotation.x, n.rotation.y, n.rotation.z], quaternion: q ? [q.x, q.y, q.z, q.w] : null, scaling: [n.scaling.x, n.scaling.y, n.scaling.z] };
}
function restorePose(n: TransformNode, p: Pose): void {
  n.position.set(...p.position);
  n.rotation.set(...p.rotation);
  if (p.quaternion && n.rotationQuaternion) n.rotationQuaternion.set(...p.quaternion);
  else if (!p.quaternion) n.rotationQuaternion = null;
  n.scaling.set(...p.scaling);
  n.computeWorldMatrix(true);
}

/** Zusatzdaten je Knoten (landen in Blender als benutzerdefinierte Eigenschaften). Mit Bauplan auch Geschoss und Zone (ids). */
export function entityExtras(e: EntitySpec, site?: SiteSpec): Record<string, unknown> {
  const { level, zone } = site ? placeInSite(site, e) : {};
  return {
    cp_id: e.id,
    cp_ref: e.ref,
    ...(e.name ? { cp_name: e.name } : {}),
    ...(e.group ? { cp_group: e.group } : {}),
    ...(e.groupName ? { cp_group_name: e.groupName } : {}),
    ...(level ? { cp_level: level } : {}),
    ...(zone ? { cp_zone: zone } : {}),
    ...(e.material?.preset ? { cp_preset: e.material.preset } : {}),
    ...(e.script ? { cp_has_script: true } : {}),
    ...(e.media?.kind ? { cp_media: e.media.kind } : {}),
    // Freiform: Parameter (NURBS-Gitter, Gewichte, Knoten …) als JSON, damit Blender-Skripte oder Blender-MCP die Form exakt nachbauen können.
    ...(e.ref === 'EntitySpec.freeform' && e.state ? { cp_freeform: JSON.stringify(e.state) } : {}),
  };
}

/** Lesbarer Name eines Knotens: Objektname, sonst Art des Bausteins. */
export function exportLabel(e: EntitySpec): string {
  return (e.name || e.ref.replace(/^EntitySpec\./, '')).trim().slice(0, 60) || 'Objekt';
}

/** Gruppen für den Export: je Gruppen-id der Name und die ausgewählten Mitglieder (mindestens 2 oder ein Gruppenname). */
export function exportGroups(chosen: readonly EntitySpec[]): Map<string, { name: string; ids: string[] }> {
  const out = new Map<string, { name: string; ids: string[] }>();
  for (const e of chosen) {
    if (!e.group) continue;
    const g = out.get(e.group) ?? { name: (e.groupName || 'Gruppe').trim().slice(0, 60) || 'Gruppe', ids: [] };
    g.ids.push(e.id);
    out.set(e.group, g);
  }
  return out;
}

function safeFileName(name: string): string {
  const base = name.trim().replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return base || 'cloudparty';
}

/** Schlüssel für gleichaussehende Materialien (spart in Blender hunderte Duplikate bei Klemmbausteinen). */
export function materialKey(mat: PBRMaterial, plan: { alpha: number; transmission: number; ior: number }): string {
  const c = (v: { r: number; g: number; b: number } | null | undefined) => (v ? `${v.r.toFixed(3)},${v.g.toFixed(3)},${v.b.toFixed(3)}` : '-');
  return [c(mat.albedoColor), c(mat.emissiveColor), mat.metallic ?? '-', mat.roughness ?? '-', plan.alpha, plan.transmission, plan.ior, mat.clearCoat.isEnabled ? mat.clearCoat.intensity : 0, mat.albedoTexture?.uniqueId ?? '-'].join('|');
}

interface MeshMaterial {
  mesh: AbstractMesh;
  original: AbstractMesh['material'];
}

interface MaterialSnapshot {
  mat: PBRMaterial;
  alpha: number;
  transparencyMode: number | null;
  refraction: boolean;
  refractionIntensity: number;
  ior: number;
  name: string;
}

/** Bildschleife und Spieluhr ruhen: Bewegungen schrieben sonst während des Exports in die umgehängten Knoten. */
function freeze(ctx: GameContext): () => void {
  const engine = ctx.scene.getEngine();
  const loops = [...engine.activeRenderLoops];
  const held = gameClock.isHeld;
  engine.stopRenderLoop();
  if (!held) gameClock.hold();
  return () => {
    if (!held) gameClock.release();
    for (const loop of loops) engine.runRenderLoop(loop);
  };
}

/** Lässt die Welt weiterlaufen und merkt sich die Lagen; die Welt bleibt danach angehalten bis `close`. */
async function record(ctx: GameContext, nodes: ReadonlyMap<string, TransformNode>, opt: NonNullable<ExportOptions['animation']>): Promise<{ recorder: MotionRecorder; seconds: number; fps: number; close(): void }> {
  const { min, max } = ANIMATION_LIMITS.seconds;
  const seconds = Math.min(max, Math.max(min, opt.seconds));
  const fps = opt.fps && ANIMATION_LIMITS.fps.includes(opt.fps) ? opt.fps : ANIMATION_LIMITS.defaultFps;
  const { openRenderSession, yieldNow } = await import('../../tour/render');
  // Kleines Bild mit Blick in den Himmel: Gezeichnet wird nur, weil Bewegung und Physik am Bildtakt hängen.
  const session = await openRenderSession(ctx, 32, 18, 'Bewegungen für Blender');
  const pose = { pos: [0, 200, 0] as [number, number, number], target: [0, 300, 0.1] as [number, number, number], fov: 10, shot: 0, stop: 0 };
  try {
    const recorder = new MotionRecorder(nodes);
    const total = Math.round(seconds * fps) + 1;
    for (let i = 0; i < total; i++) {
      if (opt.signal?.aborted) throw new Error('Export abgebrochen.');
      await session.frame(pose, i === 0 ? 0.001 : 1000 / fps, false);
      recorder.sample();
      if (i % 5 === 0 || i === total - 1) opt.onProgress?.(i + 1, total);
      await yieldNow();
    }
    return { recorder, seconds, fps, close: () => session.close() };
  } catch (error) {
    session.close();
    throw error;
  }
}

export async function exportGlb(ctx: GameContext, options: ExportOptions = {}): Promise<ExportResult> {
  const { order, entities } = ctx.store.getState();
  const targets = selectExportEntities(order.map((id) => entities[id]).filter((e): e is EntitySpec => !!e), options.ids).chosen;
  const nodes = new Map(targets.flatMap((e) => { const n = ctx.entityNodes.get(e.id); return n ? [[e.id, n] as const] : []; }));
  const recorded = options.animation ? await record(ctx, nodes, options.animation) : null;
  const thaw = recorded ? () => recorded.close() : freeze(ctx);
  try {
    return await writeGlb(ctx, options, recorded);
  } finally {
    thaw();
  }
}

async function writeGlb(ctx: GameContext, options: ExportOptions, recorded: Awaited<ReturnType<typeof record>> | null): Promise<ExportResult> {
  const state = ctx.store.getState();
  const all = state.order.map((id) => state.entities[id]).filter((e): e is EntitySpec => !!e);
  const { chosen, skipped } = selectExportEntities(all, options.ids);
  const byId = new Map(chosen.map((e) => [e.id, e]));
  const baseName = safeFileName(state.world.metadata.name);
  const site = getSite(ctx);
  // Je Entity einmal rechnen: Alle Kind-Netze tragen dieselben Zusatzdaten.
  const extras = new Map<string, Record<string, unknown>>();
  const extrasOf = (e: EntitySpec) => {
    const known = extras.get(e.id) ?? entityExtras(e, site);
    extras.set(e.id, known);
    return known;
  };

  // Material-Anpassung (Option B), danach sicher zurücksetzen.
  const snapshots = new Map<PBRMaterial, MaterialSnapshot>();
  const shared = new Map<string, PBRMaterial>();
  const swapped: MeshMaterial[] = [];
  const usedNames = new Map<string, number>();
  for (const e of chosen) {
    const node = ctx.entityNodes.get(e.id);
    if (!node) continue;
    const plan = exportMaterialPlan(e.material);
    for (const child of node.getChildMeshes(false)) {
      // Instanzen zeigen das Material ihres Masters; getauscht wird am Master.
      const mesh: AbstractMesh = (child as AbstractMesh & { sourceMesh?: AbstractMesh }).sourceMesh ?? child;
      const mat = mesh.material;
      if (!(mat instanceof PBRMaterial)) continue;
      // Gleichaussehende Materialien teilen sich ein Export-Material.
      const key = materialKey(mat, plan);
      const first = shared.get(key);
      if (first && first !== mat) {
        swapped.push({ mesh, original: mat });
        mesh.material = first;
        continue;
      }
      if (snapshots.has(mat)) continue;
      shared.set(key, mat);
      snapshots.set(mat, { mat, alpha: mat.alpha, transparencyMode: mat.transparencyMode, refraction: mat.subSurface.isRefractionEnabled, refractionIntensity: mat.subSurface.refractionIntensity, ior: mat.indexOfRefraction, name: mat.name });
      mat.alpha = plan.alpha;
      mat.transparencyMode = plan.alpha < 1 ? PBRMaterial.PBRMATERIAL_ALPHABLEND : PBRMaterial.PBRMATERIAL_OPAQUE;
      if (plan.transmission > 0) {
        mat.subSurface.isRefractionEnabled = true;
        mat.subSurface.refractionIntensity = plan.transmission;
        mat.indexOfRefraction = plan.ior;
      }
      const label = (e.name || e.ref.replace(/^EntitySpec\./, '')).slice(0, 40);
      const n = (usedNames.get(label) ?? 0) + 1;
      usedNames.set(label, n);
      mat.name = n === 1 ? label : `${label} ${n}`;
    }
  }

  const shouldExportNode = (node: Node): boolean => {
    const id = entityIdOf(node as { metadata?: unknown });
    if (!id || !byId.has(id)) return false;
    if (isBuildOnly(node as { metadata?: unknown })) return false;
    const mesh = node as AbstractMesh;
    if (typeof mesh.isVisible === 'boolean' && (!mesh.isVisible || mesh.visibility === 0)) return false;
    return true;
  };

  // Lesbare Namen und Gruppen als Eltern-Knoten, damit Blender „Bett“ statt „entity.e_mwmo…“ zeigt.
  const renamed: Array<{ node: Node; name: string; parent: Node | null; pose?: Pose }> = [];
  const groupNodes: TransformNode[] = [];
  const groups = exportGroups(chosen);
  const groupNodeOf = new Map<string, TransformNode>();
  for (const [gid, g] of groups) {
    const gn = new TransformNode(g.name, ctx.scene);
    gn.metadata = { entityId: g.ids[0], cpGroupNode: gid };
    groupNodes.push(gn);
    groupNodeOf.set(gid, gn);
  }
  // Gruppen-Eltern in die Mitte ihrer Mitglieder setzen (Boden der Gruppe). Sonst lägen alle Eltern im Ursprung, und
  // Blender zeichnet von jedem Objekt eine Beziehungslinie zum Weltmittelpunkt.
  for (const [gid, g] of groups) {
    const gn = groupNodeOf.get(gid)!;
    const nodes = g.ids.map((id) => ctx.entityNodes.get(id)).filter((n): n is TransformNode => !!n);
    if (nodes.length === 0) continue;
    const c = [0, 0, 0];
    let minY = Infinity;
    for (const n of nodes) {
      const p = n.getAbsolutePosition();
      c[0] += p.x;
      c[2] += p.z;
      minY = Math.min(minY, p.y);
    }
    gn.position.set(c[0] / nodes.length, Number.isFinite(minY) ? minY : 0, c[2] / nodes.length);
    gn.computeWorldMatrix(true);
  }
  for (const e of chosen) {
    const node = ctx.entityNodes.get(e.id);
    if (!node) continue;
    renamed.push({ node, name: node.name, parent: node.parent, pose: poseOf(node) });
    node.name = exportLabel(e);
    const gn = e.group ? groupNodeOf.get(e.group) : undefined;
    if (gn) {
      // setParent behält die Weltlage (lokale Werte werden zur Gruppenmitte umgerechnet); zurückgesetzt wird exakt über pose.
      node.setParent(gn);
    }
  }

  const moving = recorded && recorded.recorder.tracks.size > 0
    ? buildAnimationGroup(ctx.scene, recorded.recorder.tracks, ctx.entityNodes, recorded.fps, (id) => { const g = byId.get(id)?.group; return g ? groupNodeOf.get(g)?.position : undefined; })
    : null;
  const recordedAnimations = new Set(moving?.targetedAnimations.map((t) => t.animation));

  try {
    const data = await GLTF2Export.GLBAsync(ctx.scene, baseName, {
      shouldExportNode,
      shouldExportAnimation: (animation) => recordedAnimations.has(animation),
      animationSampleRate: 1 / (recorded?.fps ?? 60),
      exportWithoutWaitingForScene: true,
      metadataSelector: (metadata: { entityId?: string } | null | undefined) => {
        const entity = metadata?.entityId ? byId.get(metadata.entityId) : undefined;
        if (!entity) return undefined;
        const groupId = (metadata as { cpGroupNode?: string }).cpGroupNode;
        if (groupId) return { cp_group: groupId, ...(entity.groupName ? { cp_group_name: entity.groupName } : {}) };
        return extrasOf(entity);
      },
    });
    const file = Object.entries(data.files).find(([name]) => name.endsWith('.glb'));
    if (!file) throw new Error('Der Export hat keine .glb-Datei geliefert.');
    const blob = file[1] instanceof Blob ? file[1] : new Blob([file[1]], { type: 'model/gltf-binary' });
    return { blob, fileName: `${baseName}.glb`, entities: chosen.length, skipped, ...(recorded ? { animation: { objects: recorded.recorder.tracks.size, seconds: recorded.seconds, fps: recorded.fps } } : {}) };
  } finally {
    moving?.dispose();
    for (const r of renamed) {
      r.node.parent = r.parent;
      if (r.pose) restorePose(r.node as TransformNode, r.pose);
      r.node.name = r.name;
    }
    for (const gn of groupNodes) gn.dispose();
    for (const m of swapped) m.mesh.material = m.original;
    for (const s of snapshots.values()) {
      s.mat.alpha = s.alpha;
      s.mat.transparencyMode = s.transparencyMode;
      s.mat.subSurface.isRefractionEnabled = s.refraction;
      s.mat.subSurface.refractionIntensity = s.refractionIntensity;
      s.mat.indexOfRefraction = s.ior;
      s.mat.name = s.name;
    }
  }
}
