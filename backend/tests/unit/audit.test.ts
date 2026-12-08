import { describe, expect, it } from "vitest";

import { buildAuditRow } from "../../src/audit/audit.js";

const GUARD_ID = "7d3f0c2e-9a51-4c38-9a0e-2f6b1d4e8a10";

// 001:T006 — research R-9: who, what, when; never passwords or tokens (FR-015).
describe("buildAuditRow", () => {
  it("maps an event to an audit_log row", () => {
    const row = buildAuditRow({
      actorRole: "guard",
      actorGuardId: GUARD_ID,
      action: "auth.login",
      outcome: "success",
      sourceIp: "10.0.0.5",
      deviceId: "device-1",
      details: { sessionId: "s-1" },
    });
    expect(row).toEqual({
      actorRole: "guard",
      actorGuardId: GUARD_ID,
      attemptedIdentifier: null,
      action: "auth.login",
      outcome: "success",
      sourceIp: "10.0.0.5",
      deviceId: "device-1",
      details: { sessionId: "s-1" },
    });
  });

  it("keeps the attempted identifier of a failed guard login", () => {
    const row = buildAuditRow({
      actorRole: "anonymous",
      attemptedIdentifier: "g02",
      action: "auth.login",
      outcome: "failure",
    });
    expect(row.attemptedIdentifier).toBe("g02");
    expect(row.actorGuardId).toBeNull();
  });

  it("requires the guard id when the actor is a guard", () => {
    expect(() =>
      buildAuditRow({ actorRole: "guard", action: "auth.logout", outcome: "success" }),
    ).toThrow(/actorGuardId/);
  });

  it.each([
    ["password", { password: "Gardien01" }],
    ["newPassword", { newPassword: "x" }],
    ["token", { token: "abc" }],
    ["tokenHash", { tokenHash: "abc" }],
    ["authorization", { authorization: "Bearer abc" }],
    ["nested secret", { request: { headers: { Authorization: "Bearer abc" } } }],
    ["inside an array", { items: [{ password: "x" }] }],
    ["plate (002 D-5)", { plate: "1234567.123.16" }],
    ["representativePhone (004)", { representativePhone: "0555123456" }],
    ["phone", { bloc: 7, phone: "0555123456" }],
    ["initialPassword (004)", { initialPassword: "Initial01" }],
  ])("refuses details containing %s", (_label, details) => {
    expect(() =>
      buildAuditRow({ actorRole: "anonymous", action: "auth.login", outcome: "failure", details }),
    ).toThrow(/must not be logged/);
  });

  it("accepts ids and reasons in details", () => {
    const row = buildAuditRow({
      actorRole: "supervisor",
      action: "auth.session_end",
      outcome: "success",
      details: { sessionId: "s-1", endReason: "idle_timeout" },
    });
    expect(row.details).toEqual({ sessionId: "s-1", endReason: "idle_timeout" });
  });
});
