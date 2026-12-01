export interface IdleTimerOptions {
  /** Inactivity delay in milliseconds, e.g. `idleTimeoutSeconds * 1000` from the login response. */
  timeoutMs: number;
  onIdle: () => void;
}

/**
 * Fires `onIdle` once after `timeoutMs` without `touch()`. Callers must call `touch()` only for
 * real user touches, never for background work (research R-3).
 */
export class IdleTimer {
  private handle: ReturnType<typeof setTimeout> | null = null;
  private timeoutMs: number;
  private readonly onIdle: () => void;

  constructor(options: IdleTimerOptions) {
    this.timeoutMs = options.timeoutMs;
    this.onIdle = options.onIdle;
  }

  get running(): boolean {
    return this.handle !== null;
  }

  start(): void {
    this.stop();
    this.handle = setTimeout(() => {
      this.handle = null;
      this.onIdle();
    }, this.timeoutMs);
  }

  /** Restarts the countdown; ignored when the timer is not running. */
  touch(): void {
    if (this.handle !== null) this.start();
  }

  stop(): void {
    if (this.handle !== null) {
      clearTimeout(this.handle);
      this.handle = null;
    }
  }

  setTimeoutMs(timeoutMs: number): void {
    this.timeoutMs = timeoutMs;
    if (this.running) this.start();
  }
}
