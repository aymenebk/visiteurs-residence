import { ApiError, type PhotoLinks, type VisitSearch } from "@visiteurs/contract";
import type { SessionStore } from "@visiteurs/mobile-core/session";
import type { MonitoringSource, SearchFilters } from "../fake/monitoring";
import type { SupervisorApi } from "../services";
import { guarded } from "./guarded";
import { absolutePhoto } from "./photoLinks";

const iso = (d: Date | undefined) => d?.toISOString();

/** Screen filters (`Date`s) to the contract's `VisitSearch` (ISO strings, no empty fields). */
export function toVisitSearch(f: SearchFilters): VisitSearch {
  const body: VisitSearch = {};
  if (f.plateContains) body.plateContains = f.plateContains;
  if (f.bloc !== undefined) body.bloc = f.bloc;
  if (f.apartment !== undefined) body.apartment = f.apartment;
  if (f.guardId) body.guardId = f.guardId;
  if (f.status) body.status = f.status;
  if (f.presentForMoreThanHours !== undefined) {
    body.presentForMoreThanHours = f.presentForMoreThanHours;
  }
  if (f.enteredFrom) body.enteredFrom = iso(f.enteredFrom);
  if (f.enteredTo) body.enteredTo = iso(f.enteredTo);
  if (f.exitedFrom) body.exitedFrom = iso(f.exitedFrom);
  if (f.exitedTo) body.exitedTo = iso(f.exitedTo);
  if (f.flags?.length) body.flags = f.flags;
  if (f.cursor) body.cursor = f.cursor;
  if (f.limit !== undefined) body.limit = f.limit;
  return body;
}

/**
 * The supervisor screens' data source backed by the API (the contract mock with `--api=mock`, the
 * backend with `--api=real`), 003:T017–T021. Polling the summary is not user activity (research
 * 001 R-3, 003 D-1); every other call comes from a tap and counts as activity.
 */
export function createApiMonitoring(
  api: SupervisorApi,
  session: SessionStore,
  baseUrl: string,
): MonitoringSource {
  const withPhoto = <M extends { photo?: PhotoLinks }>(m: M): M =>
    m.photo ? { ...m, photo: absolutePhoto(baseUrl, m.photo) } : m;
  const tap = { userInteraction: true };
  const run = <T>(call: () => Promise<T>) => guarded(session, call);
  return {
    fetchSummary: (etag) =>
      run(async () => {
        // The server's ETag is the quoted version (`"42"`); the hook keeps the bare version.
        const result = await api.getMonitoringSummary(
          etag === null ? {} : { ifNoneMatch: JSON.stringify(etag) },
        );
        return result.status === 304
          ? ({ status: 304 } as const)
          : ({ status: 200, summary: result.summary } as const);
      }),
    listPresent: () => run(async () => (await api.listPresentVisits(tap)).items),
    search: (filters) => run(() => api.searchVisits(toVisitSearch(filters), tap)),
    getVehicle: (vehicleId) =>
      run(() => api.getVehicleHistory(vehicleId, tap)).then(
        (vehicle) => ({
          ...vehicle,
          visits: vehicle.visits.map((v) => ({
            ...v,
            entry: withPhoto(v.entry),
            exit: v.exit && withPhoto(v.exit),
          })),
        }),
        (error: unknown) => {
          if (error instanceof ApiError && error.problem.code === "VEHICLE_NOT_FOUND") return null;
          throw error;
        },
      ),
    deletePhoto: (photoId) => run(() => api.deletePhoto(photoId, tap)),
    deleteVisit: (visitId) => run(() => api.deleteVisit(visitId, tap)),
    deleteVehicleHistory: (vehicleId) => run(() => api.deleteVehicleHistory(vehicleId, tap)),
    listReview: (status) =>
      run(async () => {
        const items = [];
        let cursor: string | undefined;
        do {
          const page = await api.listReviewItems({ status, ...(cursor && { cursor }) }, tap);
          items.push(...page.items);
          cursor = page.nextCursor ?? undefined;
        } while (cursor);
        return items;
      }),
    resolveReview: (id, note) => run(() => api.resolveReviewItem(id, { note }, tap)),
  };
}
