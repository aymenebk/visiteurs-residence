// Fastify application (001:T021). Built from injected dependencies so tests use app.inject().
import multipart from "@fastify/multipart";
import { PHOTO_MAX_BYTES } from "@visiteurs/contract";
import Fastify, { type FastifyInstance } from "fastify";

import { registerBlocAdminRoutes } from "./admin/blocs.js";
import { registerGuardAdminRoutes } from "./admin/guards.js";
import { registerPasswordRoutes } from "./auth/password.js";
import { registerAuthRoutes } from "./auth/routes.js";
import { registerBlocRoutes } from "./blocs/routes.js";
import { registerCallRoutes } from "./calls/routes.js";
import type { Config } from "./config.js";
import type { Db } from "./db/client.js";
import { sendProblem } from "./http/problem.js";
import { ExportFileStore } from "./exports/files.js";
import { ExportWorker } from "./exports/jobs.js";
import { TypstPdfRenderer, type PdfRenderer } from "./exports/pdf.js";
import { registerExportRoutes } from "./exports/routes.js";
import { registerMonitoringRoutes } from "./monitoring/routes.js";
import { registerTestSupportRoutes, SyncCounters } from "./offline/test-support.js";
import { registerDeletionRoutes } from "./deletion/routes.js";
import { registerHistoryRoutes } from "./history/routes.js";
import { registerPhotoRoutes } from "./photos/routes.js";
import { registerSearchRoutes } from "./search/routes.js";
import { registerQuarantineRoutes } from "./quarantine/routes.js";
import { registerReviewRoutes } from "./review/routes.js";
import { LocalDiskPhotoStore, type PhotoStore } from "./photos/photo-store.js";
import { registerRbac } from "./rbac/rbac.js";
import { registerVisitRoutes } from "./visits/routes.js";

export interface AppDeps {
  db: Db;
  config: Config;
  /** Defaults to the local disk store in config.photoDir (research 002 D-3). */
  photoStore?: PhotoStore;
  /** Defaults to the Typst CLI in config.typstBin (006 research D-1). */
  pdfRenderer?: PdfRenderer;
}

declare module "fastify" {
  interface FastifyInstance {
    /** 006 export worker: woken when a job is queued; server.ts also starts its timer. */
    exportWorker: ExportWorker;
  }
}

export async function buildApp(deps: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    trustProxy: deps.config.trustProxy,
    // Only routes in the contract exist: no automatic HEAD twins of GET routes.
    exposeHeadRoutes: false,
    logger: {
      level: deps.config.logLevel,
      // Tokens and passwords never reach the logs (spec 001 FR-018, research R-9).
      redact: ["req.headers.authorization", "req.body.password"],
    },
  });

  // Malformed requests (invalid JSON, wrong content type) → 400 VALIDATION_FAILED; bugs → 500.
  app.setErrorHandler((error: unknown, request, reply) => {
    const status = (error as { statusCode?: number } | null)?.statusCode ?? 500;
    if (status < 500) {
      const detail = error instanceof Error ? error.message : String(error);
      return sendProblem(reply, 400, "VALIDATION_FAILED", { detail });
    }
    request.log.error({ err: error }, "unhandled error");
    return sendProblem(reply, 500, "INTERNAL_ERROR");
  });
  app.setNotFoundHandler((_request, reply) => sendProblem(reply, 404, "NOT_FOUND"));

  // Entries and exits: one JSON `data` part + one JPEG `photo` part ≤ 2 MB (research 002 D-4).
  await app.register(multipart, { limits: { fileSize: PHOTO_MAX_BYTES, files: 1, fields: 2 } });

  const photoStore = deps.photoStore ?? new LocalDiskPhotoStore(deps.config.photoDir);
  registerRbac(app, deps);
  registerAuthRoutes(app, deps);
  registerPasswordRoutes(app, deps);
  registerGuardAdminRoutes(app, deps);
  registerBlocAdminRoutes(app, deps);
  // 005:T014: soak-test counters only when TEST_SUPPORT is on (never in production).
  const syncCounters = deps.config.testSupport ? new SyncCounters() : undefined;
  if (syncCounters) registerTestSupportRoutes(app, syncCounters);
  registerVisitRoutes(app, { ...deps, photoStore, ...(syncCounters && { syncCounters }) });
  registerBlocRoutes(app, deps);
  registerCallRoutes(app, deps);
  registerReviewRoutes(app, deps);
  registerQuarantineRoutes(app, deps);
  registerMonitoringRoutes(app, deps);
  registerSearchRoutes(app, deps);
  registerHistoryRoutes(app, deps);
  registerPhotoRoutes(app, { ...deps, photoStore });
  registerDeletionRoutes(app, deps);

  const exportFiles = new ExportFileStore(deps.config.exportDir);
  const exportWorker = new ExportWorker(
    {
      db: deps.db,
      files: exportFiles,
      pdf: deps.pdfRenderer ?? new TypstPdfRenderer(deps.config.typstBin),
      timeZone: deps.config.residenceTimezone,
    },
    (error) => app.log.error({ err: error }, "export worker failed"),
  );
  app.decorate("exportWorker", exportWorker);
  app.addHook("onClose", () => exportWorker.stop());
  registerExportRoutes(app, { ...deps, files: exportFiles, worker: exportWorker });

  await app.ready();
  return app;
}
