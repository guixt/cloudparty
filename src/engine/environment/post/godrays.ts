/**
 * Sonnenstrahlen: volumetrisches Streulicht (Babylon) mit einer Sonnenscheibe in Richtung der Sonne.
 * Babylons Effekt gehört fest zu einer Kamera; die Spielkamera und die Voll-Aufnahmekamera (KI-Screenshot) haben deshalb
 * je eine eigene Instanz. Deren Render-Ziel hängt an ihrer Kamera und kostet im Spiel nichts.
 */
import type { Camera } from '@babylonjs/core/Cameras/camera';
import { Constants } from '@babylonjs/core/Engines/constants';
import { ShaderStore } from '@babylonjs/core/Engines/shaderStore';
import { StandardMaterial } from '@babylonjs/core/Materials/standardMaterial';
import { Color3 } from '@babylonjs/core/Maths/math.color';
import { Vector3 } from '@babylonjs/core/Maths/math.vector';
import type { AbstractMesh } from '@babylonjs/core/Meshes/abstractMesh';
import type { Mesh } from '@babylonjs/core/Meshes/mesh';
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { VolumetricLightScatteringPostProcess } from '@babylonjs/core/PostProcesses/volumetricLightScatteringPostProcess';
import type { Scene } from '@babylonjs/core/scene';
import { godRayStrength } from './looks';
import { isBareCamera, isTransientCamera } from './transient';

const BASE_EXPOSURE = 0.32;
const DISC_DISTANCE = 380;

/**
 * Babylons Shader hellt das ganze Bild fest um 10 % auf, auch bei Strahlen der Stärke 0. Beim Zu- und Abschalten (Blick zur
 * Sonne) sprang dadurch die Helligkeit. Hier wächst die Aufhellung mit der Stärke mit.
 */
export function smoothSceneGain(shader: string): string {
  return shader.replace('(1.5-0.4)', `(1.0+0.1*min(1.0,exposure/${BASE_EXPOSURE}))`);
}
const SHADER = 'volumetricLightScatteringPixelShader';
ShaderStore.ShadersStore[SHADER] = smoothSceneGain(ShaderStore.ShadersStore[SHADER]);

export interface GodRays {
  setEnabled(on: boolean): void;
  setSun(direction: Vector3, color?: Color3): void;
  update(): void;
  readonly disc: Mesh | null;
  dispose(): void;
}

export function createGodRays(scene: Scene, excluded: () => AbstractMesh[], onDisc: (mesh: AbstractMesh) => void): GodRays {
  let enabled = false;
  let broken = false;
  let disc: Mesh | null = null;
  interface Rays {
    camera: Camera;
    vls: VolumetricLightScatteringPostProcess;
  }
  const rays: { game: Rays | null; capture: Rays | null } = { game: null, capture: null };
  const sun = new Vector3(0, 1, 0);

  const ensureDisc = (): Mesh => {
    if (disc) return disc;
    disc = CreateSphere('env.godraySun', { diameter: 24, segments: 12 }, scene);
    disc.infiniteDistance = true;
    disc.isPickable = false;
    disc.applyFog = false;
    disc.alwaysSelectAsActiveMesh = true;
    const mat = new StandardMaterial('env.godraySunMat', scene);
    mat.disableLighting = true;
    mat.emissiveColor = new Color3(1, 0.95, 0.8);
    mat.fogEnabled = false;
    disc.material = mat;
    disc.position.copyFrom(sun).scaleInPlace(DISC_DISTANCE);
    onDisc(disc);
    return disc;
  };

  const drop = (slot: keyof typeof rays) => {
    const r = rays[slot];
    if (!r) return;
    rays[slot] = null;
    try {
      r.vls.dispose(r.camera);
    } catch {
      /* bereits freigegeben */
    }
  };
  const dropAll = () => {
    drop('game');
    drop('capture');
  };

  return {
    get disc() {
      return disc;
    },
    setEnabled(on) {
      enabled = on && !broken;
      if (!enabled) {
        dropAll();
        if (disc) disc.setEnabled(false);
      }
    },
    setSun(direction, color) {
      sun.copyFrom(direction);
      if (disc) {
        disc.position.copyFrom(sun).scaleInPlace(DISC_DISTANCE);
        if (color && disc.material) (disc.material as StandardMaterial).emissiveColor = color;
      }
    },
    update() {
      if (!enabled || broken) return;
      const cam = scene.activeCamera;
      if (!cam || isBareCamera(cam)) return;
      // Während eines KI-Screenshots ist kurz die Aufnahmekamera aktiv: eigene Instanz, die der Spielkamera bleibt unberührt.
      const slot = isTransientCamera(cam) ? 'capture' : 'game';
      const forward = cam.getForwardRay(1).direction;
      const elevation = (Math.asin(Math.min(1, Math.max(-1, sun.y))) * 180) / Math.PI;
      const strength = godRayStrength(elevation, Vector3.Dot(forward, sun));
      if (strength < 0.01) {
        drop(slot);
        if (disc) disc.setEnabled(false);
        return;
      }
      try {
        if (rays[slot] && rays[slot].camera !== cam) drop(slot);
        const mesh = ensureDisc();
        mesh.setEnabled(true); // die jeweils andere Kamera kann sie zuletzt ausgeblendet haben
        let r = rays[slot];
        if (!r) {
          const vls = new VolumetricLightScatteringPostProcess('env.godrays', 0.5, cam, mesh, 40, Constants.TEXTURE_BILINEAR_SAMPLINGMODE, scene.getEngine(), false);
          vls.weight = 0.6;
          vls.decay = 0.95;
          vls.density = 0.8;
          for (const m of excluded()) vls.excludedMeshes.push(m);
          rays[slot] = r = { camera: cam, vls };
        }
        r.vls.exposure = BASE_EXPOSURE * strength;
      } catch (error) {
        broken = true;
        dropAll();
        console.warn('[environment] Sonnenstrahlen nicht verfügbar', error);
      }
    },
    dispose() {
      dropAll();
      disc?.material?.dispose();
      disc?.dispose();
      disc = null;
    },
  };
}
