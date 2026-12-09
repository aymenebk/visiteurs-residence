// 006:T007 — contract suite for the 5 export endpoints; runs against the real backend too (T012).
//   npm run test:contract -- --target=mock
//   npm run test:contract -- --target=real
// On the mock, jobs advance with its clock (`advanceClock`); on the backend the worker runs them at
// once and the suite polls. What needs the clock (progress mid-job, queue full, 1-hour purge, link
// expiry) is mock-only: the backend covers it in backend/tests/integration/export*.test.ts.
import { randomUUID } from "node:crypto";

import { beforeEach, describe, expect, it } from "vitest";

import type { ExportJob } from "../../src";
import {
  advanceClock,
  baseUrl,
  client,
  expectProblem,
  mockOnly,
  newDeviceId,
  resetTarget,
  target,
} from "./target";

const supervisorToken = async () =>
  (await client().supervisorLogin({ password: "Responsable01", deviceId: newDeviceId() })).token;
const guardToken = async () =>
  (await client().guardLogin({ identifier: "g01", password: "Gardien01", deviceId: newDeviceId() }))
    .token;

/** The download link is relative to the server root; no bearer token is sent. */
const download = (job: ExportJob, change?: (url: string) => string) => {
  const url = job.download!.url;
  return fetch(`${baseUrl}${change ? change(url) : url}`);
};

async function finished(token: string, job: ExportJob): Promise<ExportJob> {
  if (target === "mock") {
    await advanceClock(4);
    return client(token).getExport(job.id);
  }
  for (let attempt = 0; attempt < 150; attempt += 1) {
    const current = await client(token).getExport(job.id);
    if (current.status !== "queued" && current.status !== "running") return current;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`export ${job.id} did not finish within 30 s`);
}

beforeEach(async () => {
  await resetTarget();
});

describe("roles", () => {
  it("refuses a guard on the job routes (FORBIDDEN_ROLE) and no token (UNAUTHENTICATED)", async () => {
    const guard = client(await guardToken());
    await expectProblem(guard.createExport({ format: "csv", search: {} }), 403, "FORBIDDEN_ROLE");
    await expectProblem(guard.listExports(), 403, "FORBIDDEN_ROLE");
    await expectProblem(guard.getExport(randomUUID()), 403, "FORBIDDEN_ROLE");
    await expectProblem(guard.deleteExport(randomUUID()), 403, "FORBIDDEN_ROLE");
    await expectProblem(client().listExports(), 401, "UNAUTHENTICATED");
  });
});

describe("POST /exports, GET /exports/{exportId}", () => {
  it("queues a job (202), shows its progress, then the download link when done (US1)", async () => {
    const token = await supervisorToken();
    const supervisor = client(token);
    const created = await supervisor.createExport({ format: "csv", search: { status: "exited" } });
    expect(created).toMatchObject({ format: "csv", status: "queued", doneRows: 0, download: null });
    expect(created.totalRows).toBeNull();

    if (target === "mock") {
      // Progress mid-job needs the mock's clock; the backend finishes a small export at once.
      await advanceClock(1.5);
      const running = await supervisor.getExport(created.id);
      expect(running.status).toBe("running");
      expect(running.totalRows).toBeGreaterThan(0);
      expect(running.doneRows).toBeGreaterThan(0);
      expect(running.doneRows).toBeLessThan(running.totalRows!);
      expect(running.download).toBeNull();
    }

    const done = await finished(token, created);
    expect(done).toMatchObject({ status: "done", doneRows: done.totalRows });
    expect(done.download?.fileName).toMatch(/^passages_\d{4}-\d{2}-\d{2}_\d{4}\.csv$/);
    expect(done.expiresAt).not.toBeNull();
  });

  it("lists recent jobs, newest first", async () => {
    const supervisor = client(await supervisorToken());
    const first = await supervisor.createExport({ format: "csv", search: {} });
    const second = await supervisor.createExport({ format: "pdf", search: {} });
    // The real backend keeps the other suites' jobs for an hour: look at the newest two.
    const ids = (await supervisor.listExports()).map((j) => j.id);
    expect(ids.slice(0, 2)).toEqual([second.id, first.id]);
  });

  mockOnly(
    "refuses a 4th job in progress with EXPORT_QUEUE_FULL (409), then accepts one after a job ends",
    async () => {
      const token = await supervisorToken();
      const supervisor = client(token);
      for (let i = 0; i < 3; i += 1) await supervisor.createExport({ format: "csv", search: {} });
      await expectProblem(
        supervisor.createExport({ format: "pdf", search: {} }),
        409,
        "EXPORT_QUEUE_FULL",
      );
      await advanceClock(4);
      await supervisor.createExport({ format: "pdf", search: {} });
    },
  );

  it("answers SEARCH_INVALID for a bad search and VALIDATION_FAILED for a bad format", async () => {
    const token = await supervisorToken();
    const post = async (body: unknown) => {
      const response = await fetch(`${baseUrl}/v1/exports`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify(body),
      });
      return { status: response.status, code: ((await response.json()) as { code: string }).code };
    };
    expect(await post({ format: "csv", search: { plateContains: "A" } })).toEqual({
      status: 400,
      code: "SEARCH_INVALID",
    });
    expect(await post({ format: "xlsx", search: {} })).toEqual({
      status: 400,
      code: "VALIDATION_FAILED",
    });
  });

  it("answers EXPORT_NOT_FOUND for an unknown job", async () => {
    await expectProblem(
      client(await supervisorToken()).getExport(randomUUID()),
      404,
      "EXPORT_NOT_FOUND",
    );
  });
});

