/**
 * Kamerafahrt als Videodatei: jedes Bild einzeln zeichnen und im Browser kodieren (WebCodecs über mediabunny).
 * MP4 mit H.264, sonst WebM. Die Bibliothek lädt erst beim ersten Export.
 */
import { TOUR_LIMITS, buildTrack, sampleTrack, type Tour, type TourPose } from '../../shared/tour';
import type { EntitySpec } from '../../shared/types';
import type { GameContext } from '../core/context';
import { restartSounds } from '../world/sound';
import { TRACK_RATE, openSoundtrack } from '../world/sound/soundtrack';
import { openRenderSession, yieldNow } from './render';

export interface VideoOptions {
  width: number;
  height: number;
  fps: number;
  onProgress?(done: number, total: number): void;
  signal?: AbortSignal;
}
export interface VideoResult {
  blob: Blob;
  extension: 'mp4' | 'webm';
  seconds: number;
  frames: number;
  sound: boolean;
  /** Hinweis, wenn Klänge fehlen. */
  note?: string;
}
export const VIDEO_LIMITS = { min: 160, max: 3840, fps: { min: 10, max: 60 } } as const;

export const NO_ENCODER_TEXT = 'Dieser Browser kann hier keine Videos erzeugen. Nimm ein aktuelles Chrome oder Edge und öffne die App über https oder über localhost bzw. 127.0.0.1.';

export async function exportVideo(ctx: GameContext, tour: Tour, o: VideoOptions): Promise<VideoResult> {
  const track = buildTrack(tour);
  if (track.duration < 0.2) throw new Error('Die Kamerafahrt ist zu kurz. Sie braucht mindestens zwei Stationen oder eine Haltezeit.');
  if (track.duration > TOUR_LIMITS.duration) throw new Error(`Die Kamerafahrt ist länger als ${TOUR_LIMITS.duration / 60} Minuten. Teile sie in mehrere auf.`);
  // Die Videoformate brauchen gerade Bildmaße.
  const size = (n: number) => 2 * Math.round(Math.min(VIDEO_LIMITS.max, Math.max(VIDEO_LIMITS.min, n)) / 2);
  const width = size(o.width);
  const height = size(o.height);
  const fps = Math.min(VIDEO_LIMITS.fps.max, Math.max(VIDEO_LIMITS.fps.min, Math.round(o.fps)));
  if (typeof VideoEncoder === 'undefined') throw new Error(NO_ENCODER_TEXT);

  const mb = await import('mediabunny');
  const bitrate = Math.round(Math.min(60e6, Math.max(2e6, width * height * fps * 0.15)));
  const mp4 = await mb.getFirstEncodableVideoCodec(['avc'], { width, height, bitrate });
  const codec = mp4 ?? (await mb.getFirstEncodableVideoCodec(['vp9', 'av1', 'vp8'], { width, height, bitrate }));
  if (!codec) throw new Error(`Dieser Browser kann kein Video mit ${width} × ${height} Pixeln erzeugen. Nimm eine kleinere Auflösung.`);

  const target = new mb.BufferTarget();
  const output = new mb.Output({ format: mp4 ? new mb.Mp4OutputFormat({ fastStart: 'in-memory' }) : new mb.WebMOutputFormat(), target });
  const frames = Math.max(1, Math.round(track.duration * fps));
  const world = ctx.store.getState();
  const soundtrack = await openSoundtrack(world.order.map((id) => world.entities[id]).filter((e): e is EntitySpec => !!e), frames / fps, (t) => (sampleTrack(track, t) as TourPose).pos);
  const audioBitrate = 160_000;
  const audioCodec = soundtrack?.sources ? await mb.getFirstEncodableAudioCodec(mp4 ? ['aac', 'opus', 'mp3'] : ['opus', 'vorbis'], { numberOfChannels: 2, sampleRate: TRACK_RATE, bitrate: audioBitrate }) : null;
  const note = soundtrack?.sources && !audioCodec ? 'Dieser Browser kann keinen Ton ins Video schreiben.' : soundtrack?.missing.length ? `Ohne Ton geblieben: ${soundtrack.missing.join(', ')}.` : undefined;
  const session = await openRenderSession(ctx, width, height, 'Gerade wird ein Video exportiert; bis es fertig ist, sind keine Aufnahmen möglich.');
  try {
    const source = new mb.CanvasSource(session.canvas, { codec, bitrate, keyFrameInterval: 2 });
    output.addVideoTrack(source, { frameRate: fps });
    const audio = audioCodec ? new mb.AudioBufferSource({ codec: audioCodec, bitrate: audioBitrate }) : null;
    if (audio) output.addAudioTrack(audio);
    await output.start();
    // Musik und Bewegungen beginnen mit dem ersten Bild.
    restartSounds();
    if (audio && soundtrack) {
      for await (const chunk of soundtrack.chunks()) {
        if (o.signal?.aborted) throw new DOMException('Abgebrochen', 'AbortError');
        await audio.add(chunk);
      }
      audio.close();
    }
    let shot = -1;
    for (let i = 0; i < frames; i++) {
      if (o.signal?.aborted) throw new DOMException('Abgebrochen', 'AbortError');
      const pose = sampleTrack(track, i / fps) as TourPose;
      await session.frame(pose, i === 0 ? 0 : 1000 / fps, pose.shot !== shot);
      shot = pose.shot;
      await source.add(i / fps, 1 / fps);
      o.onProgress?.(i + 1, frames);
      await yieldNow();
    }
    await output.finalize();
  } catch (error) {
    if (output.state !== 'finalized' && output.state !== 'canceled') await output.cancel().catch(() => undefined);
    throw error;
  } finally {
    session.close();
  }
  const extension = mp4 ? 'mp4' : 'webm';
  return { blob: new Blob([target.buffer as ArrayBuffer], { type: `video/${extension}` }), extension, seconds: frames / fps, frames, sound: audioCodec !== null, ...(note ? { note } : {}) };
}
