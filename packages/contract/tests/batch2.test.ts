import { describe, expect, it, vi } from "vitest";

import {
  ChangeOwnPasswordRequest,
  createApiClient,
  CreateGuardRequest,
  findRoute,
  fromFastifyPath,
  isAllowed,
  isAllowedWhenRestricted,
  passwordPolicy,
  ResolveReviewItemRequest,
  routeKey,
  toFastifyPath,
  UpdateBlocRequest,
  VisitSearch,
} from "../src";

const uuid = "4f6c2a7e-1b3d-4e5f-9a8b-7c6d5e4f3a2b";

describe("path parameters: contract `{name}` and Fastify `:name` find the same row", () => {
  it("converts both ways and keys routes the same", () => {
    expect(toFastifyPath("/guards/{guardId}/password")).toBe("/guards/:guardId/password");
    expect(fromFastifyPath("/guards/:guardId/password")).toBe("/guards/{guardId}/password");
    expect(routeKey("put", "/guards/:guardId/password")).toBe("PUT /guards/{guardId}/password");
    expect(findRoute("DELETE", "/vehicles/:vehicleId")?.operationId).toBe("deleteVehicleHistory");
    expect(findRoute("GET", "/vehicles/{vehicleId}")?.operationId).toBe("getVehicleHistory");
  });

  it("checks roles on routes with parameters (no silent pass-through)", () => {
    expect(isAllowed("supervisor", "GET", "/vehicles/:vehicleId")).toBe(true);
    expect(isAllowed("guard", "GET", "/vehicles/:vehicleId")).toBe(false);
    expect(isAllowed("guard", "DELETE", "/photos/{photoId}")).toBe(false);
  });

  it("gives the photo file no bearer role at all (signed URL only)", () => {
    expect(isAllowed("supervisor", "GET", "/photos/{photoId}")).toBe(false);
    expect(findRoute("GET", "/photos/{photoId}")?.roles).toEqual(["signed-url"]);
  });

  it("keeps session, logout and password change reachable while restricted (004 Q4)", () => {
    expect(isAllowedWhenRestricted("GET", "/auth/session")).toBe(true);
    expect(isAllowedWhenRestricted("POST", "/auth/logout")).toBe(true);
    expect(isAllowedWhenRestricted("POST", "/auth/password")).toBe(true);
    expect(isAllowedWhenRestricted("POST", "/visits/entries")).toBe(false);
  });
});

describe("003 requests", () => {
  it("needs 2 characters after normalization in plateContains (Q1)", () => {
    expect(VisitSearch.safeParse({ plateContains: "AB 123" }).success).toBe(true);
    expect(VisitSearch.safeParse({ plateContains: " - " }).success).toBe(false);
    expect(VisitSearch.safeParse({ plateContains: "A" }).success).toBe(false);
  });

  it("accepts combinable filters and refuses unknown ones", () => {
    const filters = { bloc: 5, apartment: 12, status: "present", presentForMoreThanHours: 24 };
    expect(VisitSearch.safeParse(filters).success).toBe(true);
    expect(VisitSearch.safeParse({ bloc: 12 }).success).toBe(false);
    expect(VisitSearch.safeParse({ plate: "x" }).success).toBe(false);
  });

  it("limits a resolution note to 500 characters", () => {
    expect(ResolveReviewItemRequest.safeParse({ note: "x".repeat(500) }).success).toBe(true);
    expect(ResolveReviewItemRequest.safeParse({ note: "x".repeat(501) }).success).toBe(false);
  });
});

describe("004 requests", () => {
  it.each([
    ["Gardien01", true],
    ["Gardien", false], // no digit
    ["12345678", false], // no letter
    ["Gard1", false], // too short
    ["Énergie9", true], // accented letters count as letters
  ])("password %s → %s (spec 004 Q1)", (password, ok) => {
    expect(passwordPolicy.safeParse(password).success).toBe(ok);
  });

  it("checks guard identifiers (1–32 letters, digits, . _ -)", () => {
    const create = (identifier: string) =>
      CreateGuardRequest.safeParse({ identifier, initialPassword: "Initial01" }).success;
    expect(create("g.10_b-2")).toBe(true);
    expect(create("g 10")).toBe(false);
    expect(create("x".repeat(33))).toBe(false);
  });

  it("checks a Bloc update: phone after normalization, at least one field", () => {
    expect(UpdateBlocRequest.safeParse({ representativePhone: "0555 12 34 56" }).success).toBe(
      true,
    );
    expect(UpdateBlocRequest.safeParse({ representativePhone: "+213.555-123-456" }).success).toBe(
      true,
    );
    expect(UpdateBlocRequest.safeParse({ representativePhone: "12345" }).success).toBe(false);
    expect(UpdateBlocRequest.safeParse({ representativeName: null }).success).toBe(true);
    expect(UpdateBlocRequest.safeParse({}).success).toBe(false);
  });

  it("requires the new password to follow the rule when changing one's own", () => {
    const body = { currentPassword: "x", newPassword: "short" };
    expect(ChangeOwnPasswordRequest.safeParse(body).success).toBe(false);
  });
});

describe("client: path parameters, query, 304, 204", () => {
  const fetchReturning = (status: number, body?: unknown, headers: Record<string, string> = {}) =>
    vi.fn<typeof fetch>(async () =>
      Promise.resolve(
        new Response(body === undefined ? null : JSON.stringify(body), { status, headers }),
      ),
    );
  const api = (f: typeof fetch) =>
    createApiClient({ baseUrl: "http://mock", getToken: () => "t", fetch: f });

  it("fills path parameters and sends the method of the route", async () => {
    const f = fetchReturning(204);
    await api(f).resetGuardPassword(uuid, { newPassword: "Nouveau12" });
    const [url, init] = f.mock.calls[0]!;
    expect(url).toBe(`http://mock/v1/guards/${uuid}/password`);
    expect(init?.method).toBe("PUT");
  });

  it("refuses a bad path parameter before sending", async () => {
    const f = fetchReturning(204);
    await expect(api(f).deleteVisit("not-a-uuid")).rejects.toThrow();
    expect(f).not.toHaveBeenCalled();
  });

  it("builds the query string and skips missing values", async () => {
    const f = fetchReturning(200, { items: [], nextCursor: null });
    await api(f).listReviewItems({ status: "resolved" });
    expect(f.mock.calls[0]![0]).toBe("http://mock/v1/review-items?status=resolved");
  });

  it("returns the summary with its ETag, then 304 with If-None-Match", async () => {
    const summary = { version: "42", presentCount: 3, entriesToday: 9, reviewOpenCount: 1 };
    const etag = JSON.stringify("42");
    const first = await api(fetchReturning(200, summary, { etag })).getMonitoringSummary();
    expect(first).toEqual({ status: 200, summary, etag });

    const f = fetchReturning(304);
    expect(await api(f).getMonitoringSummary({ ifNoneMatch: etag })).toEqual({ status: 304 });
    const headers = f.mock.calls[0]![1]?.headers as Record<string, string>;
    expect(headers["If-None-Match"]).toBe(etag);
  });

  it("encodes the Bloc number in PATCH /blocs/{number}", async () => {
    const f = fetchReturning(200, {
      number: 5,
      representativeName: null,
      representativePhone: "0555123456",
    });
    const bloc = await api(f).updateBloc(5, { representativePhone: "0555123456" });
    expect(bloc.number).toBe(5);
    expect(f.mock.calls[0]![0]).toBe("http://mock/v1/blocs/5");
    expect(f.mock.calls[0]![1]?.method).toBe("PATCH");
  });
});
