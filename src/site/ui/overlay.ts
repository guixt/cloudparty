/**
 * Grundriss-Overlay im Baumodus: Zonen, Türen, Linien und Deckenöffnungen des Bauplans flach über dem Fußboden.
 * Zwei Netze (Flächen/Striche und Beschriftungen), immer vor der Szene gezeichnet wie die Freiform-Griffe
 * (Renderreihenfolge-Gruppe 1, ohne Tiefenschreiben), als `buildOnly` markiert: nicht klickbar, nicht exportiert.
 */
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { DynamicTexture } from '@babylonjs/core/Materials/Textures/dynamicTexture';
import { Texture } from '@babylonjs/core/Materials/Textures/texture';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import { VertexBuffer } from '@babylonjs/core/Buffers/buffer';
import { VertexData } from '@babylonjs/core/Meshes/mesh.vertexData';
import { SITE_EXTENSION_KEY } from '../../../shared/site';
import { BUILD_CAMERA_NAME } from '../../build/camera';
import type { GameContext } from '../../core/context';
import { markBuildOnly } from '../../world/entities/parts';
import { OPENINGS_KEY, siteWithWindows } from '../core/windows';
import { LABEL_ASPECT, buildOverlay, labelCorners, labelQuadrant, type OverlayGeometry, type OverlayLabel } from './overlay.logic';
import { siteUi } from './state';

const ATLAS_WIDTH = 2048;

export class SiteOverlay {
  private offs: (() => void)[] = [];
  private meshes: Mesh[] = [];
  private materials: StandardMaterial[] = [];
  private labels: { mesh: Mesh; items: OverlayLabel[] } | null = null;
  private quadrant = 0;

  constructor(private readonly ctx: GameContext) {}

  attach(): void {
    const { bus, scene, store } = this.ctx;
    const sync = () => this.sync();
    const beforeRender = scene.onBeforeRenderObservable.add(() => this.follow());
    this.offs.push(() => scene.onBeforeRenderObservable.remove(beforeRender), bus.on('mode.changed', sync), siteUi.subscribe(sync));
    // Am gespeicherten Wert statt an site.changed/world.loaded: erfasst auch das Zurückrollen eines KI-Stapels (batch).
    this.offs.push(
      store.subscribe((s, prev) => {
        if ([SITE_EXTENSION_KEY, OPENINGS_KEY].some((k) => s.world.extensions?.[k] !== prev.world.extensions?.[k])) this.sync();
      }),
    );
    this.sync();
  }

  /** Anzeige neu aufbauen oder entfernen. */
  private sync(): void {
    this.clear();
    const { show, level } = siteUi.getState();
    if (!show || this.ctx.store.getState().mode !== 'build') return;
    const g = buildOverlay(siteWithWindows(this.ctx), level);
    if (g.indices.length > 0) this.buildShapes(g);
    if (g.labels.length > 0) this.buildLabels(g.labels);
    this.follow();
  }

  private material(name: string): StandardMaterial {
    const m = new StandardMaterial(name, this.ctx.scene);
    m.disableLighting = true;
    m.emissiveColor = Color3.White();
    m.backFaceCulling = false;
    m.disableDepthWrite = true;
    m.fogEnabled = false;
    this.materials.push(m);
    return m;
  }

  private mesh(name: string, data: VertexData, material: StandardMaterial, updatable = false): Mesh {
    const mesh = new Mesh(name, this.ctx.scene);
    data.applyToMesh(mesh, updatable);
    mesh.material = material;
    mesh.renderingGroupId = 1;
    mesh.isPickable = false;
    mesh.receiveShadows = false;
    mesh.applyFog = false;
    markBuildOnly(this.ctx, mesh);
    // Selbstleuchtende Farben sollen nicht überstrahlen.
    for (const layer of this.ctx.scene.effectLayers ?? []) (layer as { addExcludedMesh?(m: Mesh): void }).addExcludedMesh?.(mesh);
    this.meshes.push(mesh);
    return mesh;
  }

  private buildShapes(g: OverlayGeometry): void {
    const data = new VertexData();
    data.positions = g.positions;
    data.colors = g.colors;
    data.indices = g.indices;
    const mesh = this.mesh('site.overlay', data, this.material('siteOverlayMat'));
    mesh.hasVertexAlpha = true;
    mesh.alphaIndex = 1;
  }

