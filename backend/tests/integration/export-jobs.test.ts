import { readFile, writeFile } from "node:fs/promises";

import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { auditLog, exportJobs } from "../../src/db/schema.js";
import { ExportFileStore } from "../../src/exports/files.js";
import {
  auditedFilters,
  createExportJob,
  deleteExportJob,
  ExportQueueFullError,
  purgeExpiredExports,
  runNextExportJob,
  type ExportDeps,
} from "../../src/exports/jobs.js";
import type { PdfRenderer } from "../../src/exports/pdf.js";
import { openTestApp, type TestApp } from "../helpers/app.js";
import { hasTestDatabase } from "../helpers/db.js";
import { guardId, insertVehicle } from "../helpers/monitoring.js";

// 006:T004 — export_jobs and the worker: SKIP LOCKED claim (oldest first), at most 3 jobs queued or
// running, cancel between pages, failure, 1-hour purge.
describe.skipIf(!hasTestDatabase)("export jobs and worker", () => {
  let t: TestApp;
  let g01: string;
  const files = new ExportFileStore("./data/test-exports-jobs");
  /** Writes a small placeholder PDF; `during` runs while « rendering ». */
  let during: (() => Promise<void>) | undefined;
  let renderedRows = 0;
  const pdf: PdfRenderer = {
    async render(_heading, rows, outPath) {
      renderedRows = rows.length;
      await during?.();
      await writeFile(outPath, "%PDF-1.7 placeholder");
    },
  };
  let deps: ExportDeps;

  const job = async (id: string) =>
    (await t.handle.db.select().from(exportJobs).where(eq(exportJobs.id, id)))[0];
  /** n closed visits of one vehicle, one minute apart, in one statement. */
  async function visits(n: number) {
    const vehicle = await insertVehicle(t.handle.db, "1234567.123.16");
    await t.handle.db.execute(sql`
      INSERT INTO visits (vehicle_id, bloc, apartment, entry_guard_id, entered_at, entry_captured_at,
        entry_sent_at, entry_offline, entry_without_photo, exit_guard_id, exited_at,
        exit_captured_at, exit_sent_at, exit_offline, exit_without_photo)
      SELECT ${vehicle}, 5, 12, ${g01}, at, at, at, false, true, ${g01}, at + interval '30 seconds',
        at + interval '30 seconds', at + interval '30 seconds', false, true
      FROM (SELECT now() - make_interval(mins => i) AS at FROM generate_series(1, ${n}) AS i) s`);
  }

  beforeAll(async () => {
    t = await openTestApp();
    g01 = await guardId(t.handle.db);
    deps = { db: t.handle.db, files, pdf, timeZone: "Africa/Algiers" };
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await t.handle.db.execute(sql`TRUNCATE export_jobs, review_items, visits, vehicles CASCADE`);
    during = undefined;
  });

  describe("queue", () => {
    it("accepts 3 jobs in progress and refuses the 4th", async () => {
      for (let i = 0; i < 3; i++) await createExportJob(t.handle.db, { format: "csv", search: {} });
      await expect(createExportJob(t.handle.db, { format: "csv", search: {} })).rejects.toThrow(
        ExportQueueFullError,
      );
    });

    it("never lets simultaneous requests take more than 3 places", async () => {
      const results = await Promise.allSettled(
        Array.from({ length: 6 }, () =>
          createExportJob(t.handle.db, { format: "csv", search: {} }),
        ),
      );
      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(3);
      expect((await t.handle.db.select().from(exportJobs)).length).toBe(3);
    });

    it("frees a place when a job ends", async () => {
      for (let i = 0; i < 3; i++) await createExportJob(t.handle.db, { format: "csv", search: {} });
      expect(await runNextExportJob(deps)).toBe(true);
      await createExportJob(t.handle.db, { format: "csv", search: {} });
    });

    it("runs the oldest job first and says when there is nothing to do", async () => {
      const first = await createExportJob(t.handle.db, { format: "csv", search: {} });
      const second = await createExportJob(t.handle.db, { format: "csv", search: {} });
      await runNextExportJob(deps);
      expect((await job(first.id))!.status).toBe("done");
      expect((await job(second.id))!.status).toBe("queued");
      await runNextExportJob(deps);
      expect(await runNextExportJob(deps)).toBe(false);
    });
  });

  describe("running a job", () => {
    it("writes every row over several pages of 1 000 and records the progress", async () => {
      await visits(2300);
      const created = await createExportJob(t.handle.db, { format: "csv", search: {} });
      await runNextExportJob(deps);
      const done = (await job(created.id))!;
      expect(done).toMatchObject({ status: "done", totalRows: 2300, doneRows: 2300 });
      expect(done.fileName).toMatch(/^passages_\d{4}-\d{2}-\d{2}_\d{4}\.csv$/);
      const text = await readFile(files.pathOf(created.id, "csv"), "utf8");
      const rows = text.split("\r\n").slice(4).filter(Boolean);
      expect(rows).toHaveLength(2300);
      expect(new Set(rows).size).toBe(2300); // no row twice across the pages
      expect(done.bytes).toBe(Buffer.byteLength(text, "utf8"));
      // Ends 1 hour after it finished (FR-011).
      expect(done.expiresAt!.getTime() - done.finishedAt!.getTime()).toBe(3600_000);
    });

    it("gives the PDF renderer every row", async () => {
      await visits(12);
      const created = await createExportJob(t.handle.db, { format: "pdf", search: {} });
      await runNextExportJob(deps);
      expect(renderedRows).toBe(12);
      expect((await job(created.id))!.status).toBe("done");
      expect(await readFile(files.pathOf(created.id, "pdf"), "utf8")).toContain("%PDF");
    });

    it("logs the completion with the counts and no filter values", async () => {
      await visits(3);
      const created = await createExportJob(t.handle.db, {
        format: "csv",
        search: { plateContains: "1234567" },
      });
      await runNextExportJob(deps);
      const [row] = await t.handle.db
        .select()
        .from(auditLog)
        .where(
          sql`${auditLog.action} = 'export.completed' AND ${auditLog.details}->>'exportId' = ${created.id}`,
        );
      expect(row).toMatchObject({ actorRole: "system", outcome: "success" });
      expect(row!.details).toMatchObject({ exportId: created.id, rows: 3 });
      expect(JSON.stringify(row!.details)).not.toContain("1234567");
    });
  });

  describe("cancel and delete", () => {
    it("cancels a queued job: the worker skips it, a second delete removes it", async () => {
      const created = await createExportJob(t.handle.db, { format: "csv", search: {} });
      expect(await deleteExportJob(t.handle.db, files, created.id)).toBe("cancelled");
      expect(await runNextExportJob(deps)).toBe(false);
      expect((await job(created.id))!.status).toBe("cancelled");
      expect(await deleteExportJob(t.handle.db, files, created.id)).toBe("deleted");
      expect(await deleteExportJob(t.handle.db, files, created.id)).toBe("absent");
    });

    it("stops a job cancelled while it runs and leaves no file", async () => {
      await visits(5);
      const created = await createExportJob(t.handle.db, { format: "pdf", search: {} });
      during = async () => {
        await deleteExportJob(t.handle.db, files, created.id);
      };
      await runNextExportJob(deps);
      expect((await job(created.id))!.status).toBe("cancelled");
      expect(await files.open(created.id, "pdf")).toBeUndefined();
    });

    it("deletes a finished job with its file", async () => {
      await visits(2);
      const created = await createExportJob(t.handle.db, { format: "csv", search: {} });
      await runNextExportJob(deps);
      expect(await deleteExportJob(t.handle.db, files, created.id)).toBe("deleted");
      expect(await job(created.id)).toBeUndefined();
      expect(await files.open(created.id, "csv")).toBeUndefined();
    });
  });

  it("marks a job failed when rendering fails, logs it, keeps no file", async () => {
    during = () => Promise.reject(new Error("typst exploded"));
    const created = await createExportJob(t.handle.db, { format: "pdf", search: {} });
    await runNextExportJob(deps);
    const failed = (await job(created.id))!;
    expect(failed).toMatchObject({ status: "failed", error: "L'export a échoué." });
    expect(failed.expiresAt).not.toBeNull();
    expect(await files.open(created.id, "pdf")).toBeUndefined();
    const [row] = await t.handle.db
      .select()
      .from(auditLog)
      .where(
        sql`${auditLog.action} = 'export.failed' AND ${auditLog.details}->>'exportId' = ${created.id}`,
      );
    expect(row!.details).toMatchObject({ exportId: created.id, error: "typst exploded" });
  });

  it("purges jobs and files whose hour is over, keeps the others", async () => {
    await visits(1);
    const old = await createExportJob(t.handle.db, { format: "csv", search: {} });
    await runNextExportJob(deps);
    const recent = await createExportJob(t.handle.db, { format: "csv", search: {} });
    await runNextExportJob(deps);
    await t.handle.db
      .update(exportJobs)
      .set({ expiresAt: sql`now() - interval '1 second'` })
      .where(eq(exportJobs.id, old.id));
    expect(await purgeExpiredExports(t.handle.db, files)).toBe(1);
    expect(await job(old.id)).toBeUndefined();
    expect(await files.open(old.id, "csv")).toBeUndefined();
    expect((await job(recent.id))!.status).toBe("done");
  });

  it("audits filters without the plate value (research D-5)", () => {
    expect(auditedFilters({ plateContains: "1234567", bloc: 3 })).toEqual({
      plateContains: "(présent)",
      bloc: 3,
    });
    expect(auditedFilters({})).toEqual({});
  });
});
