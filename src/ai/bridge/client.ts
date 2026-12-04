/**
 * Verbindung der App zum lokalen MCP-Server: nimmt Werkzeugaufrufe entgegen und führt sie aus.
 * Verbindet sich nur mit 127.0.0.1 und nur mit Token, baut sich bei Abbruch selbst wieder auf.
 */
import type { AppToServer, NotesSnapshot, ServerToApp } from '../../../shared/mcpBridge';

export interface SocketLike {
  send(data: string): void;
  close(code?: number): void;
  onopen: (() => void) | null;
  onmessage: ((ev: { data: unknown }) => void) | null;
  onclose: ((ev: { code: number }) => void) | null;
  onerror: (() => void) | null;
}

export interface CallResult {
  ok: boolean;
  content: string;
  summary: string;
  image?: string;
}

export interface BridgeClientDeps {
  createSocket(url: string): SocketLike;
  /** `author` ist der Urheber der Verbindung ('mcp:<kurze Sitzungs-id>'), neu je Verbindung. */
  run(name: string, input: unknown, author?: string): Promise<CallResult>;
  world(): string;
  /** Aktueller Notizen-Snapshot; fehlt er, werden keine Notizen gesendet. */
  notes?(): NotesSnapshot;
  onStatus(state: 'off' | 'connecting' | 'connected' | 'rejected', detail?: string): void;
  retryMs?: number;
}

export interface BridgeClient {
  start(port: number, token: string): void;
  stop(): void;
  /** Schickt den Notizen-Snapshot, falls verbunden (sonst kein Effekt). */
  sendNotes(): void;
}

/** Kurze, zufällige Sitzungs-Kennung (4 Hex-Zeichen). */
export function newSessionId(): string {
  return Math.floor(Math.random() * 0x10000).toString(16).padStart(4, '0');
}

export function createBridgeClient(deps: BridgeClientDeps): BridgeClient {
  let socket: SocketLike | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let active = false;
  let generation = 0;
  let connected = false;

  const clearTimer = () => {
    if (timer) clearTimeout(timer);
    timer = null;
  };

  const connect = (port: number, token: string, gen: number) => {
    if (!active || gen !== generation) return;
    deps.onStatus('connecting');
    let s: SocketLike;
    try {
      s = deps.createSocket(`ws://127.0.0.1:${port}/?token=${encodeURIComponent(token)}`);
    } catch {
      deps.onStatus('connecting', 'Verbindung nicht möglich');
      timer = setTimeout(() => connect(port, token, gen), deps.retryMs ?? 3000);
      return;
    }
    socket = s;
    // Jede Verbindung ist eine MCP-Sitzung (ein Claude-Desktop-Prozess); kurze Kennung als Urheber.
    const author = `mcp:${newSessionId()}`;
    const send = (m: AppToServer) => s.send(JSON.stringify(m));
    s.onmessage = (ev) => {
      let msg: ServerToApp;
      try {
        msg = JSON.parse(String(ev.data)) as ServerToApp;
      } catch {
        return;
      }
      if (msg.type === 'welcome') {
        deps.onStatus('connected');
        connected = true;
        send({ type: 'hello', world: deps.world() });
        if (deps.notes) send({ type: 'notes', snapshot: deps.notes() });
      } else if (msg.type === 'call') {
        void deps
          .run(msg.name, msg.input, author)
          .catch((e: Error): CallResult => ({ ok: false, content: `Interner Fehler: ${e.message}`, summary: 'Fehler' }))
          .then((r) => send({ type: 'result', id: msg.id, ok: r.ok, content: r.content, summary: r.summary, ...(r.image ? { image: r.image } : {}) }));
      }
    };
    s.onclose = (ev) => {
      if (gen !== generation) return;
      socket = null;
      connected = false;
      if (ev.code === 4401) {
        deps.onStatus('rejected', 'Token falsch');
        return;
      }
      if (!active) return;
      deps.onStatus('connecting', 'Server nicht erreichbar, neuer Versuch …');
      timer = setTimeout(() => connect(port, token, gen), deps.retryMs ?? 3000);
    };
    s.onerror = () => {
      /* onclose folgt */
    };
  };

  return {
    start(port, token) {
      this.stop();
      if (!token) {
        deps.onStatus('off', 'Kein Token eingetragen');
        return;
      }
      active = true;
      generation += 1;
      connect(port, token, generation);
    },
    sendNotes() {
      if (!connected || !socket || !deps.notes) return;
      socket.send(JSON.stringify({ type: 'notes', snapshot: deps.notes() } satisfies AppToServer));
    },
    stop() {
      active = false;
      connected = false;
      generation += 1;
      clearTimer();
      const s = socket;
      socket = null;
      if (s) {
        s.onclose = null;
        s.close();
      }
      deps.onStatus('off');
    },
  };
}
