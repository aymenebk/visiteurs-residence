// 001:T018 — contract suite for the 4 auth endpoints. Runs against the mock and the real backend:
//   npm run test:contract -- --target=mock
//   npm run test:contract -- --target=real   (backend migrated + seeded: npm run db:seed -w backend)
// Responses are parsed by the typed client with the contract schemas, so any shape drift fails.
import { beforeEach, describe, expect, it } from "vitest";

import {
  advanceClock,
  client,
  expectProblem,
  mockOnly,
  newDeviceId,
  rawRequest,
  resetTarget,
  revokeGuard,
  unknownIdentifier,
} from "./target";

const G01 = { identifier: "g01", password: "Gardien01" };
const G02 = { identifier: "g02", password: "Gardien02" };
const GLOCKED = { identifier: "glocked", password: "Gardien03" };
const SUPERVISOR_PASSWORD = "Responsable01";

const guardLogin = (
  credentials: { identifier: string; password: string },
  deviceId = newDeviceId(),
) => client().guardLogin({ ...credentials, deviceId });
const supervisorLogin = (password: string, deviceId = newDeviceId()) =>
  client().supervisorLogin({ password, deviceId });

beforeEach(async () => {
  await resetTarget();
});

describe("POST /auth/guard/login", () => {
  it("signs a guard in and returns a guard session (US1)", async () => {
    const session = await guardLogin(G01);
    expect(session.token.length).toBeGreaterThan(20);
    expect(session.role).toBe("guard");
    expect(session.guard?.identifier).toBe("g01");
    expect(session.idleTimeoutSeconds).toBeNull();
    expect(session.mustChangePassword).toBe(false);
    expect(Date.parse(session.expiresAt)).toBeGreaterThan(Date.now());
  });

  it("answers the same INVALID_CREDENTIALS for wrong password, unknown identifier, or both (FR-002, SC-003)", async () => {
    const wrongPassword = await expectProblem(
      guardLogin({ identifier: "g01", password: "wrong" }),
      401,
      "INVALID_CREDENTIALS",
    );
    const unknownWithWrong = await expectProblem(
      guardLogin({ identifier: unknownIdentifier(), password: "wrong" }),
      401,
      "INVALID_CREDENTIALS",
    );
    const unknownWithReal = await expectProblem(
      guardLogin({ identifier: unknownIdentifier(), password: G01.password }),
      401,
      "INVALID_CREDENTIALS",
    );
    expect(unknownWithWrong.problem).toEqual(wrongPassword.problem);
    expect(unknownWithReal.problem).toEqual(wrongPassword.problem);
    await guardLogin(G01); // leaves g01 with no failures (repeatable on the real backend)
  });

  it("treats the identifier case-insensitively and ignores surrounding spaces", async () => {
    const session = await guardLogin({ identifier: "  G01 ", password: G01.password });
    expect(session.guard?.identifier).toBe("g01");
  });

  it("refuses an invalid body with 400 VALIDATION_FAILED", async () => {
    const response = await rawRequest("POST", "/auth/guard/login", {
      identifier: "g01",
      password: "x",
    });
    expect(response.status).toBe(400);
    expect(response.body["code"]).toBe("VALIDATION_FAILED");
  });

  it("locks on the 5th consecutive failure and refuses even the right password (FR-005, SC-004)", async () => {
    // g02 is seeded with 4 failures.
    const locked = await expectProblem(
      guardLogin({ identifier: "g02", password: "wrong" }),
      423,
      "ACCOUNT_TEMPORARILY_LOCKED",
    );
    expect(locked.problem.retryAfterSeconds).toBeGreaterThan(14 * 60);
    expect(locked.problem.retryAfterSeconds).toBeLessThanOrEqual(15 * 60);
    await expectProblem(guardLogin(G02), 423, "ACCOUNT_TEMPORARILY_LOCKED");
  });

  it("refuses the seeded locked account, even with its right password", async () => {
    await expectProblem(guardLogin(GLOCKED), 423, "ACCOUNT_TEMPORARILY_LOCKED");
  });

  it("locks unknown identifiers too, so lockout does not reveal which identifiers exist", async () => {
    const identifier = unknownIdentifier();
    for (let i = 1; i <= 4; i++) {
      await expectProblem(guardLogin({ identifier, password: "x" }), 401, "INVALID_CREDENTIALS");
    }
    await expectProblem(
      guardLogin({ identifier, password: "x" }),
      423,
      "ACCOUNT_TEMPORARILY_LOCKED",
    );
  });

  it("resets the failure count after a successful login (FR-006)", async () => {
    for (let i = 0; i < 3; i++) {
      await expectProblem(
        guardLogin({ identifier: "g01", password: "x" }),
        401,
        "INVALID_CREDENTIALS",
      );
    }
    await guardLogin(G01);
    for (let i = 0; i < 4; i++) {
      await expectProblem(
        guardLogin({ identifier: "g01", password: "x" }),
        401,
        "INVALID_CREDENTIALS",
      );
    }
    await guardLogin(G01); // not locked: only 4 failures since the last success
  });

  mockOnly("unlocks by itself after 15 minutes (spec 001 Q1, SC-009)", async () => {
    await expectProblem(guardLogin(GLOCKED), 423, "ACCOUNT_TEMPORARILY_LOCKED");
    await advanceClock(15 * 60);
    const session = await guardLogin(GLOCKED);
    expect(session.guard?.identifier).toBe("glocked");
  });
});

