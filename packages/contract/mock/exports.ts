// Feature 006 routes of the mock (006:T008): export jobs over the rows of a search. A job takes
// about 3 s (queued 0.5 s, then running with progress), measured on the mock's clock so the suites
// can move it with `__mock/clock`. The CSV follows packages/contract/README.md (UTF-8 BOM, `;`,
// CRLF, every field quoted, formula guard); the PDF is a small 3-page fixture.
import { createHmac, randomUUID } from "node:crypto";

import type { FastifyInstance, FastifyReply } from "fastify";

import {
  CreateExportRequest,
  EXPORT_RETENTION_SECONDS,
  MAX_EXPORT_JOBS_IN_PROGRESS,
} from "../src/exports";
import { VisitSearch } from "../src/monitoring";
import { toFastifyPath } from "../src/permissions";
import { routes } from "../src/routes";
import { filterVisits } from "./monitoring";
import { sendProblem } from "./problem";
import type { MockState } from "./state";
import type { VisitsData } from "./visits";
import { reply200 } from "./validate";

const QUEUED_MS = 500;
const RUNNING_MS = 2500;
const LINK_SECONDS = 10 * 60; // the download link lasts 10 minutes
const SIGNING_SECRET = "mock-export-signing-secret";
/** RESIDENCE_TIMEZONE of the mock: Africa/Algiers, UTC+1 all year. */
const RESIDENCE_OFFSET_MS = 3600_000;
const PDF_PAGES = 3;

interface Job {
  id: string;
  format: "csv" | "pdf";
  createdAt: number;
  cancelled: boolean;
  totalRows: number;
  /** Frozen when the job is created: the rows of one consistent snapshot. */
  rows: string[][];
  filters: string;
}

/** U+FEFF, written as an escape so no invisible character sits in the source. */
const BOM = String.fromCharCode(0xfeff);

const pad = (n: number) => String(n).padStart(2, "0");

/** `AAAA-MM-JJ HH:MM` in the residence's time zone. */
function localTime(ms: number): string {
  const d = new Date(ms + RESIDENCE_OFFSET_MS);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}

function fileNameOf(job: Job, endedAt: number): string {
  const stamp = localTime(endedAt).replace(" ", "_").replace(":", "");
  return `passages_${stamp}.${job.format}`;
}

/** A value starting with = + - @ tab or CR is prefixed with `'` (spreadsheet formula injection). */
const guard = (value: string) => (/^[=+\-@\t\r]/.test(value) ? `'${value}` : value);
const quote = (value: string) => `"${guard(value).replace(/"/g, '""')}"`;

const HEADER = [
  "Matricule",
  "Bloc",
  "Appartement",
  "Entrée",
  "Sortie",
  "Gardien entrée",
  "Gardien sortie",
  "Statut",
];

/** The filters in plain French, for line 2 of the CSV and the PDF header. */
function describeFilters(f: VisitSearch): string {
  const parts: string[] = [];
  if (f.plateContains) parts.push(`plaque contient ${f.plateContains}`);
  if (f.bloc !== undefined) parts.push(`Bloc ${pad(f.bloc)}`);
  if (f.apartment !== undefined) parts.push(`Appartement ${pad(f.apartment)}`);
  if (f.status) parts.push(f.status === "present" ? "présents" : "sortis");
  if (f.enteredFrom) parts.push(`entrés depuis le ${f.enteredFrom.slice(0, 10)}`);
  if (f.enteredTo) parts.push(`entrés jusqu'au ${f.enteredTo.slice(0, 10)}`);
  if (f.presentForMoreThanHours)
    parts.push(`présents depuis plus de ${f.presentForMoreThanHours} h`);
  if (f.flags?.length) parts.push(`signalements : ${f.flags.join(", ")}`);
  return parts.length ? parts.join(" ; ") : "aucun filtre";
}