  /** Alle Beschriftungen teilen sich eine Textur; gleiche Texte belegen nur ein Feld. */
  private buildLabels(items: OverlayLabel[]): void {
    const key = (l: OverlayLabel) => `${l.title}\n${l.sub ?? ''}`;
    const cells = [...new Map(items.map((l) => [key(l), l])).entries()];
    const ch = cells.length <= 75 ? 128 : 64;
    const cw = ch * LABEL_ASPECT;
    const cols = Math.floor(ATLAS_WIDTH / cw);
    const height = Math.ceil(cells.length / cols) * ch;
    const texture = new DynamicTexture('siteOverlayText', { width: ATLAS_WIDTH, height }, this.ctx.scene, true, Texture.TRILINEAR_SAMPLINGMODE);
    texture.hasAlpha = true;
    texture.anisotropicFilteringLevel = 8;
    const c = texture.getContext() as CanvasRenderingContext2D | null;
    const slot = new Map<string, [number, number]>();
    cells.forEach(([k, label], i) => {
      const x = (i % cols) * cw;
      const y = Math.floor(i / cols) * ch;
      slot.set(k, [x, y]);
      if (c) drawLabel(c, label, x, y, cw, ch);
    });
    if (c) texture.update();
    const material = this.material('siteOverlayText');
    material.diffuseTexture = texture;
    material.useAlphaFromDiffuseTexture = true;

    const data = new VertexData();
    data.positions = items.flatMap((l) => labelCorners(l, this.quadrant));
    data.uvs = items.flatMap((l) => {
      const [x, y] = slot.get(key(l)) as [number, number];
      const [u0, u1, v0, v1] = [x / ATLAS_WIDTH, (x + cw) / ATLAS_WIDTH, 1 - (y + ch) / height, 1 - y / height];
      return [u0, v0, u1, v0, u1, v1, u0, v1];
    });
    data.indices = items.flatMap((_, i) => [0, 1, 2, 0, 2, 3].map((n) => n + i * 4));
    const mesh = this.mesh('site.overlay.labels', data, material, true);
    mesh.alphaIndex = 2;
    this.labels = { mesh, items };
  }

  /** Je Bild: Schrift zum Betrachter drehen (Viertelschritte). */
  private follow(): void {
    if (!this.labels) return;
    const cam = this.ctx.scene.activeCamera;
    if (!cam || cam.name !== BUILD_CAMERA_NAME) return;
    const f = cam.getDirection(Vector3.Forward());
    const next = labelQuadrant([f.x, f.z], this.quadrant);
    if (next === this.quadrant) return;
    this.quadrant = next;
    this.labels.mesh.updateVerticesData(VertexBuffer.PositionKind, this.labels.items.flatMap((l) => labelCorners(l, next)), true);
  }

  private clear(): void {
    for (const mesh of this.meshes.splice(0)) mesh.dispose();
    for (const m of this.materials.splice(0)) m.dispose(false, true);
    this.labels = null;
  }

  dispose(): void {
    for (const off of this.offs.splice(0)) off();
    this.clear();
  }
}

function drawLabel(c: CanvasRenderingContext2D, label: OverlayLabel, x: number, y: number, w: number, h: number): void {
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.lineJoin = 'round';
  const text = (s: string, cy: number, size: number, weight: number) => {
    const font = (px: number) => `${weight} ${px}px system-ui, sans-serif`;
    c.font = font(size);
    const px = Math.min(size, (size * w * 0.92) / Math.max(1, c.measureText(s).width));
    c.font = font(px);
    c.lineWidth = Math.max(2, px * 0.2);
    c.strokeStyle = 'rgba(10, 16, 28, 0.85)';
    c.strokeText(s, x + w / 2, y + cy);
    c.fillStyle = '#ffffff';
    c.fillText(s, x + w / 2, y + cy);
  };
  text(label.title, label.sub ? h * 0.33 : h / 2, h * 0.42, 700);
  if (label.sub) text(label.sub, h * 0.75, h * 0.3, 500);
}
