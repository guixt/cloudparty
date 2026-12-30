/** Konsole und Skriptstatus je Objekt. Eigene Datei ohne CodeMirror, weil sie schon beim Start gebraucht wird. */

export interface LogLine {
  ts: number;
  level: 'log' | 'error';
  message: string;
}
export type ScriptStatus = 'running' | 'stopped' | 'error';
export interface StatusInfo {
  status: ScriptStatus;
  message?: string;
}

/** Ringpuffer pro Objekt (max. `max` Zeilen) plus letzter Skriptstatus. */
export class ConsoleStore {
  private lines = new Map<string, LogLine[]>();
  private statuses = new Map<string, StatusInfo>();
  private listeners = new Set<() => void>();
  version = 0;

  constructor(readonly max = 200) {}

  push(entityId: string, line: LogLine): void {
    const list = this.lines.get(entityId) ?? [];
    list.push(line);
    if (list.length > this.max) list.splice(0, list.length - this.max);
    this.lines.set(entityId, list);
    this.changed();
  }
  getLines(entityId: string): readonly LogLine[] {
    return this.lines.get(entityId) ?? [];
  }
  clear(entityId: string): void {
    this.lines.delete(entityId);
    this.changed();
  }
  setStatus(entityId: string, info: StatusInfo): void {
    this.statuses.set(entityId, info);
    this.changed();
  }
  getStatus(entityId: string): StatusInfo | undefined {
    return this.statuses.get(entityId);
  }
  forget(entityId: string): void {
    this.lines.delete(entityId);
    this.statuses.delete(entityId);
    this.changed();
  }
  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  private changed(): void {
    this.version++;
    for (const l of [...this.listeners]) l();
  }
}
