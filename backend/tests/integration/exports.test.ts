import { spawnSync } from "node:child_process";

import { ExportJob, ExportJobList, SearchResult, type ExportSearch } from "@visiteurs/contract";
import { sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { buildApp } from "../../src/app.js";
import { auditLog, exportJobs } from "../../src/db/schema.js";
import type { ExportRow } from "../../src/exports/format.js";
import type { PdfRenderer } from "../../src/exports/pdf.js";
import { signedExportPath } from "../../src/exports/signing.js";
import {
  guardLogin,
  openTestApp,
  supervisorLogin,
  testConfig,
  tokenOf,
  type TestApp,
} from "../helpers/app.js";
import { hasTestDatabase } from "../helpers/db.js";
import {
  deleteAs,
  getAs,
  guardId,
  insertVehicle,
  insertVisit,
  postAs,
} from "../helpers/monitoring.js";

// 006:T009 — the export routes; T010 — export rows = search results for a filter matrix (SC-001),
// an empty search still gives a file, never a photo.
const HOUR = 3600_000;
const typstAvailable = spawnSync(testConfig.typstBin, ["--version"]).status === 0;

describe.skipIf(!hasTestDatabase)("exports", () => {
  let t: TestApp;
  let app: FastifyInstance; // same database; PDF rows captured instead of rendered
  let supervisor: string;
  let g01: string;
  let g02: string;
  let pdfRows: readonly ExportRow[] = [];
  const capture: PdfRenderer = {
    async render(_heading, rows, outPath) {
      pdfRows = rows;
      const { writeFile } = await import("node:fs/promises");
      await writeFile(outPath, "%PDF-1.7 captured");
    },
  };

  const create = (body: unknown, on = app) => postAs(on, "/v1/exports", supervisor, body);
  /** Queues an export and lets the worker finish it. */
  async function exported(search: ExportSearch, format: "csv" | "pdf" = "csv", on = app) {
    const response = await create({ format, search }, on);
    expect(response.statusCode).toBe(202);
    const job = ExportJob.parse(response.json());
    await on.exportWorker.wake();
    return ExportJob.parse((await getAs(on, `/v1/exports/${job.id}`, supervisor)).json());
  }
  const download = (url: string, on = app) => on.inject({ method: "GET", url });
  const csvRows = (text: string) =>
    text
      .split("\r\n")
      .slice(4)
      .filter(Boolean)
      .map((line) => line.slice(1, -1).split('";"'));
  async function searchAll(search: ExportSearch) {
    const items: SearchResult["items"] = [];
    let cursor: string | null | undefined;
    do {
      const page = SearchResult.parse(
        (
          await postAs(app, "/v1/visits/search", supervisor, {
            ...search,
            limit: 100,
            ...(cursor && { cursor }),
          })
        ).json(),
      );
      items.push(...page.items);
      cursor = page.nextCursor;
    } while (cursor);
    return items;
  }

  beforeAll(async () => {
    t = await openTestApp();
    app = await buildApp({ db: t.handle.db, config: testConfig, pdfRenderer: capture });
    g01 = await guardId(t.handle.db, "g01");
    g02 = await guardId(t.handle.db, "g02");

    // 130 visits: 3 vehicles, all Blocs, both guards, 3 still inside, over 5 days.
    const plates = ["1111111.111.11", "2222222.222.22", "AB-حارس-9"];
    const vehicles = [];
    for (const [i, plate] of plates.entries())
      vehicles.push(await insertVehicle(t.handle.db, plate, i === 2));
    const now = Date.now();
    for (let i = 0; i < 130; i++) {
      const enteredAt = new Date(now - (i * 55 + 30) * 60_000);
      await insertVisit(t.handle.db, {
        vehicleId: vehicles[i % 3]!,
        guard: i % 4 === 0 ? g02 : g01,
        enteredAt,
        // One open visit per vehicle (0, 1 and 2 by i % 3); visit 20 is inside for ~19 h.
        exitedAt: [0, 1, 20].includes(i) ? null : new Date(enteredAt.getTime() + 20 * 60_000),
        exitGuard: i % 2 === 0 ? g01 : g02,
        bloc: (i % 11) + 1,
        apartment: (i % 42) + 1,
        entryOffline: i % 7 === 0,
      });
    }
  });
  afterAll(async () => {
    await app.close();
    await t.close();
  });
  beforeEach(async () => {
    await t.handle.db.execute(sql`TRUNCATE export_jobs`);
    supervisor = await tokenOf(supervisorLogin(app, "Responsable01"));
  });

  describe("routes (T009)", () => {
    it("queues a job (202) and serves the file when it is done", async () => {
      const response = await create({ format: "csv", search: { status: "exited" } });
      expect(response.statusCode).toBe(202);
      expect(ExportJob.parse(response.json())).toMatchObject({
        format: "csv",
        status: "queued",
        totalRows: null,
        doneRows: 0,
        download: null,
      });
      const job = ExportJob.parse(response.json());
      await app.exportWorker.wake();
      const done = ExportJob.parse((await getAs(app, `/v1/exports/${job.id}`, supervisor)).json());
      const exited = (await searchAll({ status: "exited" })).length;
      expect(exited).toBeGreaterThan(100);
      expect(done).toMatchObject({ status: "done", totalRows: exited, doneRows: exited });
      expect(done.download!.fileName).toMatch(/^passages_\d{4}-\d{2}-\d{2}_\d{4}\.csv$/);
      expect(done.download!.url).toMatch(
        /^\/v1\/export-files\/[0-9a-f-]{36}\?exp=\d+&sig=[0-9a-f]+$/,
      );

      const file = await download(done.download!.url);
      expect(file.statusCode).toBe(200);
      expect(file.headers["content-type"]).toBe("text/csv; charset=utf-8");
      expect(file.headers["content-disposition"]).toBe(
        `attachment; filename="${done.download!.fileName}"`,
      );
      expect(file.rawPayload.subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
      expect(file.rawPayload.length).toBe(done.download!.bytes);
    });

    it("lists jobs newest first", async () => {
      const first = ExportJob.parse((await create({ format: "csv", search: {} })).json());
      const second = ExportJob.parse((await create({ format: "pdf", search: {} })).json());
      const list = ExportJobList.parse((await getAs(app, "/v1/exports", supervisor)).json());
      expect(list.map((j) => j.id)).toEqual([second.id, first.id]);
    });

    it("refuses a 4th job in progress: 409 EXPORT_QUEUE_FULL", async () => {
      await t.handle.db.insert(exportJobs).values([
        { format: "csv", filters: {} },
        { format: "csv", filters: {} },
        { format: "csv", filters: {} },
      ]);
      // A job of this app would be run at once by its worker: count only those already queued.
      const response = await postAs(t.app, "/v1/exports", supervisor, {
        format: "csv",
        search: {},
      });
      expect([response.statusCode, response.json<{ code: string }>().code]).toEqual([
        409,
        "EXPORT_QUEUE_FULL",
      ]);
    });

    it("answers SEARCH_INVALID for a bad search, VALIDATION_FAILED for a bad format", async () => {
      const code = async (body: unknown) => {
        const r = await create(body);
        return [r.statusCode, r.json<{ code: string }>().code];
      };
      expect(await code({ format: "csv", search: { plateContains: "A" } })).toEqual([
        400,
        "SEARCH_INVALID",
      ]);
      expect(
        await code({
          format: "csv",
          search: { enteredFrom: "2026-12-09T10:00:00Z", enteredTo: "2026-12-01T10:00:00Z" },
        }),
      ).toEqual([400, "SEARCH_INVALID"]);
      expect(await code({ format: "xlsx", search: {} })).toEqual([400, "VALIDATION_FAILED"]);
      expect(await code({ format: "csv" })).toEqual([400, "VALIDATION_FAILED"]);
    });

    it("answers EXPORT_NOT_FOUND for an unknown or expired job", async () => {
      const unknown = await getAs(
        app,
        "/v1/exports/00000000-0000-4000-8000-000000000000",
        supervisor,
      );
      expect([unknown.statusCode, unknown.json<{ code: string }>().code]).toEqual([
        404,
        "EXPORT_NOT_FOUND",
      ]);
      const done = await exported({ bloc: 1 });
      await t.handle.db.update(exportJobs).set({ expiresAt: sql`now() - interval '1 second'` });
      expect((await getAs(app, `/v1/exports/${done.id}`, supervisor)).statusCode).toBe(404);
      expect((await download(done.download!.url)).statusCode).toBe(404);
      expect(ExportJobList.parse((await getAs(app, "/v1/exports", supervisor)).json())).toEqual([]);
    });

    it("cancels a queued job, then removes it; deleting is idempotent (204)", async () => {
      const [queued] = await t.handle.db
        .insert(exportJobs)
        .values({ format: "csv", filters: {} })
        .returning();
      expect((await deleteAs(app, `/v1/exports/${queued!.id}`, supervisor)).statusCode).toBe(204);
      expect(
        ExportJob.parse((await getAs(app, `/v1/exports/${queued!.id}`, supervisor)).json()).status,
      ).toBe("cancelled");
      expect((await deleteAs(app, `/v1/exports/${queued!.id}`, supervisor)).statusCode).toBe(204);
      expect((await deleteAs(app, `/v1/exports/${queued!.id}`, supervisor)).statusCode).toBe(204);
      expect((await getAs(app, `/v1/exports/${queued!.id}`, supervisor)).statusCode).toBe(404);
    });

    it("deletes a finished file: its old link answers EXPORT_NOT_FOUND", async () => {
      const done = await exported({ bloc: 2 });
      await deleteAs(app, `/v1/exports/${done.id}`, supervisor);
      const file = await download(done.download!.url);
      expect([file.statusCode, file.json<{ code: string }>().code]).toEqual([
        404,
        "EXPORT_NOT_FOUND",
      ]);
    });

    it("refuses a changed signature, another job's signature and an expired link (403)", async () => {
      const done = await exported({ bloc: 3 });
      const other = await exported({ bloc: 4 });
      const url = done.download!.url;
      const sigOf = (u: string) => new URL(u, "http://x").searchParams.get("sig")!;
      const expired = signedExportPath(
        testConfig.photoSigningSecret,
        done.id,
        Math.floor(Date.now() / 1000) - 700,
      );
      for (const changed of [
        url.replace(/sig=[0-9a-f]+/, "sig=00"),
        url.replace(/sig=[0-9a-f]+/, "sig=zz"),
        url.replace(/exp=\d+/, `exp=${Math.floor(Date.now() / 1000) + 5}`),
        url.replace(sigOf(url), sigOf(other.download!.url)),
        url.replace(/\?.*$/, ""),
        expired.url,
      ]) {
        const response = await download(changed);
        expect([response.statusCode, response.json<{ code: string }>().code]).toEqual([
          403,
          "SIGNATURE_INVALID",
        ]);
      }
    });

    it("is for the Responsable only: a guard gets 403, no token 401", async () => {
      const guard = await tokenOf(guardLogin(app, "g01", "Gardien01"));
      expect(
        (await postAs(app, "/v1/exports", guard, { format: "csv", search: {} })).statusCode,
      ).toBe(403);
      expect((await getAs(app, "/v1/exports", guard)).statusCode).toBe(403);
      expect((await app.inject({ method: "GET", url: "/v1/exports" })).statusCode).toBe(401);
    });

    it("audits request, completion, download and deletion without the plate value", async () => {
      await t.handle.db.execute(sql`SET session_replication_role = replica; TRUNCATE audit_log;
        SET session_replication_role = DEFAULT`);
      const done = await exported({ plateContains: "1111111", bloc: 5 });
      await download(done.download!.url);
      await deleteAs(app, `/v1/exports/${done.id}`, supervisor);
      const rows = await t.handle.db
        .select()
        .from(auditLog)
        .where(sql`${auditLog.action} LIKE 'export.%'`)
        .orderBy(auditLog.id);
      expect(rows.map((r) => r.action)).toEqual([
        "export.requested",
        "export.completed",
        "export.downloaded",
        "export.deleted",
      ]);
      expect(rows[0]!.details).toMatchObject({
        format: "csv",
        filters: { plateContains: "(présent)", bloc: 5 },
      });
      expect(JSON.stringify(rows.map((r) => r.details))).not.toContain("1111111");
    });
  });

  describe("rows = search results (T010, SC-001)", () => {
    const matrix: [string, ExportSearch][] = [
      ["no filter", {}],
      ["plate fragment", { plateContains: "1111111" }],
      ["Arabic plate", { plateContains: "AB-حارس" }],
      ["Bloc", { bloc: 7 }],
      ["Bloc and Apartment", { bloc: 1, apartment: 1 }],
      ["present", { status: "present" }],
      ["exited", { status: "exited" }],
      ["guard", { guardId: "g02" }],
      ["entered in a period", { enteredFrom: "P-60h", enteredTo: "P-20h" }],
      ["exited since", { exitedFrom: "P-40h" }],
      ["present for more than 10 h", { presentForMoreThanHours: 10 }],
      ["offline flag", { flags: ["offline"] }],
      ["non-standard plate flag", { flags: ["nonstandard_plate"] }],
      ["nothing matches", { bloc: 11, apartment: 3 }],
    ];
    /** Relative times ("P-60h") and guard identifiers become real values. */
    const resolve = (search: ExportSearch): ExportSearch => {
      const out: Record<string, unknown> = { ...search };
      for (const [k, v] of Object.entries(out)) {
        if (typeof v === "string" && /^P-\d+h$/.test(v)) {
          out[k] = new Date(Date.now() - Number(v.slice(2, -1)) * HOUR).toISOString();
        }
      }
      if (search.guardId) out["guardId"] = search.guardId === "g02" ? g02 : g01;
      return out;
    };

    it.each(matrix)("CSV and PDF rows equal the search for: %s", async (_label, raw) => {
      const search = resolve(raw);
      const expected = (await searchAll(search)).map((v) => [v.plate, v.entry.at]);

      const csvJob = await exported(search, "csv");
      const text = (await download(csvJob.download!.url)).payload;
      const csv = csvRows(text);
      expect(csvJob.totalRows).toBe(expected.length);
      expect(csv.map((cells) => cells[0])).toEqual(expected.map(([plate]) => plate));

      await exported(search, "pdf");
      expect(pdfRows.map((r) => [r.plate, r.enteredAt.toISOString()])).toEqual(expected);
    });

    it("gives a file with only the header lines when nothing matched", async () => {
      const done = await exported({ bloc: 11, apartment: 3 });
      const lines = (await download(done.download!.url)).payload.split("\r\n");
      expect(lines.slice(1, 4)).toEqual([
        '"Filtres";"Bloc 11 ; Appartement 03"',
        "",
        '"Matricule";"Bloc";"Appartement";"Entrée";"Sortie";"Gardien entrée";"Gardien sortie";"Statut"',
      ]);
      expect(lines.slice(4).filter(Boolean)).toEqual([]);
    });

    it("holds data only: no photo link", async () => {
      const done = await exported({});
      expect((await download(done.download!.url)).payload).not.toMatch(/\/v1\/photos\//);
    });
  });

  describe.skipIf(!typstAvailable)("PDF with Typst (T003)", () => {
    it("renders a real PDF: one first page of 28 rows, then 32 per page", async () => {
      const done = await exported({}, "pdf", t.app); // 130 rows → 1 + ceil(102 / 32) = 5 pages
      const file = await download(done.download!.url, t.app);
      expect(file.statusCode).toBe(200);
      expect(file.headers["content-type"]).toBe("application/pdf");
      const text = file.rawPayload.toString("latin1");
      expect(text.startsWith("%PDF-")).toBe(true);
      expect(text.match(/\/Type\s*\/Page[^s]/g)).toHaveLength(5);
    });

    it("renders an empty search", async () => {
      const done = await exported({ bloc: 11, apartment: 3 }, "pdf", t.app);
      expect(done.status).toBe("done");
      expect((await download(done.download!.url, t.app)).rawPayload.toString("latin1")).toMatch(
        /^%PDF-/,
      );
    });
  });
});
