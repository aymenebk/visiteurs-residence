// Fake data for the supervisor screens of feature 003 (task 003:T005), shaped like
// specs/003-monitoring-search-history/contracts/monitoring.openapi.yaml (draft 1.2.0). The Zod
// schemas arrive with 003:T001; until then the types below mirror the draft. Screens read data
// through `MonitoringSource`, so the mock/real source replaces `fakeSource` without touching them.
import type { Visit } from "@visiteurs/contract";
import type { MonitoringSummary } from "../hooks/useMonitoring";

export interface PhotoLinks {
  thumbUrl: string;
  fullUrl: string;
  expiresAt: string;
}

/** 002's Movement plus the supervisor-only photo fields (additive in 003). */
export type MonitoredMovement = Visit["entry"] & { photo?: PhotoLinks; photoDeleted?: boolean };

export type MonitoredVisit = Omit<Visit, "entry" | "exit"> & {
  entry: MonitoredMovement;
  exit: MonitoredMovement | null;
};

export type SearchFlag = "without_photo" | "nonstandard_plate" | "closed_on_reentry" | "offline";

/** `VisitSearch` of the draft contract (dates as `Date`; serialised to ISO by the real client). */
export interface SearchFilters {
  plateContains?: string;
  bloc?: number;
  apartment?: number;
  status?: "present" | "exited";
  presentForMoreThanHours?: number;
  enteredFrom?: Date;
  enteredTo?: Date;
  flags?: SearchFlag[];
  cursor?: string;
  limit?: number;
}

export interface SearchResult {
  total: number;
  items: MonitoredVisit[];
  nextCursor: string | null;
}

export interface VehicleHistory {
  vehicleId: string;
  plate: string;
  plateNonStandard: boolean;
  status: "present" | "exited";
  /** Complete history, most recent first. */
  visits: MonitoredVisit[];
}

/** Where the screens get their data: fake now, the contract mock or backend later. */
export interface MonitoringSource {
  fetchSummary: (
    etag: string | null,
  ) => Promise<{ status: 200; summary: MonitoringSummary } | { status: 304 }>;
  listPresent: () => Promise<MonitoredVisit[]>;
  search: (filters: SearchFilters) => Promise<SearchResult>;
  getVehicle: (vehicleId: string) => Promise<VehicleHistory | null>;
}

const HOUR = 3_600_000;
const GUARDS = [
  { id: "00000000-0000-4000-8000-0000000000a1", identifier: "g01" },
  { id: "00000000-0000-4000-8000-0000000000a2", identifier: "g02" },
];

// Plates from specs/002-vehicle-entry-exit/contracts/plate-cases.md (A1, A2, A3, A4) plus one
// non-standard foreign plate that needs the guard's confirmation.
const VEHICLES = [
  { plate: "1234567.123.16", nonStandard: false },
  { plate: "7654321.456.16", nonStandard: false },
  { plate: "0000001.001.01", nonStandard: false },
  { plate: "9999999.999.99", nonStandard: false },
  { plate: "0012345.115.31", nonStandard: false },
  { plate: "AB-123-CD", nonStandard: true },
];

const vehicleId = (i: number) => `00000000-0000-4000-8000-00000000b${i}00`.slice(0, 36);
const visitId = (n: number) => `00000000-0000-4000-8000-00000000c${String(n).padStart(3, "0")}`;

function movement(
  at: Date,
  guard: number,
  extra: Partial<MonitoredMovement> = {},
): MonitoredMovement {
  return {
    at: at.toISOString(),
    guard: GUARDS[guard % GUARDS.length]!,
    offline: false,
    withoutPhoto: false,
    hasPhoto: true,
    ...extra,
  };
}

function photo(id: string, now: number): PhotoLinks {
  return {
    thumbUrl: `fake://photos/${id}/thumb`,
    fullUrl: `fake://photos/${id}/full`,
    expiresAt: new Date(now + 10 * 60_000).toISOString(),
  };
}

/**
 * Deterministic history relative to `now`: 5 closed visits per vehicle, 60 days back, and the
 * vehicles 0, 1 and 5 currently inside (vehicle 1 for 30 h, the "present > 24 h" case).
 */
