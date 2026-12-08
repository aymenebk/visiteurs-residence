// When the engine runs (005:T017, research D-2): a timer every 30 s while the app is open, right away
// when the network comes back, and when the app returns to the foreground. Nothing is attempted
// while the phone has no network. The background task (T018) calls the same engine.
import type { SyncReport } from "./engine";

export const SYNC_INTERVAL_MS = 30_000;

export interface SyncSchedulerOptions {
  sync: (options?: { force?: boolean }) => Promise<SyncReport>;
  /** Whether the phone has network now. */
  isOnline: () => boolean;
  intervalMs?: number;
}

export function createSyncScheduler(options: SyncSchedulerOptions) {
  let timer: ReturnType<typeof setInterval> | null = null;
  const run = (force: boolean) => {
    if (options.isOnline()) void options.sync({ force }).catch(() => undefined);
  };
  return {
    start(): void {
      if (timer !== null) return;
      run(false);
      timer = setInterval(() => run(false), options.intervalMs ?? SYNC_INTERVAL_MS);
    },
    stop(): void {
      if (timer !== null) clearInterval(timer);
      timer = null;
    },
    /** NetInfo: the network came back. The wait after a failure is skipped. */
    notifyReconnected(): void {
      if (timer !== null) run(true);
    },
    /** The app came back to the foreground. */
    notifyForeground(): void {
      if (timer !== null) run(false);
    },
    isRunning: () => timer !== null,
  };
}
