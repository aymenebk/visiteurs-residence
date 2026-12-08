import { describe, expect, it, vi } from "vitest";

import {
  ApiError,
  createApiClient,
  CreateExportRequest,
  EXPORT_RETENTION_SECONDS,
  ExportFileQuery,
  ExportJob,
  ExportSearch,
  findRoute,
  isAllowed,
  isKnownErrorCode,
  MAX_EXPORT_JOBS_IN_PROGRESS,
  routeList,
  VisitSearch,
} from "../src";

const uuid = "4f6c2a7e-1b3d-4e5f-9a8b-7c6d5e4f3a2b";
const when = "2026-12-08T14:30:00.000Z";

const queued = {
  id: uuid,
  format: "csv",
  status: "queued",
  totalRows: null,
  doneRows: 0,
  createdAt: when,
  expiresAt: null,
  download: null,
};
const done = {
  ...queued,
  status: "done",
  totalRows: 1200,
  doneRows: 1200,
  expiresAt: "2026-12-08T15:31:00.000Z",
  download: {
    url: `/v1/export-files/${uuid}?exp=1796740000&sig=abc`,
    fileName: "passages_2026-12-08_1430.csv",
    expiresAt: "2026-12-08T14:42:00.000Z",
    bytes: 98304,
  },
};

describe("006 export request", () => {
  it("reuses 003's search without paging: an export covers every match", () => {
    const filters = { plateContains: "AB 123", bloc: 5, status: "present", flags: ["offline"] };
    expect(ExportSearch.safeParse(filters).success).toBe(true);
    expect(VisitSearch.safeParse(filters).success).toBe(true);
    expect(ExportSearch.safeParse({ cursor: "x" }).success).toBe(false);
    expect(ExportSearch.safeParse({ limit: 50 }).success).toBe(false);
  });

  it("applies the same plate rule as the search (2 characters once normalized)", () => {
    expect(ExportSearch.safeParse({ plateContains: "A" }).success).toBe(false);
    expect(ExportSearch.safeParse({ plateContains: " - " }).success).toBe(false);
  });

  it.each(["csv", "pdf"] as const)(
    "accepts %s with filters, or with none to export everything",
    (format) => {
      expect(CreateExportRequest.safeParse({ format, search: { bloc: 3 } }).success).toBe(true);
      expect(CreateExportRequest.safeParse({ format, search: {} }).success).toBe(true);
    },
  );

  it("refuses another format, a missing search and unknown fields", () => {
    expect(CreateExportRequest.safeParse({ format: "xlsx", search: {} }).success).toBe(false);
    expect(CreateExportRequest.safeParse({ search: {} }).success).toBe(false);
    expect(CreateExportRequest.safeParse({ format: "csv" }).success).toBe(false);
    expect(CreateExportRequest.safeParse({ format: "csv", search: {}, photos: true }).success).toBe(
      false,
    );
  });

  it("never asks for photos: nothing in the request or the job can carry one (spec Q2)", () => {
    expect(Object.keys(CreateExportRequest.shape).sort()).toEqual(["format", "search"]);
    expect(Object.keys(ExportJob.shape)).not.toContain("photo");
  });
});

describe("006 export job", () => {
  it("parses a queued job (no total yet, no file) and a finished one with its download", () => {
    expect(ExportJob.parse(queued)).toMatchObject({
      status: "queued",
      totalRows: null,
      download: null,
    });
    const job = ExportJob.parse(done);
    expect(job.download).toMatchObject({ fileName: "passages_2026-12-08_1430.csv", bytes: 98304 });
  });

  it("keeps the status open: an unknown status is not a parse error", () => {
    expect(ExportJob.safeParse({ ...queued, status: "paused" }).success).toBe(true);
  });

  it("carries a failure as an optional error text", () => {
    expect(ExportJob.parse({ ...queued, status: "failed", error: "Typst failed" }).error).toBe(
      "Typst failed",
    );
    expect(ExportJob.parse(queued).error).toBeUndefined();
  });

  it("refuses a malformed job", () => {
    expect(ExportJob.safeParse({ ...queued, id: "nope" }).success).toBe(false);
    expect(ExportJob.safeParse({ ...queued, doneRows: -1 }).success).toBe(false);
    expect(ExportJob.safeParse({ ...queued, format: "xlsx" }).success).toBe(false);
    expect(ExportJob.safeParse({ ...queued, download: { url: "x" } }).success).toBe(false);
  });

  it("fixes the limits both sides rely on", () => {
    expect(MAX_EXPORT_JOBS_IN_PROGRESS).toBe(3);
    expect(EXPORT_RETENTION_SECONDS).toBe(3600);
  });
});

