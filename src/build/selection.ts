/** Hervorhebung der Auswahl (HighlightLayer um die Meshes des Entity-Knotens). */
import '@babylonjs/core/Layers/highlightLayer';
import { HighlightLayer } from '@babylonjs/core/Layers/highlightLayer';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { TransformNode } from '@babylonjs/core/Meshes/transformNode';
import type { Scene } from '@babylonjs/core/scene';
import { HighlightProxies } from '../world/highlightProxy';

export class SelectionHighlight {
  private layer: HighlightLayer | null = null;
  /** Meshes in der Ebene: echte Meshes direkt, Instanzen über Hilfs-Meshes. */
  private meshes: Mesh[] = [];
  private proxies: HighlightProxies | null = null;
  private nodes: TransformNode[] = [];
  private targets: AbstractMesh[] = [];
  private readonly stop: () => void;

  constructor(private scene: Scene) {
    // Wechselt ein Objekt zwischen Instanz und echtem Mesh, bleibt sein Knoten: dann neu aufbauen.
    const observer = scene.onBeforeRenderObservable.add(() => {
      if (this.targets.some((m) => m.isDisposed())) this.set(this.nodes.filter((n) => !n.isDisposed()));
    });
    this.stop = () => scene.onBeforeRenderObservable.remove(observer);
  }

  set(input: TransformNode | null | undefined | (TransformNode | null | undefined)[]): void {
    this.clear();
    const nodes = (Array.isArray(input) ? input : [input]).filter((n): n is TransformNode => !!n);
    if (nodes.length === 0) return;
    if (!this.layer) {
      this.layer = new HighlightLayer('build.highlight', this.scene, { blurHorizontalSize: 0.8, blurVerticalSize: 0.8 });
      this.layer.innerGlow = false;
    }
    const color = Color3.FromHexString('#4da3ff');
    this.nodes = nodes;
    this.targets = nodes
      .flatMap((node) => (node instanceof Mesh ? [node as AbstractMesh] : []).concat(node.getChildMeshes(false)))
      .filter((m) => m.getTotalVertices() > 0 && m.isVisible);
    const instances = this.targets.filter((m) => m.isAnInstance);
    if (instances.length > 0) {
      this.proxies = new HighlightProxies(this.scene, instances, { color, alpha: 0 });
      // Baumodus-Hilfe: gehört nicht in Aufnahmen und Spiegel.
      for (const mesh of this.proxies.meshes) mesh.metadata = { buildOnly: true };
    }
    this.meshes = [...this.targets.filter((m): m is Mesh => m instanceof Mesh), ...(this.proxies?.meshes ?? [])];
    for (const mesh of this.meshes) this.layer.addMesh(mesh, color, true);
  }

  clear(): void {
    for (const mesh of this.meshes) if (!mesh.isDisposed()) this.layer?.removeMesh(mesh);
    this.proxies?.dispose();
    this.proxies = null;
    this.meshes = [];
    this.targets = [];
    this.nodes = [];
  }

  dispose(): void {
    this.stop();
    this.clear();
    this.layer?.dispose();
    this.layer = null;
  }
}
