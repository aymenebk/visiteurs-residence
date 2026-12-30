// Snapshots of what the server last told this phone (005:T020, research D-6): the vehicles inside,
// recently looked-up vehicles and the Bloc contacts. Each refresh REPLACES a snapshot, so an item the
// Responsable deleted disappears at the next refresh (spec 003 decision of 2026-12-01).
import type { Bloc, VehicleRecord, Visit } from "@visiteurs/contract";

import type { SqlDriver } from "../db/driver";

/** Most recently looked-up vehicles kept; the oldest are dropped first. */
export const VEHICLE_CACHE_LIMIT = 50;

export interface Snapshot<T> {
  data: T;
  /** Device clock (ms) when the server answered. */
  fetchedAt: number;
}

export class OfflineCache {
  constructor(private readonly db: SqlDriver) {}

  // ── vehicles inside (GET /visits/present) ───────────────────────────────────────────────────

  async replacePresent(visits: Visit[], fetchedAt: number): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.run("DELETE FROM cache_present");
      // One statement for the whole list: each one costs about 6 ms on the phone (spike-offline.md).
      await tx.run(
        `INSERT INTO cache_present (visit_id, plate, data)
         SELECT json_extract(value, '$.id'), json_extract(value, '$.plate'), value
         FROM json_each(?)`,
        [JSON.stringify(visits)],
      );
      await this.stamp(tx, "present", fetchedAt);
    });
  }

  /** Null when the list was never fetched (a fetched empty list is an empty snapshot). */
  async present(): Promise<Snapshot<Visit[]> | null> {
    const at = await this.fetchedAt("present");
    if (at === null) return null;
    const rows = await this.db.all<{ data: string }>("SELECT data FROM cache_present");
    return { data: rows.map((r) => JSON.parse(r.data) as Visit), fetchedAt: at };
  }

  // ── Bloc contacts (GET /blocs) ──────────────────────────────────────────────────────────────

  async replaceBlocs(blocs: Bloc[], fetchedAt: number): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.run("DELETE FROM cache_blocs");
      for (const bloc of blocs) {
        await tx.run("INSERT INTO cache_blocs (number, data) VALUES (?, ?)", [
          bloc.number,
          JSON.stringify(bloc),
        ]);
      }
      await this.stamp(tx, "blocs", fetchedAt);
    });
  }

  async blocs(): Promise<Snapshot<Bloc[]> | null> {
    const at = await this.fetchedAt("blocs");
    if (at === null) return null;
    const rows = await this.db.all<{ data: string }>(
      "SELECT data FROM cache_blocs ORDER BY number",
    );
    return { data: rows.map((r) => JSON.parse(r.data) as Bloc), fetchedAt: at };
  }

  // ── vehicles looked up (POST /vehicles/lookup) ──────────────────────────────────────────────

  /** Keeps the answer of an online lookup; keeps at most VEHICLE_CACHE_LIMIT, newest first. */
  async saveVehicle(record: VehicleRecord, fetchedAt: number): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.run(
        `INSERT INTO cache_vehicles (plate, data, fetched_at) VALUES (?, ?, ?)
         ON CONFLICT(plate) DO UPDATE SET data = excluded.data, fetched_at = excluded.fetched_at`,
        [record.plate, JSON.stringify(record), fetchedAt],
      );
      await tx.run(
        `DELETE FROM cache_vehicles WHERE plate NOT IN
           (SELECT plate FROM cache_vehicles ORDER BY fetched_at DESC, plate LIMIT ?)`,
        [VEHICLE_CACHE_LIMIT],
      );
    });
  }

  async vehicle(plate: string): Promise<Snapshot<VehicleRecord> | null> {
    const row = await this.db.get<{ data: string; fetched_at: number }>(
      "SELECT data, fetched_at FROM cache_vehicles WHERE plate = ?",
      [plate],
    );
    return row ? { data: JSON.parse(row.data) as VehicleRecord, fetchedAt: row.fetched_at } : null;
  }

  /** Plates of the cached vehicles, most recently fetched first (to refresh them). */
  async vehiclePlates(): Promise<string[]> {
    const rows = await this.db.all<{ plate: string }>(
      "SELECT plate FROM cache_vehicles ORDER BY fetched_at DESC, plate",
    );
    return rows.map((r) => r.plate);
  }

  /** The server no longer knows this vehicle (e.g. its visits were deleted): forget it. */
  async removeVehicle(plate: string): Promise<void> {
    await this.db.run("DELETE FROM cache_vehicles WHERE plate = ?", [plate]);
  }

  /** Everything is dropped, e.g. when the guard signs out (nothing of a session is left behind). */
  async clear(): Promise<void> {
    await this.db.transaction(async (tx) => {
      for (const table of ["cache_present", "cache_vehicles", "cache_blocs", "cache_meta"]) {
        await tx.run(`DELETE FROM ${table}`);
      }
    });
  }

  private stamp(
    tx: Pick<SqlDriver, "run">,
    name: "present" | "blocs",
    fetchedAt: number,
  ): Promise<unknown> {
    return tx.run(
      `INSERT INTO cache_meta (name, fetched_at) VALUES (?, ?)
       ON CONFLICT(name) DO UPDATE SET fetched_at = excluded.fetched_at`,
      [name, fetchedAt],
    );
  }

  private async fetchedAt(name: "present" | "blocs"): Promise<number | null> {
    const row = await this.db.get<{ fetched_at: number }>(
      "SELECT fetched_at FROM cache_meta WHERE name = ?",
      [name],
    );
    return row?.fetched_at ?? null;
  }
}
