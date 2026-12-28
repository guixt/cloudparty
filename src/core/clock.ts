/**
 * Spieluhr: Zeit für alles, was sich in der Welt bewegt (Wasser, Bewegungen, Skripte, Tageszyklus).
 * Normal läuft sie mit der echten Zeit. Beim Video-Export wird sie angehalten und Bild für Bild weitergestellt, damit das
 * Video auch dann gleichmäßig läuft, wenn ein Bild länger zum Zeichnen braucht. Nach dem Export läuft sie ohne Sprung weiter.
 */
export interface ClockParticipant {
  hold(): void;
  /** Um `ms` weiterstellen; der Export wartet auf das Ergebnis. */
  step(ms: number): void | Promise<void>;
  release(): void;
}

export class GameClock {
  private offset = 0;
  private held: { now: number; wall: number } | null = null;
  private readonly members = new Set<ClockParticipant>();

  constructor(
    private readonly real: () => number = () => performance.now(),
    private readonly wallReal: () => number = () => Date.now(),
  ) {}

  get isHeld(): boolean {
    return this.held !== null;
  }
  /** Millisekunden, springt nie zurück (Ersatz für performance.now()). */
  now(): number {
    return this.held ? this.held.now : this.real() + this.offset;
  }
  /** Uhrzeit (Ersatz für Date.now()); nach dem Export gilt sofort wieder die echte, weil sie alle Besucher teilen. */
  wallNow(): number {
    return this.held ? this.held.wall : this.wallReal();
  }
  join(member: ClockParticipant): () => void {
    this.members.add(member);
    if (this.held) member.hold();
    return () => void this.members.delete(member);
  }
  hold(): void {
    if (this.held) return;
    this.held = { now: this.now(), wall: this.wallReal() };
    for (const m of this.members) m.hold();
  }
  async step(ms: number): Promise<void> {
    if (!this.held) throw new Error('Die Spieluhr ist nicht angehalten.');
    this.held.now += ms;
    this.held.wall += ms;
    await Promise.all([...this.members].map((m) => m.step(ms)));
  }
  release(): void {
    if (!this.held) return;
    this.offset = this.held.now - this.real();
    this.held = null;
    for (const m of this.members) m.release();
  }
}

export const gameClock = new GameClock();
