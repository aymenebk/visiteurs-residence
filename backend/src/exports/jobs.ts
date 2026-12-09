// Export jobs — research 006 D-2, data-model 006. Rows in `export_jobs` are claimed with
// FOR UPDATE SKIP LOCKED by one worker loop (concurrency 1); at most 3 jobs are queued or running;
// a job is cancelled by the Responsable between two pages; a finished file and its row are purged
// 1 hour after the job ends ([REC] FR-011, to revisit with TODO(LEGAL_BASIS)).
import { once } from "node:events";

import {
  EXPORT_RETENTION_SECONDS,
  MAX_EXPORT_JOBS_IN_PROGRESS,
  type ExportSearch,
} from "@visiteurs/contract";
import { and, eq, inArray, lt, sql } from "drizzle-orm";

import { writeAudit } from "../audit/audit.js";
import type { Db } from "../db/client.js";
import { exportJobs, guards } from "../db/schema.js";
import { csvRow, csvStart } from "./csv.js";
import type { ExportFileStore } from "./files.js";
import { describeFilters, exportFileName, type ExportRow } from "./format.js";
import type { PdfRenderer } from "./pdf.js";
import { countRows, readRows } from "./rows.js";

export type ExportJobRow = typeof exportJobs.$inferSelect;

export interface ExportDeps {
  db: Db;
  files: ExportFileStore;
  pdf: PdfRenderer;
  timeZone: string;
}

export class ExportQueueFullError extends Error {
  constructor() {
    super("Export queue full");
    this.name = "ExportQueueFullError";
  }
}

/** Audit details of a search: which filters were used, never the plate value (research D-5). */
export function auditedFilters(search: ExportSearch): Record<string, unknown> {
  const { plateContains, ...rest } = search;
  return { ...rest, ...(plateContains !== undefined && { plateContains: "(présent)" }) };
}

/** Queues a job, or throws ExportQueueFullError when 3 are already queued or running. */
export async function createExportJob(
  db: Db,
  request: { format: "csv" | "pdf"; search: ExportSearch },
): Promise<ExportJobRow> {
  return db.transaction(async (tx) => {
    // One creation at a time, so two simultaneous requests cannot both take the 3rd place.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('export_jobs'))`);
    const [busy] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(exportJobs)
      .where(inArray(exportJobs.status, ["queued", "running"]));
    if (busy!.n >= MAX_EXPORT_JOBS_IN_PROGRESS) throw new ExportQueueFullError();
    const [job] = await tx
      .insert(exportJobs)
      .values({ format: request.format, filters: request.search })
      .returning();
    return job!;
  });
}

/**
 * DELETE /exports/{id}: a queued or running job is cancelled (kept, « annulé », until a second
 * delete or the purge); any other job is removed with its file. Returns what happened.
 */
export async function deleteExportJob(
  db: Db,
  files: ExportFileStore,
  id: string,
): Promise<"cancelled" | "deleted" | "absent"> {
  const outcome = await db.transaction(async (tx) => {
    const [job] = await tx.select().from(exportJobs).where(eq(exportJobs.id, id)).for("update");
    if (!job) return { result: "absent" as const };
    if (job.status === "queued" || job.status === "running") {
      await tx
        .update(exportJobs)
        .set({
          status: "cancelled",
          finishedAt: sql`now()`,
          expiresAt: sql`now() + make_interval(secs => ${EXPORT_RETENTION_SECONDS})`,
        })
        .where(eq(exportJobs.id, id));
      return { result: "cancelled" as const, job };
    }
    await tx.delete(exportJobs).where(eq(exportJobs.id, id));
    return { result: "deleted" as const, job };
  });
  if (outcome.job && outcome.result === "deleted") await files.remove(id, outcome.job.format);
  return outcome.result;
}

/** Removes jobs whose time is up, with their files. */
export async function purgeExpiredExports(db: Db, files: ExportFileStore): Promise<number> {
  const gone = await db
    .delete(exportJobs)
    .where(lt(exportJobs.expiresAt, sql`now()`))
    .returning({ id: exportJobs.id, format: exportJobs.format });
  for (const job of gone) await files.remove(job.id, job.format);
  return gone.length;
}

/** Takes the oldest queued job, or undefined. */
async function claimNext(db: Db): Promise<ExportJobRow | undefined> {
  return db.transaction(async (tx) => {
    const [next] = await tx
      .select({ id: exportJobs.id })
      .from(exportJobs)
      .where(eq(exportJobs.status, "queued"))
      .orderBy(exportJobs.createdAt, exportJobs.id)
      .limit(1)
      .for("update", { skipLocked: true });
    if (!next) return undefined;
    const [job] = await tx
      .update(exportJobs)
      .set({ status: "running", startedAt: sql`now()` })
      .where(eq(exportJobs.id, next.id))
      .returning();
    return job;
  });
}

