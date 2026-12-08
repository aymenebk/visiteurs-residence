// Refreshing the snapshots (005:T020): on reconnection and every 5 minutes while online (research
// D-6). A refresh that fails keeps the old snapshot: offline data is never wiped by a bad network.
import { ApiError, type Bloc, type PresentVisits, type VehicleRecord } from "@visiteurs/contract";

import type { OfflineCache } from "./snapshots";

export const CACHE_REFRESH_INTERVAL_MS = 5 * 60 * 1000;

/** The part of the API client used to refresh (`ApiClient` satisfies it). */
export interface CacheApi {
  listPresentVisits(): Promise<PresentVisits>;
  listBlocs(): Promise<Bloc[]>;
  lookupVehicle(body: { plate: string }): Promise<VehicleRecord>;
}

export interface RefreshReport {
  present: "refreshed" | "failed";
  blocs: "refreshed" | "failed";
  vehicles: { refreshed: number; removed: number; failed: number };
}

export class CacheRefresher {
  private running: Promise<RefreshReport> | null = null;

  constructor(
    private readonly cache: OfflineCache,
    private readonly api: CacheApi,
    private readonly now: () => number = Date.now,
  ) {}

  /** One refresh at a time: a second call while one runs gets the same result. */
  refresh(): Promise<RefreshReport> {
    this.running ??= this.run().finally(() => {
      this.running = null;
    });
    return this.running;
  }

  private async run(): Promise<RefreshReport> {
    const report: RefreshReport = {
      present: "failed",
      blocs: "failed",
      vehicles: { refreshed: 0, removed: 0, failed: 0 },
    };
    try {
      const present = await this.api.listPresentVisits();
      await this.cache.replacePresent(present.items, this.now());
      report.present = "refreshed";
    } catch {
      /* keep the previous snapshot */
    }
    try {
      await this.cache.replaceBlocs(await this.api.listBlocs(), this.now());
      report.blocs = "refreshed";
    } catch {
      /* keep the previous snapshot */
    }
    for (const plate of await this.cache.vehiclePlates()) {
      try {
        await this.cache.saveVehicle(await this.api.lookupVehicle({ plate }), this.now());
        report.vehicles.refreshed++;
      } catch (error) {
        if (error instanceof ApiError && error.problem.code === "VEHICLE_NOT_FOUND") {
          // Deleted by the Responsable: it must disappear from the phone too.
          await this.cache.removeVehicle(plate);
          report.vehicles.removed++;
        } else {
          report.vehicles.failed++;
        }
      }
    }
    return report;
  }
}

export interface CacheSchedulerOptions {
  refresh: () => Promise<unknown>;
  intervalMs?: number;
  /** Whether the phone has network now; nothing is attempted while offline. */
  isOnline: () => boolean;
}

/** Runs `refresh` every 5 minutes while online, and right away when the network comes back. */
export function createCacheScheduler(options: CacheSchedulerOptions) {
  let timer: ReturnType<typeof setInterval> | null = null;
  const tick = () => {
    if (options.isOnline()) void options.refresh().catch(() => undefined);
  };
  return {
    start(): void {
      if (timer !== null) return;
      tick();
      timer = setInterval(tick, options.intervalMs ?? CACHE_REFRESH_INTERVAL_MS);
    },
    stop(): void {
      if (timer !== null) clearInterval(timer);
      timer = null;
    },
    /** The network came back (NetInfo event, wired in T017). */
    notifyReconnected(): void {
      if (timer !== null) tick();
    },
    isRunning: () => timer !== null,
  };
}
