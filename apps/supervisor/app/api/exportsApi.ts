import type { SessionStore } from "@visiteurs/mobile-core/session";
import type { ExportsSource } from "../fake/exports";
import type { SupervisorApi } from "../services";
import { guarded } from "./guarded";

/**
 * The export screen's data source backed by the API (the contract mock with `--api=mock`, the
 * backend with `--api=real`), 006:T013. `download.url` is relative to the server root and signed
 * (no bearer token), so it is made absolute here for the file download.
 */
export function createApiExports(
  api: SupervisorApi,
  session: SessionStore,
  baseUrl: string,
): ExportsSource {
  const tap = { userInteraction: true };
  const absolute = <J extends { download: { url: string } | null }>(job: J): J =>
    job.download
      ? { ...job, download: { ...job.download, url: `${baseUrl}${job.download.url}` } }
      : job;
  return {
    create: (format, search) =>
      guarded(session, () => api.createExport({ format, search }, tap)).then(absolute),
    // Refreshing the list while a job runs is polling, not user activity (research 001 R-3).
    list: () => guarded(session, () => api.listExports()).then((jobs) => jobs.map(absolute)),
    remove: (exportId) => guarded(session, () => api.deleteExport(exportId, tap)),
  };
}
