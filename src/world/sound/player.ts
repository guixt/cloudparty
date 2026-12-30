/**
 * Spielt die Klang-Objekte ab. Maßgeblich ist die Spieluhr, nicht der Lautsprecher: Die Stelle im Klang folgt aus dem
 * Startzeitpunkt, die Audio-Elemente werden nur nachgestellt. So laufen Bewegungen im Takt auch dann, wenn der Browser
 * den Ton noch sperrt (bis zum ersten Klick) oder ein Video Bild für Bild entsteht.
 */
import { SOUND_REF, normalizeSound, soundGain, soundPosition, type SoundState } from '../../../shared/sound';
import type { EntitySpec, Vec3 } from '../../../shared/types';
import { gameClock } from '../../core/clock';
import type { GameContext } from '../../core/context';
import { soundUi } from './ui';

interface Voice {
  id: string;
  name: string;
  state: SoundState;
  pos: Vec3;
  /** Spieluhr (ms), zu der der Klang bei 0 stand. */
  startedAt: number;
  /** Wirkliche Länge laut Datei; `state.duration` überbrückt die Zeit bis dahin. */
  duration: number;
  el: HTMLAudioElement | null;
  failed: boolean;
}

/** Ab dieser Abweichung (s) wird der Ton nachgestellt; kleinere hört man nicht, das Nachstellen aber schon. */
const DRIFT = 0.2;
const SYNC_MS = 100;

export class SoundPlayer {
  private readonly voices = new Map<string, Voice>();
  private readonly disposers: (() => void)[] = [];
  private lastSync = -Infinity;

  constructor(
    private readonly ctx: GameContext,
    private readonly now: () => number = () => gameClock.now(),
    private readonly createAudio: () => HTMLAudioElement | null = () => (typeof Audio === 'undefined' ? null : new Audio()),
  ) {
    const { bus, scene } = ctx;
    const observer = scene.onBeforeRenderObservable.add(() => {
      const t = performance.now();
      if (t - this.lastSync < SYNC_MS) return;
      this.lastSync = t;
      this.sync();
    });
    this.disposers.push(
      () => scene.onBeforeRenderObservable.remove(observer),
      bus.on('world.loaded', () => this.reload()),
      bus.on('entity.added', ({ entity }) => this.put(entity)),
      bus.on('entity.changed', ({ entity }) => this.put(entity)),
      bus.on('entity.removed', ({ entity }) => this.drop(entity.id)),
      soundUi.subscribe(() => this.sync()),
      // Beim Video-Export ruht der Ton; das Video bekommt seine eigene Tonspur (soundtrack.ts).
      gameClock.join({ hold: () => this.pauseAll(), step: () => undefined, release: () => this.sync() }),
    );
    this.reload();
  }

  private reload(): void {
    for (const id of [...this.voices.keys()]) this.drop(id);
    const { entities, order } = this.ctx.store.getState();
    for (const id of order) if (entities[id]) this.put(entities[id]);
  }

  private put(entity: EntitySpec): void {
    if (entity.ref !== SOUND_REF) return this.drop(entity.id);
    const state = normalizeSound(entity.state);
    const old = this.voices.get(entity.id);
    if (old && old.state.url === state.url) {
      if (state.playing && !old.state.playing) old.startedAt = this.now();
      if (state.duration !== old.state.duration) old.duration = state.duration;
      old.state = state;
      old.pos = entity.transform.pos;
      old.name = entity.name ?? '';
      if (old.el) old.el.loop = state.loop;
      return;
    }
    this.drop(entity.id);
    const voice: Voice = { id: entity.id, name: entity.name ?? '', state, pos: entity.transform.pos, startedAt: this.now(), duration: state.duration, el: null, failed: false };
    const el = state.url ? this.createAudio() : null;
    if (el) {
      el.preload = 'auto';
      el.loop = state.loop;
      el.addEventListener('loadedmetadata', () => {
        if (Number.isFinite(el.duration) && el.duration > 0) voice.duration = el.duration;
      });
      el.addEventListener('error', () => {
        if (!voice.failed && this.voices.get(voice.id) === voice) this.ctx.bus.emit('ui.toast', { text: `Der Klang „${voice.name || 'Klang'}“ lässt sich nicht abspielen.`, kind: 'error' });
        voice.failed = true;
      });
      el.src = state.url;
      voice.el = el;
    }
    this.voices.set(entity.id, voice);
  }

  private drop(id: string): void {
    const voice = this.voices.get(id);
    if (!voice) return;
    this.voices.delete(id);
    if (!voice.el) return;
    voice.el.pause();
    voice.el.removeAttribute('src');
    voice.el.load();
  }

  private pauseAll(): void {
    for (const v of this.voices.values()) v.el?.pause();
  }

  private at(v: Voice): number | null {
    return v.state.playing ? soundPosition((this.now() - v.startedAt) / 1000, v.duration, v.state.loop) : null;
  }

  /** Stelle (s) im Klang mit dieser id oder diesem Namen; null = aus, zu Ende oder nicht vorhanden. */
  position(key: string): number | null {
    let voice = this.voices.get(key);
    if (!voice) for (const v of this.voices.values()) if (v.name === key) { voice = v; break; }
    return voice ? this.at(voice) : null;
  }

  /** Alle laufenden Klänge von vorn (Beginn einer Kamerafahrt). */
  restart(): void {
    for (const v of this.voices.values()) v.startedAt = this.now();
    if (!gameClock.isHeld) this.sync();
  }

  sync(): void {
    if (gameClock.isHeld) return;
    const { muted } = soundUi.getState();
    const ear = this.ctx.scene.activeCamera?.globalPosition;
    for (const v of this.voices.values()) {
      const { el } = v;
      if (!el || v.failed) continue;
      const at = this.at(v);
      const d = ear ? Math.hypot(ear.x - v.pos[0], ear.y - v.pos[1], ear.z - v.pos[2]) : 0;
      const volume = muted ? 0 : v.state.volume * soundGain(d, v.state.range);
      if (at === null || volume <= 0.001) {
        if (!el.paused) el.pause();
        continue;
      }
      el.volume = volume;
      const off = Math.abs(el.currentTime - at);
      // Kurz vor dem Rundenende ist die Abweichung scheinbar groß, wenn nur eine Seite schon neu begonnen hat.
      const drift = v.state.loop && v.duration > 0 ? Math.min(off, Math.abs(v.duration - off)) : off;
      if (drift > DRIFT && !el.seeking && el.readyState > 0) el.currentTime = at;
      // Vor der ersten Geste lehnt der Browser ab; der nächste Abgleich versucht es wieder.
      if (el.paused) void el.play()?.catch(() => undefined);
    }
  }

  dispose(): void {
    for (const d of this.disposers.splice(0)) d();
    for (const id of [...this.voices.keys()]) this.drop(id);
  }
}