function csvOf(job: Job, endedAt: number): Buffer {
  const lines = [
    `${quote("Export du")};${quote(localTime(endedAt))}`,
    `${quote("Filtres")};${quote(job.filters)}`,
    "",
    HEADER.map(quote).join(";"),
    ...job.rows.map((row) => row.map(quote).join(";")),
  ];
  return Buffer.from(`${BOM}${lines.join("\r\n")}\r\n`, "utf8");
}

/** A valid 3-page A4 landscape PDF with the title and the filters; stands in for the real table. */
function pdfOf(job: Job, endedAt: number): Buffer {
  const objects: string[] = [];
  const add = (body: string) => objects.push(body) && objects.length;
  add("<< /Type /Catalog /Pages 2 0 R >>");
  const kids = Array.from({ length: PDF_PAGES }, (_, i) => `${4 + i * 2} 0 R`).join(" ");
  add(`<< /Type /Pages /Kids [${kids}] /Count ${PDF_PAGES} >>`);
  add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>");
  for (let page = 1; page <= PDF_PAGES; page += 1) {
    const text = (s: string) => s.replace(/[()\\]/g, "").replace(/[^\x20-\x7e]/g, "?");
    const stream = `BT /F1 14 Tf 40 540 Td (${text(`Export des passages - page ${page}/${PDF_PAGES}`)}) Tj 0 -22 Td (${text(`Produit le ${localTime(endedAt)} - ${job.totalRows} ligne(s)`)}) Tj 0 -22 Td (${text(`Filtres : ${job.filters}`)}) Tj ET`;
    add(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Resources << /Font << /F1 3 0 R >> >> /Contents ${objects.length + 2} 0 R >>`,
    );
    add(`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
  }
  let out = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) out += `${String(offset).padStart(10, "0")} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

export function registerExportRoutes(app: FastifyInstance, state: MockState, data: VisitsData) {
  const jobs: Job[] = [];
  state.onReset(() => {
    jobs.length = 0;
  });

  const endedAtOf = (j: Job) => j.createdAt + QUEUED_MS + RUNNING_MS;
  /** Finished or cancelled jobs disappear after the retention (1 hour), as the backend purges them. */
  const expiresAtOf = (j: Job) =>
    j.cancelled
      ? j.createdAt + EXPORT_RETENTION_SECONDS * 1000
      : endedAtOf(j) + EXPORT_RETENTION_SECONDS * 1000;
  const statusOf = (j: Job): "queued" | "running" | "done" | "cancelled" => {
    if (j.cancelled) return "cancelled";
    const elapsed = state.now() - j.createdAt;
    if (elapsed < QUEUED_MS) return "queued";
    return elapsed < QUEUED_MS + RUNNING_MS ? "running" : "done";
  };
  const alive = () => jobs.filter((j) => expiresAtOf(j) > state.now());
  const find = (id: string) => alive().find((j) => j.id === id);
  const inProgress = () => alive().filter((j) => ["queued", "running"].includes(statusOf(j)));

  const sign = (id: string, exp: number) =>
    createHmac("sha256", SIGNING_SECRET).update(`${id}.${exp}`).digest("hex");

  function view(j: Job) {
    const status = statusOf(j);
    const elapsed = state.now() - j.createdAt;
    const done = status === "done";
    const doneRows =
      status === "running"
        ? Math.floor((j.totalRows * (elapsed - QUEUED_MS)) / RUNNING_MS)
        : done
          ? j.totalRows
          : 0;
    const exp = Math.floor(state.now() / 1000) + LINK_SECONDS;
    return {
      id: j.id,
      format: j.format,
      status,
      totalRows: status === "queued" ? null : j.totalRows,
      doneRows,
      createdAt: new Date(j.createdAt).toISOString(),
      expiresAt: done || status === "cancelled" ? new Date(expiresAtOf(j)).toISOString() : null,
      error: null,
      download: done
        ? {
            url: `/v1/export-files/${j.id}?exp=${exp}&sig=${sign(j.id, exp)}`,
            fileName: fileNameOf(j, endedAtOf(j)),
            expiresAt: new Date(exp * 1000).toISOString(),
            bytes: (j.format === "csv" ? csvOf(j, endedAtOf(j)) : pdfOf(j, endedAtOf(j))).length,
          }
        : null,
    };
  }

  const notFound = (reply: FastifyReply) => sendProblem(reply, 404, "EXPORT_NOT_FOUND");
  const idOf = (params: unknown) => (params as { exportId?: string }).exportId ?? "";

  app.post(`/v1${toFastifyPath(routes.createExport.path)}`, (request, reply) => {
    const parsed = CreateExportRequest.safeParse(request.body);
    if (!parsed.success) {
      // A bad search is SEARCH_INVALID (as for POST /visits/search); anything else VALIDATION_FAILED.
      const onSearch = parsed.error.issues.some((i) => i.path[0] === "search");
      return sendProblem(reply, 400, onSearch ? "SEARCH_INVALID" : "VALIDATION_FAILED", {
        fields: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      });
    }
    if (inProgress().length >= MAX_EXPORT_JOBS_IN_PROGRESS) {
      return sendProblem(reply, 409, "EXPORT_QUEUE_FULL");
    }
    const search = parsed.data.search as VisitSearch;
    const identifierOf = (guardId: string) => state.guardById(guardId)?.identifier ?? "";
    const matches = filterVisits(data, search, state.now());
    const rows = matches.map((v) => {
      const vehicle = data.vehicleById(v.vehicleId)!;
      return [
        vehicle.plate,
        pad(v.bloc),
        pad(v.apartment),
        localTime(v.entry.at),
        v.exit ? localTime(v.exit.at) : "",
        identifierOf(v.entry.guardId),
        v.exit ? identifierOf(v.exit.guardId) : "",
        v.exit ? "sorti" : "présent",
      ];
    });
    const job: Job = {
      id: randomUUID(),
      format: parsed.data.format,
      createdAt: state.now(),
      cancelled: false,
      totalRows: rows.length,
      rows,
      filters: describeFilters(search),
    };
    jobs.unshift(job);
    return reply200(reply, routes.createExport, view(job), 202);
  });

  app.get(`/v1${toFastifyPath(routes.listExports.path)}`, (_request, reply) =>
    reply200(reply, routes.listExports, alive().map(view)),
  );

  app.get(`/v1${toFastifyPath(routes.getExport.path)}`, (request, reply) => {
    const job = find(idOf(request.params));
    return job ? reply200(reply, routes.getExport, view(job)) : notFound(reply);
  });

  app.delete(`/v1${toFastifyPath(routes.deleteExport.path)}`, (request, reply) => {
    const id = idOf(request.params);
    const job = find(id);
    if (job && ["queued", "running"].includes(statusOf(job))) {
      job.cancelled = true; // a cancelled job stays listed as « annulé » until it expires
    } else if (job) {
      jobs.splice(jobs.indexOf(job), 1);
    }
    return reply.code(204).send(); // idempotent: an unknown id is already gone
  });

  // Signed link, no bearer token: the signature and its expiry decide (like the photo links).
  app.get(`/v1${toFastifyPath(routes.getExportFile.path)}`, (request, reply) => {
    const id = idOf(request.params);
    const q = request.query as { exp?: string; sig?: string };
    const exp = Number(q.exp);
    if (!Number.isInteger(exp) || exp * 1000 <= state.now() || q.sig !== sign(id, exp)) {
      return sendProblem(reply, 403, "SIGNATURE_INVALID");
    }
    const job = find(id);
    if (!job || statusOf(job) !== "done") return notFound(reply);
    const endedAt = endedAtOf(job);
    const csv = job.format === "csv";
    return reply
      .code(200)
      .type(csv ? "text/csv; charset=utf-8" : "application/pdf")
      .header("Content-Disposition", `attachment; filename="${fileNameOf(job, endedAt)}"`)
      .send(csv ? csvOf(job, endedAt) : pdfOf(job, endedAt));
  });
}
