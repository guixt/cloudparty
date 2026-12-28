/**
 * Hilfs-Meshes zum Hervorheben: Effekte wie HighlightLayer oder Overlay wirken nur auf echte Meshes, viele Objekte sind
 * aber Instanzen eines unsichtbaren Masters. Je Geometrie entsteht ein vorübergehendes Mesh, das (als Thin-Instanzen)
 * deckungsgleich über allen Vorlagen liegt und ihnen Bild für Bild folgt.
 */
import '@babylonjs/core/Meshes/thinInstanceMesh';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Geometry } from '@babylonjs/core/Meshes/geometry';
import { Mesh } from '@babylonjs/core/Meshes/mesh';
import type { Scene } from '@babylonjs/core/scene';

export interface HighlightLook {
  color: Color3;
  /** Deckkraft der Farbfläche; 0 = unsichtbar (nur Träger für einen Effekt). */
  alpha: number;
}

interface Proxy {
  mesh: Mesh;
  sources: AbstractMesh[];
  matrices: Float32Array;
}

export class HighlightProxies {
  private readonly material: StandardMaterial;
  private readonly proxies: Proxy[] = [];
  private readonly stop: () => void;

  constructor(scene: Scene, sources: readonly AbstractMesh[], look: HighlightLook) {
    const mat = new StandardMaterial('highlight.proxy', scene);
    mat.disableLighting = true;
    mat.emissiveColor = look.color;
    mat.diffuseColor = mat.specularColor = Color3.Black();
    mat.alpha = look.alpha;
    mat.backFaceCulling = false; // gespiegelte Vorlagen (negative Skalierung)
    mat.fogEnabled = false;
    mat.disableDepthWrite = true;
    mat.zOffset = -2; // knapp vor der Vorlage, sonst flimmert es
    mat.zOffsetUnits = -2;
    this.material = mat;

    const byGeometry = new Map<Geometry, AbstractMesh[]>();
    for (const source of new Set(sources)) {
      const geometry = (source as Mesh).geometry;
      if (!geometry || source.getTotalVertices() === 0) continue;
      const list = byGeometry.get(geometry);
      if (list) list.push(source);
      else byGeometry.set(geometry, [source]);
    }
    for (const [geometry, list] of byGeometry) {
      const mesh = new Mesh('highlight.proxy', scene);
      geometry.applyToMesh(mesh);
      mesh.material = mat;
      mesh.isPickable = false;
      mesh.alwaysSelectAsActiveMesh = true;
      const matrices = new Float32Array(list.length * 16);
      mesh.thinInstanceSetBuffer('matrix', matrices, 16, false);
      this.proxies.push({ mesh, sources: list, matrices });
    }
    const observer = scene.onBeforeRenderObservable.add(() => this.sync());
    this.stop = () => scene.onBeforeRenderObservable.remove(observer);
    this.sync();
  }

  get meshes(): Mesh[] {
    return this.proxies.map((p) => p.mesh);
  }

  /** Übernimmt Lage, Sichtbarkeit und Schnittebene der Vorlagen. */
  sync(): void {
    let clip = null as StandardMaterial['clipPlane'];
    for (const { mesh, sources, matrices } of this.proxies) {
      let n = 0;
      for (const source of sources) {
        if (source.isDisposed() || !source.isVisible || !source.isEnabled()) continue;
        source.computeWorldMatrix(true).copyToArray(matrices, n++ * 16);
        clip ??= source.material?.clipPlane ?? null;
      }
      // Mit 0 Thin-Instanzen zeichnete Babylon das Mesh selbst (im Ursprung).
      mesh.setEnabled(n > 0);
      if (n === 0) continue;
      mesh.thinInstanceCount = n;
      mesh.thinInstanceBufferUpdated('matrix');
    }
    if ((this.material.clipPlane ?? null) !== clip) {
      this.material.clipPlane = clip;
      this.material.markDirty(true);
    }
  }

  dispose(): void {
    this.stop();
    for (const { mesh } of this.proxies.splice(0)) mesh.dispose(false, false);
    this.material.dispose();
  }
}