describe("POST /auth/supervisor/login", () => {
  it("signs the Responsable in with an idle timeout (US3)", async () => {
    const session = await supervisorLogin(SUPERVISOR_PASSWORD);
    expect(session.role).toBe("supervisor");
    expect(session.guard).toBeNull();
    expect(session.idleTimeoutSeconds).toBeGreaterThan(0);
  });

  it("refuses a guard's password (FR-007)", async () => {
    await expectProblem(supervisorLogin(G01.password), 401, "INVALID_CREDENTIALS");
  });

  it("throttles one source after repeated failures, never locks, and leaves other sources alone (FR-010, SC-010)", async () => {
    const deviceA = newDeviceId();
    for (let i = 0; i < 4; i++) {
      await expectProblem(supervisorLogin("wrong", deviceA), 401, "INVALID_CREDENTIALS");
    }
    const throttled = await expectProblem(
      supervisorLogin(SUPERVISOR_PASSWORD, deviceA),
      429,
      "LOGIN_THROTTLED",
    );
    expect(throttled.problem.retryAfterSeconds).toBeGreaterThanOrEqual(1);

    const raw = await rawRequest("POST", "/auth/supervisor/login", {
      password: SUPERVISOR_PASSWORD,
      deviceId: deviceA,
    });
    expect(raw.status).toBe(429);
    expect(Number(raw.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);

    const otherDevice = await supervisorLogin(SUPERVISOR_PASSWORD, newDeviceId());
    expect(otherDevice.role).toBe("supervisor");
  });

  mockOnly("accepts the right password once the wait is over", async () => {
    const device = newDeviceId();
    for (let i = 0; i < 4; i++) {
      await expectProblem(supervisorLogin("wrong", device), 401, "INVALID_CREDENTIALS");
    }
    await advanceClock(3);
    const session = await supervisorLogin(SUPERVISOR_PASSWORD, device);
    expect(session.role).toBe("supervisor");
  });
});

describe("GET /auth/session and POST /auth/logout", () => {
  it("returns the current session for a valid token", async () => {
    const login = await guardLogin(G01);
    const session = await client(login.token).getSession();
    expect(session).toEqual({
      role: login.role,
      guard: login.guard,
      expiresAt: login.expiresAt,
      idleTimeoutSeconds: login.idleTimeoutSeconds,
      mustChangePassword: login.mustChangePassword,
    });
  });

  it("answers 401 UNAUTHENTICATED without a token or with an unknown token", async () => {
    await expectProblem(client().getSession(), 401, "UNAUTHENTICATED");
    await expectProblem(client("not-a-real-token").getSession(), 401, "UNAUTHENTICATED");
  });

  it("ends the session on logout (FR-004)", async () => {
    const login = await guardLogin(G01);
    await client(login.token).logout();
    await expectProblem(client(login.token).getSession(), 401, "UNAUTHENTICATED");
  });

  mockOnly("ends an idle Responsable session: SESSION_EXPIRED (FR-008, SC-006)", async () => {
    const login = await supervisorLogin(SUPERVISOR_PASSWORD);
    await advanceClock(login.idleTimeoutSeconds! + 1);
    await expectProblem(client(login.token).getSession(), 401, "SESSION_EXPIRED");
  });

  mockOnly("counts only user-initiated requests as activity (research R-3)", async () => {
    const login = await supervisorLogin(SUPERVISOR_PASSWORD);
    const idle = login.idleTimeoutSeconds!;
    const api = client(login.token);

    await advanceClock(idle - 10);
    await api.getSession({ userInteraction: true }); // activity: the idle timer restarts here
    await advanceClock(idle - 10);
    await api.getSession(); // background refresh: allowed, but does not restart the timer
    await advanceClock(15);
    await expectProblem(api.getSession(), 401, "SESSION_EXPIRED");
  });

  mockOnly(
    "ends a guard session after its absolute lifetime: SESSION_EXPIRED (FR-016)",
    async () => {
      const login = await guardLogin(G01);
      await advanceClock((Date.parse(login.expiresAt) - Date.now()) / 1000 + 1);
      await expectProblem(client(login.token).getSession(), 401, "SESSION_EXPIRED");
    },
  );

  mockOnly(
    "ends a guard's sessions when the password changes: SESSION_REVOKED (FR-017, SC-005)",
    async () => {
      const login = await guardLogin(G01);
      await revokeGuard("g01");
      await expectProblem(client(login.token).getSession(), 401, "SESSION_REVOKED");
    },
  );
});
