import { describe, expect, it } from "vitest";

import {
  CallRequest,
  EntryRequest,
  ExitRequest,
  GuardLoginRequest,
  isAllowed,
  LoginResponse,
  Problem,
  SupervisorLoginRequest,
  VehicleLookupRequest,
} from "../src";

const uuid = "4f6c2a7e-1b3d-4e5f-9a8b-7c6d5e4f3a2b";
const now = "2026-12-02T08:30:00Z";
const timing = { idempotencyKey: uuid, capturedAt: now, capturedOffline: false, sentAt: now };
const entry = {
  ...timing,
  plate: "1234567.123.16",
  plateNonStandardConfirmed: false,
  bloc: 5,
  apartment: 12,
  withoutPhoto: false,
  closePreviousOpenVisit: false,
};

describe("001 requests", () => {
  it("guard login needs identifier, password and a UUID deviceId, nothing else", () => {
    expect(
      GuardLoginRequest.safeParse({ identifier: "g01", password: "x", deviceId: uuid }).success,
    ).toBe(true);
    expect(
      GuardLoginRequest.safeParse({ identifier: "", password: "x", deviceId: uuid }).success,
    ).toBe(false);
    expect(
      GuardLoginRequest.safeParse({ identifier: "g01", password: "x", deviceId: "dev" }).success,
    ).toBe(false);
    expect(
      GuardLoginRequest.safeParse({
        identifier: "g01",
        password: "x",
        deviceId: uuid,
        role: "supervisor",
      }).success,
    ).toBe(false);
  });

  it("supervisor login has no identifier", () => {
    expect(SupervisorLoginRequest.safeParse({ password: "x", deviceId: uuid }).success).toBe(true);
    expect(
      SupervisorLoginRequest.safeParse({ identifier: "a", password: "x", deviceId: uuid }).success,
    ).toBe(false);
  });
});

describe("001 responses are forward-compatible (open enums, extra fields kept or ignored)", () => {
  it("accepts an unknown error code and keeps extra members", () => {
    const problem = Problem.parse({
      type: "about:blank",
      title: "x",
      status: 409,
      code: "FUTURE_CODE",
      openVisit: {},
    });
    expect(problem.code).toBe("FUTURE_CODE");
    expect(problem).toHaveProperty("openVisit");
  });

  it("parses a login response", () => {
    const response = LoginResponse.parse({
      token: "t",
      role: "guard",
      guard: { id: uuid, identifier: "g01" },
      expiresAt: now,
      idleTimeoutSeconds: null,
      mustChangePassword: false,
      addedLater: true,
    });
    expect(response.role).toBe("guard");
  });
});

describe("002 requests", () => {
  it("accepts a valid entry, with or without madeByGuardId", () => {
    expect(EntryRequest.safeParse(entry).success).toBe(true);
    expect(EntryRequest.safeParse({ ...entry, madeByGuardId: uuid }).success).toBe(true);
  });

  it.each([
    ["Bloc 12", { bloc: 12 }],
    ["Bloc 0", { bloc: 0 }],
    ["Apartment 43", { apartment: 43 }],
    ["missing capturedAt", { capturedAt: undefined }],
    ["unknown field", { photoUrl: "x" }],
    ["plate of spaces (OPEN-8)", { plate: "   " }],
    ["plate of 33 characters (OPEN-9)", { plate: "1".repeat(33) }],
  ])("refuses an entry with %s", (_label, change) => {
    expect(EntryRequest.safeParse({ ...entry, ...change }).success).toBe(false);
  });

  it("exit, lookup and call requests carry the agreed fields", () => {
    expect(
      ExitRequest.safeParse({
        ...timing,
        plate: "AB 123 CD",
        plateNonStandardConfirmed: true,
        withoutPhoto: true,
        recordWithoutEntry: false,
      }).success,
    ).toBe(true);
    expect(VehicleLookupRequest.safeParse({ plate: "1234567.123.16" }).success).toBe(true);
    expect(CallRequest.safeParse({ ...timing, bloc: 5 }).success).toBe(true);
    expect(CallRequest.safeParse({ ...timing, bloc: 5, reason: "x".repeat(201) }).success).toBe(
      false,
    );
  });
});

describe("permissions (deny by default)", () => {
  it("lets anyone use the login routes and only guards register entries", () => {
    expect(isAllowed("anonymous", "POST", "/auth/guard/login")).toBe(true);
    expect(isAllowed("guard", "POST", "/visits/entries")).toBe(true);
    expect(isAllowed("supervisor", "POST", "/visits/entries")).toBe(false);
    expect(isAllowed("anonymous", "GET", "/auth/session")).toBe(false);
    expect(isAllowed("supervisor", "GET", "/not/a/route")).toBe(false);
  });
});
