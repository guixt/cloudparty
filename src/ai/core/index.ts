/**
 * KI-Kern (Paket 13): Claude-Client, Tool-Use-Schleife, Werkzeuge.
 * Test-Hook: nach `init` steht der Assistent als `window.__cloudpartyAi` bereit.
 */
import type { GameModule } from '../../core/context';
import { createTourHost } from '../../tour/host';
import { captureView } from './capture';
import { fetchImageAsDataUrl } from './imageFetch';
import { runtime as buildRuntime } from '../../build/runtime';
import type { AskClaude, AssistantApi } from '../api';
import { streamMessage } from './client';
import { createAssistant } from './loop';
import { scriptAi, scriptAiWorldKey } from '../script/service';
import { attachScriptLog } from './scriptTestTools';
import { estimateTokens, tooLongError } from './budget';
import { outputLimitNote } from './prompt';
import { getTokenLimits, hasApiKey } from './settings';

let assistant: AssistantApi | null = null;
let detachScriptLog: (() => void) | null = null;
let detachWorld: (() => void) | null = null;

export function getAssistant(): AssistantApi | null {
  return assistant;
}

export const askClaude: AskClaude = async (options) => {
  // Die Längengrenzen aus den KI-Einstellungen gelten auch für die Editor-KI (options.maxTokens ist nur ein Vorschlag).
  const limits = getTokenLimits();
  const system = `${options.system}\n\n${outputLimitNote(limits.maxOutputTokens)}`;
  const needed = estimateTokens(system) + estimateTokens(options.prompt);
  if (needed > limits.maxInputTokens) throw tooLongError(limits.maxInputTokens, needed);
  const result = await streamMessage({
    system,
    messages: [{ role: 'user', content: options.prompt }],
    maxTokens: limits.maxOutputTokens,
    signal: options.signal,
    onText: options.onDelta,
  });
  const text = result.content.map((b) => (b.type === 'text' ? b.text : '')).join('');
  return { text, inputTokens: result.inputTokens, outputTokens: result.outputTokens };
};

export function hasAiKey(): boolean {
  return hasApiKey();
}

const mod: GameModule = {
  id: 'ai-core',
  init(ctx) {
    detachScriptLog = attachScriptLog(ctx.bus);
    const world = () => scriptAi.setWorld(scriptAiWorldKey(ctx.config.serverUrl, ctx.store.getState().world.metadata.id));
    world();
    // metadata.id kann nach dem Laden noch gesetzt werden, ohne dass die Welt neu geladen wird
    let last = ctx.store.getState().world.metadata.id;
    const offs = [
      ctx.bus.on('world.loaded', world),
      ctx.store.subscribe((s) => {
        if (s.world.metadata.id === last) return;
        last = s.world.metadata.id;
        world();
      }),
    ];
    detachWorld = () => offs.forEach((off) => off());
    assistant = createAssistant({
      store: ctx.store,
      bus: ctx.bus,
      getAvatar: () => ({ position: [...ctx.localAvatar.presence.position], yaw: ctx.localAvatar.presence.yaw }),
      getHistory: () => buildRuntime.history,
      captureView: (req) => captureView(ctx, req),
      tours: createTourHost(ctx),
      fetchImage: (url) => fetchImageAsDataUrl(url),
    });
    (globalThis as { __cloudpartyAi?: AssistantApi }).__cloudpartyAi = assistant;
  },
  dispose() {
    detachScriptLog?.();
    detachScriptLog = null;
    detachWorld?.();
    detachWorld = null;
    assistant = null;
    delete (globalThis as { __cloudpartyAi?: AssistantApi }).__cloudpartyAi;
  },
};
export default mod;
