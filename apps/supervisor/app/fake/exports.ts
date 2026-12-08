// Fake export jobs for the supervisor's export screen (task 006:T005), shaped like
// specs/006-reports-exports/contracts/exports.openapi.yaml (draft 1.5.0). The Zod schemas arrive
// with 006:T001; until then the types below mirror the draft. Screens read jobs through
// `ExportsSource`, so the contract mock (006:T008) or the backend replaces the fake without
// touching them. A fake job takes about 3 s and its progress is computed from the clock, so tests
// drive it with a controllable `now`.
import { fakeProblem } from "./monitoring";

export type ExportFormat = "csv" | "pdf";

/** Open enum (research 002 D-8): other statuses may appear later. */
export type ExportStatus = "queued" | "running" | "done" | "failed" | "cancelled" | (string & {});

export interface ExportDownload {
  url: string;
  fileName: string;
  expiresAt: string;
  bytes: number;
}

export interface ExportJob {
  id: string;
  format: ExportFormat;
  status: ExportStatus;
  totalRows: number | null;
  doneRows: number;
  createdAt: string;
  expiresAt: string | null;
  error?: string | null;
  download: ExportDownload | null;
}

/** 003's `VisitSearch` without cursor and limit; the export carries exactly these filters. */
export type ExportSearch = Record<string, unknown>;

export interface ExportsSource {
  /** Queues an export of the visits matched by `search`. `EXPORT_QUEUE_FULL` (409) at 3 active jobs. */
  create: (format: ExportFormat, search: ExportSearch) => Promise<ExportJob>;
  /** Recent exports, newest first; expired ones are gone. */
  list: () => Promise<ExportJob[]>;
  /** Cancels a running job or deletes a finished file (idempotent). */
  remove: (exportId: string) => Promise<void>;
}

/** Jobs queued or running at once, at most (draft: `EXPORT_QUEUE_FULL`). */
export const MAX_ACTIVE_EXPORTS = 3;
const QUEUED_MS = 500;
const RUNNING_MS = 2500;
const FILE_LIFETIME_MS = 3_600_000; // [REC] FR-011: files are purged one hour later

/** U+FEFF, written as an escape so no invisible character sits in the source. */
const BOM = String.fromCharCode(0xfeff);

const pad = (n: number) => String(n).padStart(2, "0");

/** `passages_2026-12-01_1430.csv`, as the draft's example. */
export function exportFileName(format: ExportFormat, at: Date): string {
  const day = `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
  return `passages_${day}_${pad(at.getHours())}${pad(at.getMinutes())}.${format}`;
}

/** CSV as 006 writes it: UTF-8 BOM, `;`, CRLF, two header lines then the column header (FR-008). */
export function fixtureCsv(at: Date): string {
  const lines = [
    `Export des passages;Produit le ${pad(at.getDate())}/${pad(at.getMonth() + 1)}/${at.getFullYear()} à ${pad(at.getHours())}:${pad(at.getMinutes())}`,
    "Filtres;aucun filtre — الفلاتر: لا شيء",
    "Plaque;Bloc;Appartement;Entrée;Sortie",
    "1234567.123.16;03;08;2026-11-03 09:12;2026-11-03 11:40",
    "7654321.456.16;09;41;2026-12-03 08:05;",
    "ع ب ج 123;05;12;2026-12-02 18:30;2026-12-02 19:10",
  ];
  return `${BOM}${lines.join("\r\n")}\r\n`;
}

/** In-memory `ExportsSource`: jobs advance with the clock (queued, running, done in ~3 s). */
export function createFakeExports(
  now: () => number = Date.now,
  options: { rows?: number } = {},
): ExportsSource {
  interface Stored {
    id: string;
    format: ExportFormat;
    startedAt: number;
    cancelled: boolean;
  }
  const rows = options.rows ?? 1000;
  const jobs: Stored[] = [];
  let next = 1;

  const view = (j: Stored): ExportJob => {
    const elapsed = now() - j.startedAt;
    const createdAt = new Date(j.startedAt).toISOString();
    const base = { id: j.id, format: j.format, createdAt, error: null };
    if (j.cancelled) {
      return {
        ...base,
        status: "cancelled",
        totalRows: rows,
        doneRows: 0,
        expiresAt: null,
        download: null,
      };
    }
    if (elapsed < QUEUED_MS) {
      return {
        ...base,
        status: "queued",
        totalRows: null,
        doneRows: 0,
        expiresAt: null,
        download: null,
      };
    }
    if (elapsed < QUEUED_MS + RUNNING_MS) {
      const done = Math.floor((rows * (elapsed - QUEUED_MS)) / RUNNING_MS);
      return {
        ...base,
        status: "running",
        totalRows: rows,
        doneRows: done,
        expiresAt: null,
        download: null,
      };
    }
    const finishedAt = j.startedAt + QUEUED_MS + RUNNING_MS;
    const expires = finishedAt + FILE_LIFETIME_MS;
    const fileName = exportFileName(j.format, new Date(finishedAt));
    return {
      ...base,
      status: "done",
      totalRows: rows,
      doneRows: rows,
      expiresAt: new Date(expires).toISOString(),
      download: {
        url: `fixture://${fileName}`,
        fileName,
        expiresAt: new Date(expires).toISOString(),
        bytes: j.format === "csv" ? fixtureCsv(new Date(finishedAt)).length : 48_000,
      },
    };
  };

  const alive = () =>
    jobs.filter((j) => {
      const v = view(j);
      return v.expiresAt === null || Date.parse(v.expiresAt) > now();
    });

  return {
    create: (format) => {
      const active = alive().filter((j) => ["queued", "running"].includes(view(j).status));
      if (active.length >= MAX_ACTIVE_EXPORTS) {
        return Promise.reject(fakeProblem(409, "EXPORT_QUEUE_FULL"));
      }
      const job: Stored = {
        id: `00000000-0000-4000-8000-00000000e${String(next).padStart(3, "0")}`,
        format,
        startedAt: now(),
        cancelled: false,
      };
      next += 1;
      jobs.unshift(job);
      return Promise.resolve(view(job));
    },
    list: () => Promise.resolve(alive().map(view)),
    remove: (exportId) => {
      const at = jobs.findIndex((j) => j.id === exportId);
      if (at < 0) return Promise.resolve(); // idempotent
      const status = view(jobs[at]!).status;
      if (status === "queued" || status === "running") jobs[at]!.cancelled = true;
      else jobs.splice(at, 1);
      return Promise.resolve();
    },
  };
}
