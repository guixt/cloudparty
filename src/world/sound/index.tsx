/** Klang-Objekte und Bewegung im Takt (Doku: docs/klang.md, Vertrag: shared/sound.ts). */
import { CreateSphere } from '@babylonjs/core/Meshes/Builders/sphereBuilder';
import { CreateTorus } from '@babylonjs/core/Meshes/Builders/torusBuilder';
import { useSyncExternalStore } from 'react';
import { useStore } from 'zustand';
import { SOUND_REF } from '../../../shared/sound';
import type { GameContext, GameModule } from '../../core/context';
import type { PanelProps } from '../../core/ui';
import { tourState } from '../../tour/state';
import { acquireMainMaterial } from '../entities/materials';
import { markBuildOnly, place } from '../entities/parts';
import { registerPrefab, type PrefabDef } from '../entities/prefabs';
import { MotionManager } from './motion';
import { SoundPlayer } from './player';
import { setMuted, soundUi } from './ui';

export const SOUND_PREFAB: PrefabDef = {
  ref: SOUND_REF,
  label: 'Klang',
  category: 'Medien',
  icon: '🔊',
  groundOffset: 1,
  stateKeys: [],
  defaults: { name: 'Klang', material: { color: '#8fd3ff' }, state: { volume: 0.8, range: 60, loop: true, playing: true }, physics: { mode: 'none' } },
  build(ctx, entity, root) {
    const { scene } = ctx;
    const marker = place(CreateSphere('soundMarker', { diameter: 0.3, segments: 12 }, scene), root, acquireMainMaterial(scene, root, 'soundMarker', entity.material, { color: '#8fd3ff', glow: 1, alpha: 0.9 }));
    markBuildOnly(ctx, marker);
    for (const diameter of [0.6, 0.9]) markBuildOnly(ctx, place(CreateTorus('soundRing', { diameter, thickness: 0.025, tessellation: 28 }, scene), root, marker.material));
  },
};

let player: SoundPlayer | null = null;
/** Laufende Klänge von vorn beginnen, z. B. am Anfang einer Kamerafahrt. */
export function restartSounds(): void {
  player?.restart();
}

const hasSound = (ctx: GameContext) => Object.values(ctx.store.getState().entities).some((e) => e?.ref === SOUND_REF);

function MuteButton({ ctx }: PanelProps) {
  const muted = useStore(soundUi, (s) => s.muted);
  const shown = useSyncExternalStore(ctx.store.subscribe, () => hasSound(ctx));
  if (!shown) return null;
  return (
    <button type="button" className="cp-button" data-testid="sound-toggle" aria-pressed={!muted} title={muted ? 'Ton einschalten' : 'Ton ausschalten'} onClick={() => setMuted(!muted)}>
      {muted ? 'Ton aus' : 'Ton an'}
    </button>
  );
}

const cleanups: (() => void)[] = [];
const mod: GameModule = {
  id: 'sound',
  init(ctx) {
    registerPrefab(SOUND_PREFAB);
    const sounds = new SoundPlayer(ctx);
    player = sounds;
    const motion = new MotionManager(ctx, (key) => sounds.position(key), () => tourState.getState().playing !== null);
    cleanups.push(() => motion.dispose(), () => sounds.dispose(), ctx.ui.register({ id: 'sound.toggle', slot: 'toolbar', order: 84, component: MuteButton }));
  },
  dispose() {
    for (const c of cleanups.splice(0)) c();
    player = null;
  },
};
export default mod;
