// 006 exports — POST/GET/DELETE /v1/exports and the signed GET /v1/export-files/{id}. The job runs in
// the worker (jobs.ts); these routes queue it, report progress and serve the finished file.
// Audit without plate values (research D-5).
import {
  BASE_PATH,
  CreateExportRequest,
  routes,
  toFastifyPath,
  type ExportJob,
} from "@visiteurs/contract";
import { and, desc, eq, gt, isNull, or, sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";

import { writeAudit } from "../audit/audit.js";
import type { Config } from "../config.js";
import type { Db } from "../db/client.js";
import { exportJobs } from "../db/schema.js";
import { sendProblem } from "../http/problem.js";
import { parseParams, sendOk } from "../http/validate.js";
import { checkRanges } from "../search/filter.js";
import type { ExportFileStore } from "./files.js";
import {
  auditedFilters,
  createExportJob,
  deleteExportJob,
  ExportQueueFullError,
  type ExportJobRow,
  type ExportWorker,
} from "./jobs.js";
import { signedExportPath, verifyExportSignature } from "./signing.js";

export interface ExportRouteDeps {
  db: Db;
  config: Config;
  files: ExportFileStore;
  worker: ExportWorker;
}

const CONTENT_TYPES = { csv: "text/csv; charset=utf-8", pdf: "application/pdf" } as const;

/** Not purged yet: no end time, or an end time still ahead. */
const alive = or(isNull(exportJobs.expiresAt), gt(exportJobs.expiresAt, sql`now()`));

function toJob(row: ExportJobRow, secret: string): ExportJob {
  const ready = row.status === "done" && row.fileName !== null && row.bytes !== null;
  const link = ready ? signedExportPath(secret, row.id) : undefined;
  return {
    id: row.id,
    format: row.format,
    status: row.status,
    totalRows: row.totalRows,
    doneRows: row.doneRows,
    createdAt: row.createdAt.toISOString(),
    expiresAt: row.expiresAt?.toISOString() ?? null,
    error: row.error,
    download:
      ready && link
        ? {
            url: link.url,
            fileName: row.fileName!,
            expiresAt: new Date(link.exp * 1000).toISOString(),
            bytes: row.bytes!,
          }
        : null,
  };
}

export function registerExportRoutes(app: FastifyInstance, deps: ExportRouteDeps): void {
  const { db, config, files, worker } = deps;
  const secret = config.photoSigningSecret;

  const findAlive = async (id: string) =>
    (
      await db
        .select()
        .from(exportJobs)
        .where(and(eq(exportJobs.id, id), alive))
    )[0];

  app.post(`${BASE_PATH}${toFastifyPath(routes.createExport.path)}`, async (request, reply) => {
    const parsed = CreateExportRequest.safeParse(request.body);
    if (!parsed.success) {
      const fields = parsed.error.issues.map((i) => ({
        path: i.path.join("."),
        message: i.message,
      }));
      // Same rule as the search: a plate fragment too short once normalized is a search mistake.
      const code = parsed.error.issues.some(
        (i) => i.code === "custom" && i.path[0] === "search" && i.path[1] === "plateContains",
      )
        ? "SEARCH_INVALID"
        : "VALIDATION_FAILED";
      return sendProblem(reply, 400, code, { fields });
    }
    const { format, search } = parsed.data;
    const problems = checkRanges(search).map((p) => ({ ...p, path: `search.${p.path}` }));
    if (problems.length > 0) return sendProblem(reply, 400, "SEARCH_INVALID", { fields: problems });

    let job: ExportJobRow;
    try {
      job = await createExportJob(db, { format, search });
    } catch (error) {
      if (error instanceof ExportQueueFullError)
        return sendProblem(reply, 409, "EXPORT_QUEUE_FULL");
      throw error;
    }
    const { session } = request.auth!;
    await writeAudit(db, {
      actorRole: session.role,
      action: "export.requested",
      outcome: "success",
      sourceIp: request.ip,
      deviceId: session.deviceId,
      details: { exportId: job.id, format, filters: auditedFilters(search) },
    });
    void worker.wake();
    return sendOk(reply, routes.createExport, 202, toJob(job, secret));
  });

  app.get(`${BASE_PATH}${toFastifyPath(routes.listExports.path)}`, async (_request, reply) => {
    const rows = await db
      .select()
      .from(exportJobs)
      .where(alive)
      .orderBy(desc(exportJobs.createdAt), desc(exportJobs.id));
    return sendOk(
      reply,
      routes.listExports,
      200,
      rows.map((r) => toJob(r, secret)),
    );
  });

  app.get(`${BASE_PATH}${toFastifyPath(routes.getExport.path)}`, async (request, reply) => {
    const params = parseParams(routes.getExport.params, request, reply);
    if (!params) return reply;
    const job = await findAlive(params.exportId);
    if (!job) return sendProblem(reply, 404, "EXPORT_NOT_FOUND");
    return sendOk(reply, routes.getExport, 200, toJob(job, secret));
  });

  app.delete(`${BASE_PATH}${toFastifyPath(routes.deleteExport.path)}`, async (request, reply) => {
    const params = parseParams(routes.deleteExport.params, request, reply);
    if (!params) return reply;
    // Idempotent: an unknown or already removed job is answered 204 too.
    const result = await deleteExportJob(db, files, params.exportId);
    if (result !== "absent") {
      const { session } = request.auth!;
      await writeAudit(db, {
        actorRole: session.role,
        action: "export.deleted",
        outcome: "success",
        sourceIp: request.ip,
        deviceId: session.deviceId,
        details: { exportId: params.exportId, result },
      });
    }
    return sendOk(reply, routes.deleteExport, 204);
  });

  app.get(`${BASE_PATH}${toFastifyPath(routes.getExportFile.path)}`, async (request, reply) => {
    const { exportId } = request.params as { exportId: string };
    // Signature first, so an unsigned caller cannot tell which export ids exist.
    const check = verifyExportSignature(secret, exportId, request.query as object);
    if (!check.ok) {
      return sendProblem(reply, 403, "SIGNATURE_INVALID", {
        ...(check.reason === "expired" && { detail: "The link has expired" }),
      });
    }
    const job = await findAlive(exportId);
    const stream = job?.status === "done" ? await files.open(job.id, job.format) : undefined;
    if (!job || !stream) return sendProblem(reply, 404, "EXPORT_NOT_FOUND");

    // Only supervisor responses carry these links: the download is the Responsable's.
    await writeAudit(db, {
      actorRole: "supervisor",
      action: "export.downloaded",
      outcome: "success",
      sourceIp: request.ip,
      details: { exportId: job.id, format: job.format, bytes: job.bytes },
    });
    return reply
      .code(200)
      .type(CONTENT_TYPES[job.format])
      .header("Content-Disposition", `attachment; filename="${job.fileName}"`)
      .header("Cache-Control", "private, no-store")
      .send(stream);
  });
}
