import { describe, expect, it, vi } from "vitest";

import { ApiError, createApiClient, NetworkError } from "../src";

const uuid = "4f6c2a7e-1b3d-4e5f-9a8b-7c6d5e4f3a2b";
const now = "2026-12-02T08:30:00Z";
const guard = { id: uuid, identifier: "g01" };
const movement = { at: now, guard, offline: false, withoutPhoto: false, hasPhoto: true };
const visit = {
  id: uuid,
  vehicleId: uuid,
  plate: "1234567.123.16",
  plateNonStandard: false,
  bloc: 5,
  apartment: 12,
  entry: movement,
  exit: null,
  closedOnReentry: false,
};
const entry = {
  idempotencyKey: uuid,
  capturedAt: now,
  capturedOffline: false,
  sentAt: now,
  plate: "1234567.123.16",
  plateNonStandardConfirmed: false,
  bloc: 5,
  apartment: 12,
  withoutPhoto: false,
  closePreviousOpenVisit: false,
};

function fakeFetch(status: number, body?: unknown) {
  return vi.fn<typeof fetch>(async () =>
    Promise.resolve(new Response(body === undefined ? null : JSON.stringify(body), { status })),
  );
}

function client(fetchImpl: typeof fetch, token = "secret-token") {
  return createApiClient({ baseUrl: "http://mock:4010", getToken: () => token, fetch: fetchImpl });
}

describe("createApiClient", () => {
  it("logs in without a bearer token and parses the session", async () => {
    const fetchImpl = fakeFetch(200, {
      token: "t",
      role: "guard",
      guard,
      expiresAt: now,
      idleTimeoutSeconds: null,
      mustChangePassword: false,
    });
    const session = await client(fetchImpl).guardLogin({
      identifier: "g01",
      password: "x",
      deviceId: uuid,
    });
    expect(session.guard?.identifier).toBe("g01");
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe("http://mock:4010/v1/auth/guard/login");
    expect(init?.method).toBe("POST");
    expect((init?.headers as Record<string, string>)["Authorization"]).toBeUndefined();
  });

  it("sends the bearer token, and X-User-Interaction only when asked", async () => {
    const fetchImpl = fakeFetch(200, { count: 0, items: [] });
    const api = client(fetchImpl);
    await api.listPresentVisits();
    await api.listPresentVisits({ userInteraction: true });
    const headers = fetchImpl.mock.calls.map(([, init]) => init?.headers as Record<string, string>);
    expect(headers[0]?.["Authorization"]).toBe("Bearer secret-token");
    expect(headers[0]?.["X-User-Interaction"]).toBeUndefined();
    expect(headers[1]?.["X-User-Interaction"]).toBe("1");
  });

  it("validates the request before sending anything", async () => {
    const fetchImpl = fakeFetch(201, visit);
    await expect(
      client(fetchImpl).registerEntry({ data: { ...entry, bloc: 12 } }),
    ).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("sends entries as multipart (data + photo) and returns the visit", async () => {
    const fetchImpl = fakeFetch(201, visit);
    const result = await client(fetchImpl).registerEntry({
      data: entry,
      photo: new Blob(["jpeg"], { type: "image/jpeg" }),
    });
    expect(result).toEqual({ status: 201, visit });
    const body = fetchImpl.mock.calls[0]![1]?.body as FormData;
    expect(JSON.parse(body.get("data") as string)).toMatchObject({ plate: "1234567.123.16" });
    expect(body.get("photo")).toBeInstanceOf(Blob);
  });

  it("returns the 202 quarantined answer of offline replays", async () => {
    const fetchImpl = fakeFetch(202, {
      status: "quarantined",
      quarantineId: uuid,
      reason: "VISIT_ALREADY_OPEN",
    });
    const result = await client(fetchImpl).registerEntry({
      data: { ...entry, capturedOffline: true },
    });
    expect(result.status).toBe(202);
  });

  it("returns an exit without entry on 201", async () => {
    const fetchImpl = fakeFetch(201, { id: uuid, plate: "AB.123.CD", at: now, guard });
    const result = await client(fetchImpl).registerExit({
      data: {
        idempotencyKey: uuid,
        capturedAt: now,
        capturedOffline: false,
        sentAt: now,
        plate: "AB 123 CD",
        plateNonStandardConfirmed: true,
        withoutPhoto: true,
        recordWithoutEntry: true,
      },
    });
    expect(result.status).toBe(201);
  });

  it("throws ApiError with the problem code, keeping extra members", async () => {
    const fetchImpl = fakeFetch(409, {
      type: "about:blank",
      title: "Visit already open",
      status: 409,
      code: "VISIT_ALREADY_OPEN",
      openVisit: visit,
    });
    const error = await client(fetchImpl)
      .registerEntry({ data: entry })
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).problem.code).toBe("VISIT_ALREADY_OPEN");
    expect((error as ApiError).problem).toHaveProperty("openVisit");
  });

  it("throws NetworkError when the server cannot be reached", async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () =>
      Promise.reject(new TypeError("fetch failed")),
    );
    await expect(client(fetchImpl).getSession()).rejects.toBeInstanceOf(NetworkError);
  });

  it("handles 204 without a body", async () => {
    await expect(client(fakeFetch(204)).logout()).resolves.toBeUndefined();
  });
});