describe("DELETE /exports/{exportId}", () => {
  mockOnly("cancels a running job (« annulé »), and deleting is idempotent", async () => {
    const supervisor = client(await supervisorToken());
    const job = await supervisor.createExport({ format: "csv", search: {} });
    await advanceClock(1);
    await supervisor.deleteExport(job.id);
    expect((await supervisor.getExport(job.id)).status).toBe("cancelled");
    await supervisor.deleteExport(job.id); // a cancelled job is removed by the second call
    await supervisor.deleteExport(job.id); // already gone: still 204
    await expectProblem(supervisor.getExport(job.id), 404, "EXPORT_NOT_FOUND");
  });

  it("deletes a finished file: the job and its old link answer EXPORT_NOT_FOUND", async () => {
    const token = await supervisorToken();
    const supervisor = client(token);
    const created = await supervisor.createExport({ format: "csv", search: {} });
    const done = await finished(token, created);
    await supervisor.deleteExport(created.id);
    await expectProblem(supervisor.getExport(created.id), 404, "EXPORT_NOT_FOUND");
    const response = await download(done);
    expect(response.status).toBe(404);
    expect(((await response.json()) as { code: string }).code).toBe("EXPORT_NOT_FOUND");
  });

  mockOnly("purges a finished job one hour later", async () => {
    const token = await supervisorToken();
    const supervisor = client(token);
    const created = await supervisor.createExport({ format: "csv", search: {} });
    await finished(token, created);
    await advanceClock(3600);
    // The mock's idle timeout (60 s) ended the first session: sign in again.
    const again = client(await supervisorToken());
    await expectProblem(again.getExport(created.id), 404, "EXPORT_NOT_FOUND");
    expect(await again.listExports()).toEqual([]);
  });
});

describe("GET /export-files/{exportId} (signed link)", () => {
  it("serves the CSV for the rows of the search: BOM, ';', CRLF, quoted, with the French header", async () => {
    const token = await supervisorToken();
    const supervisor = client(token);
    const created = await supervisor.createExport({
      format: "csv",
      search: { plateContains: "1234567" },
    });
    const done = await finished(token, created);
    const response = await download(done);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/csv");
    expect(response.headers.get("content-disposition")).toContain(done.download!.fileName);

    const bytes = new Uint8Array(await response.arrayBuffer());
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const text = new TextDecoder("utf-8").decode(bytes.slice(3));
    const lines = text.split("\r\n");
    expect(lines[0]).toMatch(/^"Export du";"\d{4}-\d{2}-\d{2} \d{2}:\d{2}"$/);
    expect(lines[1]).toBe('"Filtres";"plaque contient 1234567"');
    expect(lines[2]).toBe("");
    expect(lines[3]).toBe(
      '"Matricule";"Bloc";"Appartement";"Entrée";"Sortie";"Gardien entrée";"Gardien sortie";"Statut"',
    );
    // every export row is a visit of the search, nothing else (SC-001)
    const rows = lines.slice(4).filter((l) => l !== "");
    expect(rows).toHaveLength(done.totalRows!);
    for (const row of rows) expect(row).toContain('"1234567.123.16"');
  });

  it("serves a PDF with the same job", async () => {
    const token = await supervisorToken();
    const created = await client(token).createExport({ format: "pdf", search: {} });
    const done = await finished(token, created);
    const response = await download(done);
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("application/pdf");
    expect(response.headers.get("content-disposition")).toContain(".pdf");
    const text = Buffer.from(await response.arrayBuffer()).toString("latin1");
    expect(text.startsWith("%PDF-")).toBe(true);
    // The mock serves a 3-page fixture; the backend's page count depends on the data.
    if (target === "mock") expect(text).toContain("/Count 3");
  });

  it("answers SIGNATURE_INVALID (403) for a changed signature or an expired link", async () => {
    const token = await supervisorToken();
    const created = await client(token).createExport({ format: "csv", search: {} });
    const done = await finished(token, created);
    for (const change of [
      (u: string) => u.replace(/sig=[0-9a-f]+/, "sig=00"),
      (u: string) => u.replace(/exp=\d+/, `exp=${Math.floor(Date.now() / 1000) + 5}`),
    ]) {
      const response = await download(done, change);
      expect(response.status).toBe(403);
      expect(((await response.json()) as { code: string }).code).toBe("SIGNATURE_INVALID");
    }
    if (target === "mock") {
      await advanceClock(11 * 60); // the link lasts 10 minutes
      const expired = await download(done);
      expect(expired.status).toBe(403);
    }
  });

  it("holds data only: no photo link in the file", async () => {
    const token = await supervisorToken();
    const created = await client(token).createExport({ format: "csv", search: {} });
    const text = await (await download(await finished(token, created))).text();
    expect(text).not.toMatch(/\/v1\/photos\//);
  });
});