export function buildFakeVisits(now: number = Date.now()): MonitoredVisit[] {
  const visits: MonitoredVisit[] = [];
  let n = 0;
  VEHICLES.forEach((v, i) => {
    for (let k = 0; k < 5; k += 1) {
      n += 1;
      const entryAt = new Date(now - (k + 1) * 12 * 24 * HOUR - i * HOUR);
      const exitAt = new Date(entryAt.getTime() + (2 + k) * HOUR);
      const id = visitId(n);
      const withoutPhoto = n % 7 === 0;
      const photoDeleted = n % 11 === 0;
      visits.push({
        id,
        vehicleId: vehicleId(i),
        plate: v.plate,
        plateNonStandard: v.nonStandard,
        bloc: ((i + k) % 11) + 1,
        apartment: ((i * 7 + k * 5) % 42) + 1,
        entry: movement(entryAt, i + k, {
          withoutPhoto,
          hasPhoto: !withoutPhoto && !photoDeleted,
          photoDeleted,
          photo: withoutPhoto || photoDeleted ? undefined : photo(`${id}-in`, now),
        }),
        exit: movement(exitAt, i + k + 1, {
          offline: n % 13 === 0,
          hasPhoto: true,
          photo: photo(`${id}-out`, now),
        }),
        closedOnReentry: n % 17 === 0,
      });
    }
  });
  const insideHours: Record<number, number> = { 0: 3, 1: 30, 5: 1 };
  Object.entries(insideHours).forEach(([index, hours]) => {
    const i = Number(index);
    n += 1;
    const id = visitId(n);
    visits.push({
      id,
      vehicleId: vehicleId(i),
      plate: VEHICLES[i]!.plate,
      plateNonStandard: VEHICLES[i]!.nonStandard,
      bloc: i + 2,
      apartment: i * 6 + 3,
      entry: movement(new Date(now - hours * HOUR), i, { photo: photo(`${id}-in`, now) }),
      exit: null,
      closedOnReentry: false,
    });
  });
  return visits.sort((a, b) => b.entry.at.localeCompare(a.entry.at));
}

function matches(v: MonitoredVisit, f: SearchFilters, now: number): boolean {
  if (f.plateContains && !v.plate.toUpperCase().includes(f.plateContains.toUpperCase()))
    return false;
  if (f.bloc !== undefined && v.bloc !== f.bloc) return false;
  if (f.apartment !== undefined && v.apartment !== f.apartment) return false;
  if (f.status === "present" && v.exit !== null) return false;
  if (f.status === "exited" && v.exit === null) return false;
  if (f.presentForMoreThanHours !== undefined) {
    if (v.exit !== null) return false;
    if (now - Date.parse(v.entry.at) < f.presentForMoreThanHours * HOUR) return false;
  }
  const entered = Date.parse(v.entry.at);
  if (f.enteredFrom && entered < f.enteredFrom.getTime()) return false;
  if (f.enteredTo && entered > f.enteredTo.getTime()) return false;
  for (const flag of f.flags ?? []) {
    const hit =
      (flag === "without_photo" && (v.entry.withoutPhoto || v.exit?.withoutPhoto === true)) ||
      (flag === "nonstandard_plate" && v.plateNonStandard) ||
      (flag === "closed_on_reentry" && v.closedOnReentry) ||
      (flag === "offline" && (v.entry.offline || v.exit?.offline === true));
    if (!hit) return false;
  }
  return true;
}

/** Fake `MonitoringSource` over `buildFakeVisits`; the version changes when `bump()` is called. */
export function createFakeSource(now: () => number = Date.now) {
  const visits = buildFakeVisits(now());
  let version = 1;
  const present = () =>
    visits.filter((v) => v.exit === null).sort((a, b) => a.entry.at.localeCompare(b.entry.at));

  const source: MonitoringSource = {
    fetchSummary: (etag) => {
      if (etag === String(version)) return Promise.resolve({ status: 304 });
      const startOfDay = new Date(now());
      startOfDay.setHours(0, 0, 0, 0);
      return Promise.resolve({
        status: 200,
        summary: {
          version: String(version),
          presentCount: present().length,
          entriesToday: visits.filter((v) => Date.parse(v.entry.at) >= startOfDay.getTime()).length,
          reviewOpenCount: 4,
        },
      });
    },
    listPresent: () => Promise.resolve(present()),
    search: (filters) => {
      const all = visits.filter((v) => matches(v, filters, now()));
      const start = filters.cursor ? Number(filters.cursor) : 0;
      const limit = filters.limit ?? 50;
      const items = all.slice(start, start + limit);
      const next = start + limit;
      return Promise.resolve({
        total: all.length,
        items,
        nextCursor: next < all.length ? String(next) : null,
      });
    },
    getVehicle: (id) => {
      const own = visits.filter((v) => v.vehicleId === id);
      const first = own[0];
      if (!first) return Promise.resolve(null);
      return Promise.resolve({
        vehicleId: id,
        plate: first.plate,
        plateNonStandard: first.plateNonStandard,
        status: own.some((v) => v.exit === null) ? "present" : "exited",
        visits: own,
      });
    },
  };
  return { source, bump: () => void (version += 1) };
}

export const fakeSource: MonitoringSource = createFakeSource().source;
