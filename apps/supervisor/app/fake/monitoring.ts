// Fake data for the supervisor screens of feature 003 (task 003:T005), shaped like
// specs/003-monitoring-search-history/contracts/monitoring.openapi.yaml (draft 1.2.0). The Zod
// schemas arrive with 003:T001; until then the types below mirror the draft. Screens read data
// through `MonitoringSource`, so the mock/real source replaces `fakeSource` without touching them.
import { ApiError, type ReviewItem, type Visit } from "@visiteurs/contract";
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
  /** Guard of the entry or of the exit. */
  guardId?: string;
  status?: "present" | "exited";
  presentForMoreThanHours?: number;
  enteredFrom?: Date;
  enteredTo?: Date;
  exitedFrom?: Date;
  exitedTo?: Date;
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
  /** Open enum in the contract: "present" or "exited", other values possible later. */
  status: string;
  /** Complete history, most recent first. */
  visits: MonitoredVisit[];
}

/** Id of a photo, read from its signed link (`…/photos/{id}?v=…`), for the delete route. */
export function photoIdOf(url: string): string | null {
  return /\/photos\/([^/?]+)/.exec(url)?.[1] ?? null;
}

/** A problem answer built like the server's, for the fake source's failures. */
export function fakeProblem(status: number, code: string): ApiError {
  return new ApiError(status, { type: "about:blank", title: code, status, code });
}

/** Where the screens get their data: the contract mock or the backend (fake in tests). */
export interface MonitoringSource {
  fetchSummary: (
    etag: string | null,
  ) => Promise<{ status: 200; summary: MonitoringSummary } | { status: 304 }>;
  listPresent: () => Promise<MonitoredVisit[]>;
  search: (filters: SearchFilters) => Promise<SearchResult>;
  getVehicle: (vehicleId: string) => Promise<VehicleHistory | null>;
  /** Deletions (003 US4). A visit or photo already gone answers 404 (`ApiError`). */
  deletePhoto: (photoId: string) => Promise<void>;
  deleteVisit: (visitId: string) => Promise<void>;
  deleteVehicleHistory: (vehicleId: string) => Promise<void>;
  /** « À vérifier » (003 US2): flagged items, open or resolved. */
  listReview: (status: "open" | "resolved") => Promise<ReviewItem[]>;
  resolveReview: (id: string, note: string | null) => Promise<ReviewItem>;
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
  if (f.guardId && v.entry.guard.id !== f.guardId && v.exit?.guard.id !== f.guardId) return false;
  if (f.status === "present" && v.exit !== null) return false;
  if (f.status === "exited" && v.exit === null) return false;
  if (f.presentForMoreThanHours !== undefined) {
    if (v.exit !== null) return false;
    if (now - Date.parse(v.entry.at) < f.presentForMoreThanHours * HOUR) return false;
  }
  const entered = Date.parse(v.entry.at);
  if (f.enteredFrom && entered < f.enteredFrom.getTime()) return false;
  if (f.enteredTo && entered > f.enteredTo.getTime()) return false;
  const exited = v.exit ? Date.parse(v.exit.at) : null;
  if (f.exitedFrom && (exited === null || exited < f.exitedFrom.getTime())) return false;
  if (f.exitedTo && (exited === null || exited > f.exitedTo.getTime())) return false;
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

  const reviewId = (n: number) => `00000000-0000-4000-8000-00000000d${String(n).padStart(3, "0")}`;
  const nullRef = { visitId: null, vehicleId: null, eventId: null, quarantineId: null };
  const review: ReviewItem[] = [
    { type: "visit_without_photo", ref: { ...nullRef, visitId: visits[0]!.id } },
    { type: "exit_without_entry", ref: { ...nullRef, eventId: visitId(900) } },
    { type: "offline_clock_drift", ref: { ...nullRef, visitId: visits[1]!.id } },
    { type: "sync_quarantined", ref: { ...nullRef, quarantineId: visitId(901) } },
  ].map((item, i) => ({
    id: reviewId(i + 1),
    type: item.type,
    createdAt: new Date(now() - (i + 1) * HOUR).toISOString(),
    resolvedAt: null,
    note: null,
    ref: item.ref,
  }));
  const movementOfPhoto = (photoId: string) => {
    const visit = visits.find((v) => photoId === `${v.id}-in` || photoId === `${v.id}-out`);
    const side = visit && photoId.endsWith("-in") ? visit.entry : visit?.exit;
    return side?.photo ? side : null;
  };

  const source: MonitoringSource = {
    deletePhoto: (photoId) => {
      const m = movementOfPhoto(photoId);
      if (!m) return Promise.reject(fakeProblem(404, "PHOTO_NOT_FOUND"));
      m.photo = undefined;
      m.hasPhoto = false;
      m.photoDeleted = true;
      version += 1;
      return Promise.resolve();
    },
    deleteVisit: (id) => {
      const at = visits.findIndex((v) => v.id === id);
      if (at < 0) return Promise.reject(fakeProblem(404, "VISIT_NOT_FOUND"));
      visits.splice(at, 1);
      version += 1;
      return Promise.resolve();
    },
    deleteVehicleHistory: (id) => {
      if (!visits.some((v) => v.vehicleId === id)) {
        return Promise.reject(fakeProblem(404, "VEHICLE_NOT_FOUND"));
      }
      for (let i = visits.length - 1; i >= 0; i -= 1) {
        if (visits[i]!.vehicleId === id) visits.splice(i, 1);
      }
      version += 1;
      return Promise.resolve();
    },
    listReview: (status) =>
      Promise.resolve(
        structuredClone(review.filter((r) => (r.resolvedAt === null) === (status === "open"))),
      ),
    resolveReview: (id, note) => {
      const item = review.find((r) => r.id === id);
      if (!item) return Promise.reject(fakeProblem(404, "REVIEW_ITEM_NOT_FOUND"));
      if (item.resolvedAt === null) {
        item.resolvedAt = new Date(now()).toISOString();
        item.note = note;
        version += 1;
      }
      return Promise.resolve(structuredClone(item));
    },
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
          reviewOpenCount: review.filter((r) => r.resolvedAt === null).length,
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