describe("006 routes and roles", () => {
  it("serves the five endpoints, all in feature 006", () => {
    const keys = routeList.filter((r) => r.feature === "006").map((r) => `${r.method} ${r.path}`);
    expect(keys.sort()).toEqual([
      "DELETE /exports/{exportId}",
      "GET /export-files/{exportId}",
      "GET /exports",
      "GET /exports/{exportId}",
      "POST /exports",
    ]);
  });

  it("keeps the exports to the Responsable: a guard has no access", () => {
    for (const [method, path] of [
      ["POST", "/exports"],
      ["GET", "/exports"],
      ["GET", "/exports/{exportId}"],
      ["DELETE", "/exports/{exportId}"],
    ] as const) {
      expect(isAllowed("supervisor", method, path), `${method} ${path}`).toBe(true);
      expect(isAllowed("guard", method, path), `${method} ${path}`).toBe(false);
    }
  });

  it("gives the file no bearer role at all: the signature is the only credential", () => {
    expect(findRoute("GET", "/export-files/{exportId}")?.roles).toEqual(["signed-url"]);
    expect(isAllowed("supervisor", "GET", "/export-files/{exportId}")).toBe(false);
    expect(isAllowed("guard", "GET", "/export-files/{exportId}")).toBe(false);
  });

  it("answers the job with 202 and refuses a 4th with EXPORT_QUEUE_FULL", () => {
    const route = findRoute("POST", "/exports")!;
    expect(Object.keys(route.responses).map(Number).sort()).toEqual([202, 400, 409]);
    expect(isKnownErrorCode("EXPORT_QUEUE_FULL")).toBe(true);
    expect(isKnownErrorCode("EXPORT_NOT_FOUND")).toBe(true);
  });

  it("reads the signature from exp and sig, as the photo links do", () => {
    expect(ExportFileQuery.parse({ exp: "1796740000", sig: "abc" })).toEqual({
      exp: 1796740000,
      sig: "abc",
    });
    expect(ExportFileQuery.safeParse({ exp: "1796740000" }).success).toBe(false);
    expect(ExportFileQuery.safeParse({ sig: "abc" }).success).toBe(false);
  });
});

describe("client: exports", () => {
  const fetchReturning = (status: number, body?: unknown) =>
    vi.fn<typeof fetch>(async () =>
      Promise.resolve(new Response(body === undefined ? null : JSON.stringify(body), { status })),
    );
  const api = (f: typeof fetch) =>
    createApiClient({ baseUrl: "http://mock", getToken: () => "t", fetch: f });

  it("queues an export and returns the job from the 202", async () => {
    const f = fetchReturning(202, queued);
    const job = await api(f).createExport({ format: "csv", search: { bloc: 3 } });
    expect(job.status).toBe("queued");
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe("http://mock/v1/exports");
    expect(init?.method).toBe("POST");
    expect(JSON.parse(init?.body as string)).toEqual({ format: "csv", search: { bloc: 3 } });
    expect((init?.headers as Record<string, string>)["Authorization"]).toBe("Bearer t");
  });

  it("refuses an export request that breaks the contract before sending it", async () => {
    const f = fetchReturning(202, queued);
    await expect(api(f).createExport({ format: "xlsx" as "csv", search: {} })).rejects.toThrow();
    await expect(
      api(f).createExport({ format: "csv", search: { plateContains: "A" } }),
    ).rejects.toThrow();
    expect(f).not.toHaveBeenCalled();
  });

  it("lists jobs and reads one", async () => {
    const list = await api(fetchReturning(200, [queued, done])).listExports();
    expect(list.map((j) => j.status)).toEqual(["queued", "done"]);
    const f = fetchReturning(200, done);
    expect((await api(f).getExport(uuid)).download?.bytes).toBe(98304);
    expect(f.mock.calls[0]![0]).toBe(`http://mock/v1/exports/${uuid}`);
  });

  it("deletes a job (204) with the DELETE method", async () => {
    const f = fetchReturning(204);
    await api(f).deleteExport(uuid);
    expect(f.mock.calls[0]![0]).toBe(`http://mock/v1/exports/${uuid}`);
    expect(f.mock.calls[0]![1]?.method).toBe("DELETE");
  });

  it("surfaces the problem codes: queue full, not found", async () => {
    const problem = (code: string, status: number) => ({
      type: "about:blank",
      title: code,
      status,
      code,
    });
    const full = await api(fetchReturning(409, problem("EXPORT_QUEUE_FULL", 409)))
      .createExport({ format: "pdf", search: {} })
      .catch((e: unknown) => e);
    expect(full).toBeInstanceOf(ApiError);
    expect((full as ApiError).problem.code).toBe("EXPORT_QUEUE_FULL");

    const missing = await api(fetchReturning(404, problem("EXPORT_NOT_FOUND", 404)))
      .getExport(uuid)
      .catch((e: unknown) => e);
    expect((missing as ApiError).status).toBe(404);
    expect((missing as ApiError).problem.code).toBe("EXPORT_NOT_FOUND");
  });
});