/** The job was cancelled or deleted by the Responsable while it ran. */
class Cancelled extends Error {}

async function stillRunning(db: Db, id: string): Promise<boolean> {
  const [job] = await db
    .select({ status: exportJobs.status })
    .from(exportJobs)
    .where(eq(exportJobs.id, id));
  return job?.status === "running";
}

async function writeChunk(stream: NodeJS.WritableStream, text: string): Promise<void> {
  if (!stream.write(text)) await once(stream, "drain");
}

/**
 * Runs one queued job to its end. Returns false when there was none. Progress and cancellation go
 * through `db` (outside the snapshot), the rows through the REPEATABLE READ transaction.
 */
export async function runNextExportJob(deps: ExportDeps): Promise<boolean> {
  const { db, files, timeZone } = deps;
  const job = await claimNext(db);
  if (!job) return false;
  const search = job.filters as ExportSearch;
  const producedAt = new Date();

  try {
    const guardIdentifier = search.guardId
      ? (await db.select().from(guards).where(eq(guards.id, search.guardId)))[0]?.identifier
      : undefined;
    const heading = {
      producedAt,
      filters: describeFilters(search, timeZone, guardIdentifier),
      timeZone,
    };

    const pdfRows: ExportRow[] = [];
    const csv = job.format === "csv" ? await files.openTemporary(job.id, "csv") : undefined;
    try {
      await db.transaction(
        async (tx) => {
          const total = await countRows(tx, search);
          await db.update(exportJobs).set({ totalRows: total }).where(eq(exportJobs.id, job.id));
          if (csv) await writeChunk(csv, csvStart(heading));
          let done = 0;
          for await (const page of readRows(tx, search)) {
            if (!(await stillRunning(db, job.id))) throw new Cancelled();
            if (csv) await writeChunk(csv, page.map((r) => csvRow(r, timeZone)).join(""));
            else pdfRows.push(...page);
            done += page.length;
            await db.update(exportJobs).set({ doneRows: done }).where(eq(exportJobs.id, job.id));
          }
        },
        { isolationLevel: "repeatable read", accessMode: "read only" },
      );
    } finally {
      if (csv) {
        csv.end();
        await once(csv, "close");
      }
    }
    if (job.format === "pdf") {
      await files.prepare();
      await deps.pdf.render(heading, pdfRows, files.temporaryPathOf(job.id, "pdf"));
    }
    const bytes = await files.commit(job.id, job.format);

    const [finished] = await db
      .update(exportJobs)
      .set({
        status: "done",
        bytes,
        fileName: exportFileName(job.format, producedAt, timeZone),
        finishedAt: sql`now()`,
        expiresAt: sql`now() + make_interval(secs => ${EXPORT_RETENTION_SECONDS})`,
      })
      .where(and(eq(exportJobs.id, job.id), eq(exportJobs.status, "running")))
      .returning();
    if (!finished) throw new Cancelled(); // cancelled during the rendering
    await writeAudit(db, {
      actorRole: "system",
      action: "export.completed",
      outcome: "success",
      details: { exportId: job.id, format: job.format, rows: finished.totalRows, bytes },
    });
  } catch (error) {
    await files.remove(job.id, job.format);
    if (error instanceof Cancelled) return true;
    const message = error instanceof Error ? error.message : String(error);
    await db
      .update(exportJobs)
      .set({
        status: "failed",
        error: "L'export a échoué.",
        finishedAt: sql`now()`,
        expiresAt: sql`now() + make_interval(secs => ${EXPORT_RETENTION_SECONDS})`,
      })
      .where(and(eq(exportJobs.id, job.id), eq(exportJobs.status, "running")));
    await writeAudit(db, {
      actorRole: "system",
      action: "export.failed",
      outcome: "failure",
      details: { exportId: job.id, format: job.format, error: message.slice(0, 500) },
    });
  }
  return true;
}

/**
 * The worker loop: one job at a time, woken when a job is queued and every `intervalMs` anyway
 * (another process may have queued it, or the server restarted with jobs waiting).
 */
export class ExportWorker {
  private timer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;
  private again = false;

  constructor(
    private readonly deps: ExportDeps,
    private readonly onError: (error: unknown) => void = () => {},
    private readonly intervalMs = 2000,
  ) {}

  start(): void {
    this.timer = setInterval(() => void this.wake(), this.intervalMs);
    this.timer.unref();
    void this.wake();
  }

  /** Runs every waiting job, then purges expired ones. Safe to call while a run is in progress. */
  wake(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      do {
        this.again = false;
        try {
          while (await runNextExportJob(this.deps));
          await purgeExpiredExports(this.deps.db, this.deps.files);
        } catch (error) {
          this.onError(error);
        }
      } while (this.again);
    })().finally(() => {
      this.running = undefined;
    });
    return this.running;
  }

  async stop(): Promise<void> {
    clearInterval(this.timer);
    await this.running;
  }
}
