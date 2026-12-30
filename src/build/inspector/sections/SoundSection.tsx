import { SOUND_REF, normalizeSound } from '../../../../shared/sound';
import type { EntitySpec } from '../../../../shared/types';
import type { GameContext } from '../../../core/context';
import { Field, NumField, readFileAsDataUrl, Section, TextField } from '../../fields';

/** Töne reisen als Text in der Weltdatei mit; größer sollte sie dadurch nicht werden. */
const MAX_SOUND_BYTES = 12 * 1024 * 1024;

function lengthOf(url: string): Promise<number> {
  return new Promise((resolve, reject) => {
    const el = new Audio();
    el.preload = 'metadata';
    el.onloadedmetadata = () => resolve(Number.isFinite(el.duration) ? Math.round(el.duration * 1000) / 1000 : 0);
    el.onerror = () => reject(new Error('Diese Datei kann der Browser nicht abspielen. Nimm MP3, M4A, OGG oder WAV.'));
    el.src = url;
  });
}

export function SoundSection({ ctx, entity, patch }: { ctx: GameContext; entity: EntitySpec; patch(p: Partial<EntitySpec>): void }) {
  if (entity.ref !== SOUND_REF) return null;
  const s = normalizeSound(entity.state);
  const set = (next: Record<string, unknown>) => patch({ state: { ...entity.state, ...next } });
  const upload = async (file: File | undefined) => {
    if (!file) return;
    try {
      const url = await readFileAsDataUrl(file, MAX_SOUND_BYTES);
      if (!url.startsWith('data:audio/')) throw new Error('Das ist keine Tondatei.');
      set({ url, duration: await lengthOf(url) });
    } catch (error) {
      ctx.bus.emit('ui.toast', { text: (error as Error).message, kind: 'error' });
    }
  };
  return (
    <Section title="Klang">
      <Field label="Tondatei hochladen">
        <input type="file" accept="audio/*" className="cpb-file" data-testid="insp-sound-file" onChange={(e) => void upload(e.target.files?.[0])} />
      </Field>
      <Field label="Oder Adresse (https)">
        <TextField testId="insp-sound-url" value={s.url.startsWith('data:') ? '(hochgeladene Datei)' : s.url} placeholder="https://…" onChange={(v) => !v.startsWith('(') && set({ url: v.trim(), duration: 0 })} />
      </Field>
      <Field label="Lautstärke (0 bis 1)">
        <NumField testId="insp-sound-volume" value={s.volume} step={0.05} min={0} max={1} onChange={(v) => set({ volume: v })} />
      </Field>
      <Field label="Hörbar bis (m)">
        <NumField testId="insp-sound-range" value={s.range} step={5} min={1} max={2000} onChange={(v) => set({ range: v })} />
      </Field>
      <label className="cpb-check">
        <input type="checkbox" checked={s.loop} onChange={(e) => set({ loop: e.target.checked })} /> Wiederholen
      </label>
      <label className="cpb-check">
        <input type="checkbox" data-testid="insp-sound-playing" checked={s.playing} onChange={(e) => set({ playing: e.target.checked })} /> Läuft
      </label>
    </Section>
  );
}
