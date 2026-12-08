// Feature 006 — specs/006-reports-exports/contracts/exports.openapi.yaml and changes.md.
// An export is a background job over the rows of a search (003's `VisitSearch`): data only, never
// photos (spec Q2). File formats are described in packages/contract/README.md.
import { z } from "zod";

import { DateTime, openEnum, Uuid } from "./common";
import { VisitSearch } from "./monitoring";

export const EXPORT_FORMATS = ["csv", "pdf"] as const;
export const EXPORT_STATUSES = ["queued", "running", "done", "failed", "cancelled"] as const;

/** At most this many jobs queued or running at once; a 4th is refused with EXPORT_QUEUE_FULL. */
export const MAX_EXPORT_JOBS_IN_PROGRESS = 3;

/** A finished file and its row are purged this long after the job ends (research 006 D-2). */
export const EXPORT_RETENTION_SECONDS = 3600;

/** The filters of an export: 003's search without paging, since an export covers every match. */
export const ExportSearch = VisitSearch.omit({ cursor: true, limit: true });
export type ExportSearch = z.infer<typeof ExportSearch>;

export const CreateExportRequest = z.strictObject({
  format: z.enum(EXPORT_FORMATS),
  /** `{}` exports every visit. */
  search: ExportSearch,
});
export type CreateExportRequest = z.infer<typeof CreateExportRequest>;

/** Present once the file is ready; the link is signed and short-lived, like a photo link. */
export const ExportDownload = z.object({
  /** Relative to the server root, e.g. `/v1/export-files/{id}?exp=…&sig=…`. */
  url: z.string(),
  /** `passages_AAAA-MM-JJ_HHMM.csv` (or `.pdf`), in the residence's time zone. */
  fileName: z.string(),
  expiresAt: DateTime,
  bytes: z.int().min(0),
});
export type ExportDownload = z.infer<typeof ExportDownload>;

export const ExportJob = z.object({
  id: Uuid,
  format: z.enum(EXPORT_FORMATS),
  status: openEnum(EXPORT_STATUSES, "Export job status."),
  /** Known once the query has run; null while queued. */
  totalRows: z.int().min(0).nullable(),
  /** Progress, for the progress bar. */
  doneRows: z.int().min(0),
  createdAt: DateTime,
  /** When the file and the job disappear; null until the job has ended. */
  expiresAt: DateTime.nullable(),
  error: z.string().nullable().optional(),
  download: ExportDownload.nullable(),
});
export type ExportJob = z.infer<typeof ExportJob>;

/** Recent jobs that have not expired, newest first. */
export const ExportJobList = z.array(ExportJob);
export type ExportJobList = z.infer<typeof ExportJobList>;

export const ExportIdParams = z.strictObject({ exportId: Uuid });

/** Query of the signed file URL: expiry (Unix seconds) and HMAC signature. */
export const ExportFileQuery = z.strictObject({
  exp: z.coerce.number().int(),
  sig: z.string().min(1),
});
