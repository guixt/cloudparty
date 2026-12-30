/** Tonspur für den Video-Export: mischt alle laufenden Klänge ab Sekunde 0, so laut wie an der jeweiligen Kameraposition. */
import { SOUND_REF, normalizeSound, soundGain, type SoundState } from '../../../shared/sound';
import type { EntitySpec, Vec3 } from '../../../shared/types';

export const TRACK_RATE = 48_000;
/** Der Browser mischt abschnittsweise, damit lange Fahrten nicht den Speicher füllen. */
const CHUNK_SECONDS = 30;
/** Abstand der Stützstellen für die Lautstärke (s). */
const STEP = 0.1;

interface Source {
  buffer: AudioBuffer;
  state: SoundState;
  pos: Vec3;
}
export interface Soundtrack {
  /** Namen der Klänge, die sich nicht laden ließen (z. B. fremde Adresse ohne Freigabe). */
  missing: string[];
  sources: number;
  chunks(): AsyncGenerator<AudioBuffer>;
}

/** Lautstärke an den Stützstellen eines Abschnitts. */
export function gainCurve(state: SoundState, pos: Vec3, camera: (time: number) => Vec3, from: number, seconds: number): Float32Array {
  const n = Math.max(2, Math.ceil(seconds / STEP) + 1);
  return Float32Array.from({ length: n }, (_, i) => {
    const c = camera(from + (seconds * i) / (n - 1));
    return state.volume * soundGain(Math.hypot(c[0] - pos[0], c[1] - pos[1], c[2] - pos[2]), state.range);
  });
}

export async function openSoundtrack(entities: EntitySpec[], duration: number, camera: (time: number) => Vec3): Promise<Soundtrack | null> {
  const wanted = entities.filter((e) => e.ref === SOUND_REF).map((e) => ({ entity: e, state: normalizeSound(e.state) })).filter(({ state }) => state.url && state.playing && state.volume > 0);
  if (wanted.length === 0 || typeof OfflineAudioContext === 'undefined') return null;
  const decoder = new OfflineAudioContext(2, 1, TRACK_RATE);
  const missing: string[] = [];
  const loaded = await Promise.all(
    wanted.map(async ({ entity, state }): Promise<Source | null> => {
      try {
        const response = await fetch(state.url);
        if (!response.ok) throw new Error(String(response.status));
        return { buffer: await decoder.decodeAudioData(await response.arrayBuffer()), state, pos: entity.transform.pos };
      } catch {
        missing.push(entity.name ?? 'Klang');
        return null;
      }
    }),
  );
  const sources = loaded.filter((s): s is Source => s !== null);
  return {
    missing,
    sources: sources.length,
    async *chunks() {
      for (let from = 0; from < duration; from += CHUNK_SECONDS) {
        const seconds = Math.min(CHUNK_SECONDS, duration - from);
        const audio = new OfflineAudioContext(2, Math.max(1, Math.round(seconds * TRACK_RATE)), TRACK_RATE);
        for (const { buffer, state, pos } of sources) {
          if (!state.loop && from >= buffer.duration) continue;
          const source = audio.createBufferSource();
          source.buffer = buffer;
          source.loop = state.loop;
          const gain = audio.createGain();
          gain.gain.setValueCurveAtTime(gainCurve(state, pos, camera, from, seconds), 0, seconds);
          source.connect(gain).connect(audio.destination);
          source.start(0, state.loop ? from % buffer.duration : from);
        }
        yield await audio.startRendering();
      }
    },
  };
}
