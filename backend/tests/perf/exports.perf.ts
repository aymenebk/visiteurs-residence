import { ExportJob, type ExportSearch } from "@visiteurs/contract";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { generateDataset } from "../../scripts/generate-dataset.js";
import { openTestApp, supervisorLogin, tokenOf, type TestApp } from "../helpers/app.js";
import { hasTestDatabase } from "../helpers/db.js";
import { getAs, postAs } from "../helpers/monitoring.js";

// 006:T011 — SC-002: an export of up to 1 000 visits is ready in under 10 s in 95 % of tests,
// measured from the request to the file being ready; and the largest expected export (75 000 visits,
// about a year at 206 visits a day) completes in both formats. Needs the Typst CLI (TYPST_BIN).
// `npm run perf:exports -w backend`
const LIMIT_MS = 10_000;
const RUNS = 5;

describe.skipIf(!hasTestDatabase)("export performance (SC-002)", () => {
  let t: TestApp;
  let supervisor: string;
  /** enteredFrom that selects the newest ~1 000 visits. */
  let lastThousandFrom: string;

  /** Request → done, through the routes and the worker. */
  async function timedExport(format: "csv" | "pdf", search: ExportSearch) {
    const started = performance.now();
    const response = await postAs(t.app, "/v1/exports", supervisor, { format, search });
    expect(response.statusCode, response.body.slice(0, 200)).toBe(202);
    const { id } = ExportJob.parse(response.json());
    await t.app.exportWorker.wake();
    const job = ExportJob.parse((await getAs(t.app, `/v1/exports/${id}`, supervisor)).json());
    const elapsed = performance.now() - started;
    expect(job.status, job.error ?? "").toBe("done");
    // Delete at once: at most 3 jobs may wait, and the files are large.
    await t.app.inject({
      method: "DELETE",
      url: `/v1/exports/${id}`,
      headers: { authorization: `Bearer ${supervisor}` },
    });
    return { elapsed, job };
  }

  beforeAll(async () => {
    t = await openTestApp();
    await t.handle.db.execute(sql`TRUNCATE export_jobs, review_items, quarantined_items,
      idempotency_records, calls, exit_without_entry_events, visits, photos, vehicles CASCADE`);
    supervisor = await tokenOf(supervisorLogin(t.app, "Responsable01"));
    const summary = await generateDataset(t.handle.db, {
      visitsPerDay: Number(process.env["PERF_VISITS_PER_DAY"] ?? 206),
    });
    console.log("Dataset:", summary);
    const [row] = (
      await t.handle.db.execute<{ at: string }>(
        sql`SELECT to_char(entered_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') AS at
            FROM visits ORDER BY entered_at DESC OFFSET 999 LIMIT 1`,
      )
    ).rows;
    lastThousandFrom = row!.at;
  });
  afterAll(async () => {
    await t.close();
  });

  for (const format of ["csv", "pdf"] as const) {
    it(`a ${format.toUpperCase()} of 1 000 visits is ready in under 10 s (95 %)`, async () => {
      const samples: number[] = [];
      for (let run = 0; run < RUNS; run++) {
        const { elapsed, job } = await timedExport(format, { enteredFrom: lastThousandFrom });
        expect(job.totalRows).toBeGreaterThanOrEqual(1000);
        expect(job.totalRows).toBeLessThan(1010);
        samples.push(elapsed);
      }
      samples.sort((a, b) => a - b);
      console.log(`${format} 1 000 visits (ms):`, samples.map(Math.round));
      // 5 runs: the 95th percentile is the slowest one.
      expect(samples.at(-1)!).toBeLessThan(LIMIT_MS);
    });
  }

  for (const format of ["csv", "pdf"] as const) {
    it(`a ${format.toUpperCase()} of every visit (~75 000) completes`, async () => {
      const { elapsed, job } = await timedExport(format, {});
      console.log(
        `${format} all visits: ${job.totalRows} rows, ${job.download!.bytes} bytes, ${Math.round(elapsed)} ms`,
      );
      expect(job.totalRows).toBeGreaterThan(70_000);
      expect(job.doneRows).toBe(job.totalRows);
    });
  }
});
