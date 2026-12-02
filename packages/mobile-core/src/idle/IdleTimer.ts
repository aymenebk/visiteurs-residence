export interface IdleTimerOptions {
  /** Inactivity delay in milliseconds, e.g. `idleTimeoutSeconds * 1000` from the login response. */
  timeoutMs: number;
  onIdle: () => void;
  /** Wall clock in ms; injectable for tests. */
  now?: () => number;
}

/**
 * Fires `onIdle` once after `timeoutMs` without activity. Callers must call `touch()` only for
 * real user activity, never for background work (research R-3).
 *
 * Idleness is decided on elapsed wall-clock time, not on the timer alone: JS timers are paused or
 * delayed while the app is in the background, so `check()` must also be called when it returns to
 * the foreground. The server stays authoritative (it checks idleness on every request).
 */
export class IdleTimer {
  private active = false;
  private handle: ReturnType<typeof setTimeout> | null = null;
  private lastActivity = 0;
  private timeoutMs: number;
  private readonly onIdle: () => void;
  private readonly now: () => number;

  constructor(options: IdleTimerOptions) {
    this.timeoutMs = options.timeoutMs;
    this.onIdle = options.onIdle;
    this.now = options.now ?? Date.now;
  }

  get running(): boolean {
    return this.active;
  }

  start(): void {
    this.stop();
    this.active = true;
    this.lastActivity = this.now();
    this.schedule(this.timeoutMs);
  }

  /** Records activity; ignored when the timer is not running. Cheap: no timer is rescheduled. */
  touch(): void {
    if (this.active) this.lastActivity = this.now();
  }

  /** Fires `onIdle` now if the timeout has elapsed, otherwise waits for the remaining time. */
  check(): void {
    if (!this.active) return;
    const elapsed = Math.max(0, this.now() - this.lastActivity);
    if (elapsed >= this.timeoutMs) {
      this.stop();
      this.onIdle();
    } else {
      this.schedule(this.timeoutMs - elapsed);
    }
  }

  stop(): void {
    this.active = false;
    if (this.handle !== null) {
      clearTimeout(this.handle);
      this.handle = null;
    }
  }

  setTimeoutMs(timeoutMs: number): void {
    this.timeoutMs = timeoutMs;
    this.check();
  }

  private schedule(delayMs: number): void {
    if (this.handle !== null) clearTimeout(this.handle);
    this.handle = setTimeout(() => {
      this.handle = null;
      this.check();
    }, delayMs);
  }
}
