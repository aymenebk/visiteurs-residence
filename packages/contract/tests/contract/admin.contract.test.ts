// 004:T008 — contract suite for the 8 account-admin endpoints and the restricted-session behaviour.
//   npm run test:contract -- --target=mock
//   npm run test:contract -- --target=real   (backend migrated + seeded)
// Tests that rely on the mock's scenario accounts (gnew, g09, 9 active guards) or on its control
// routes are mock-only; the backend covers them in its integration tests (004:T011–T016).
import { randomUUID } from "node:crypto";

import { beforeEach, describe, expect, it } from "vitest";

import {
  advanceClock,
  baseUrl,
  client,
  expectProblem,
  mockOnly,
  newDeviceId,
  rawRequest,
  resetTarget,
  target,
} from "./target";

const GOOD = "Nouveau01";

const supervisorToken = async () =>
  (await client().supervisorLogin({ password: "Responsable01", deviceId: newDeviceId() })).token;
const guardToken = async (identifier: string, password: string) =>
  (await client().guardLogin({ identifier, password, deviceId: newDeviceId() })).token;

/** Creates a guard with a unique identifier and returns it with the supervisor client. */
async function createTemporaryGuard(token: string, password = "Initial01") {
  const identifier = `t${randomUUID().slice(0, 8)}`;
  const guard = await client(token).createGuard({ identifier, initialPassword: password });
  return { guard, identifier, password };
}

/** The typed client validates requests with the contract schemas, so weak passwords never leave
 *  the app; the server-side answer (PASSWORD_POLICY) is checked with a raw request. */
async function rawAuthed(token: string, method: string, path: string, body: unknown) {
  const response = await fetch(`${baseUrl}/v1${path}`, {
    method,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: (text ? JSON.parse(text) : {}) as { code?: string } };
}

/**
 * The backend does not serve these routes yet (004:T011–T017, 003:T010–T016): the suite runs on
 * the mock only. Remove this line, and the `suite` alias, when the backend implements them.
 */
const suite = target === "real" ? describe.skip : describe;

beforeEach(async () => {
  await resetTarget();
});

suite("roles", () => {
  it("refuses every admin route to a guard (FORBIDDEN_ROLE) and without a token", async () => {
    const guard = client(await guardToken("g01", "Gardien01"));
    await expectProblem(guard.listGuards(), 403, "FORBIDDEN_ROLE");
    await expectProblem(
      guard.createGuard({ identifier: "x1", initialPassword: GOOD }),
      403,
      "FORBIDDEN_ROLE",
    );
    await expectProblem(guard.updateBloc(1, { representativeName: "X" }), 403, "FORBIDDEN_ROLE");
    await expectProblem(client().listGuards(), 401, "UNAUTHENTICATED");
  });
});

suite("GET /guards", () => {
  it("lists the accounts with the active count, the limit and the lock state", async () => {
    const supervisor = client(await supervisorToken());
    const list = await supervisor.listGuards();
    expect(list.activeLimit).toBe(10);
    expect(list.activeCount).toBe(list.items.filter((g) => g.active).length);
    const g01 = list.items.find((g) => g.identifier === "g01");
    expect(g01).toMatchObject({ active: true, mustChangePassword: false });
    expect(g01?.lock.locked).toBe(false);
  });

  mockOnly(
    "shows the scenario accounts: g08/g09 inactive, gnew must change, glocked locked",
    async () => {
      const list = await client(await supervisorToken()).listGuards();
      const byId = Object.fromEntries(list.items.map((g) => [g.identifier, g]));
      expect(byId["g08"]).toMatchObject({ active: false });
      expect(byId["g09"]).toMatchObject({ active: false });
      expect(byId["g09"]?.deactivatedAt).not.toBeNull();
      expect(byId["gnew"]).toMatchObject({ active: true, mustChangePassword: true });
      expect(byId["glocked"]?.lock.locked).toBe(true);
      expect(byId["glocked"]?.lock.lockedUntil).not.toBeNull();
      expect(list.activeCount).toBe(9);
    },
  );
});

suite("POST /guards", () => {
  it("creates an active guard that must change the initial password (US5)", async () => {
    const token = await supervisorToken();
    const { guard, identifier } = await createTemporaryGuard(token);
    expect(guard).toMatchObject({ identifier, active: true, mustChangePassword: true });
    await client(token).deactivateGuard(guard.id);
  });

  it("answers PASSWORD_POLICY for a weak initial password, VALIDATION_FAILED for a bad identifier", async () => {
    const supervisor = client(await supervisorToken());
    const token = await supervisorToken();
    const weak = await rawAuthed(token, "POST", "/guards", {
      identifier: "weak1",
      initialPassword: "short",
    });
    expect([weak.status, weak.body.code]).toEqual([400, "PASSWORD_POLICY"]);
    const bad = await rawAuthed(token, "POST", "/guards", {
      identifier: "bad id!",
      initialPassword: GOOD,
    });
    expect([bad.status, bad.body.code]).toEqual([400, "VALIDATION_FAILED"]);
    void supervisor;
  });

  it("answers IDENTIFIER_TAKEN, whatever the case", async () => {
    const supervisor = client(await supervisorToken());
    await expectProblem(
      supervisor.createGuard({ identifier: "G01", initialPassword: GOOD }),
      409,
      "IDENTIFIER_TAKEN",
    );
  });

  mockOnly(
    "answers ACTIVE_GUARD_LIMIT at 10 active guards, then accepts one again after a deactivation",
    async () => {
      const supervisor = client(await supervisorToken());
      const first = await createTemporaryGuard(await supervisorToken()); // 9 → 10 active
      await expectProblem(
        supervisor.createGuard({ identifier: "overflow", initialPassword: GOOD }),
        409,
        "ACTIVE_GUARD_LIMIT",
      );
      await supervisor.deactivateGuard(first.guard.id);
      await createTemporaryGuard(await supervisorToken());
    },
  );
});

suite("PUT /guards/{id}/password", () => {
  mockOnly(
    "sets a new password the guard must change, ends sessions, clears the lock (SC-001)",
    async () => {
      const supervisor = client(await supervisorToken());
      const oldToken = await guardToken("g02", "Gardien02");
      const list = await supervisor.listGuards();
      const g02 = list.items.find((g) => g.identifier === "g02")!;
      await supervisor.resetGuardPassword(g02.id, { newPassword: GOOD });

      await expectProblem(client(oldToken).getSession(), 401, "SESSION_REVOKED");
      await expectProblem(
        client().guardLogin({ identifier: "g02", password: "Gardien02", deviceId: newDeviceId() }),
        401,
        "INVALID_CREDENTIALS",
      );
      const session = await client().guardLogin({
        identifier: "g02",
        password: GOOD,
        deviceId: newDeviceId(),
      });
      expect(session.mustChangePassword).toBe(true);
    },
  );

  it("answers PASSWORD_POLICY and GUARD_NOT_FOUND", async () => {
    const supervisor = client(await supervisorToken());
    const g01 = (await supervisor.listGuards()).items.find((g) => g.identifier === "g01")!;
    const weak = await rawAuthed(await supervisorToken(), "PUT", `/guards/${g01.id}/password`, {
      newPassword: "12345678",
    });
    expect([weak.status, weak.body.code]).toEqual([400, "PASSWORD_POLICY"]);
    await expectProblem(
      supervisor.resetGuardPassword(randomUUID(), { newPassword: GOOD }),
      404,
      "GUARD_NOT_FOUND",
    );
  });
});

suite("deactivate, reactivate, unlock", () => {
  it("deactivates (idempotent), refuses the guard's sign-in, then reactivates", async () => {
    const supervisor = client(await supervisorToken());
    const { guard, identifier, password } = await createTemporaryGuard(await supervisorToken());
    await supervisor.deactivateGuard(guard.id);
    await supervisor.deactivateGuard(guard.id);
    await expectProblem(
      client().guardLogin({ identifier, password, deviceId: newDeviceId() }),
      401,
      "INVALID_CREDENTIALS",
    );
    await supervisor.reactivateGuard(guard.id);
    await supervisor.reactivateGuard(guard.id);
    await client().guardLogin({ identifier, password, deviceId: newDeviceId() });
    await supervisor.deactivateGuard(guard.id);
  });

  mockOnly("ends the open sessions of a deactivated guard (SESSION_REVOKED)", async () => {
    const supervisor = client(await supervisorToken());
    const token = await guardToken("g01", "Gardien01");
    const g01 = (await supervisor.listGuards()).items.find((g) => g.identifier === "g01")!;
    await supervisor.deactivateGuard(g01.id);
    await expectProblem(client(token).getSession(), 401, "SESSION_REVOKED");
  });

  mockOnly("refuses a reactivation over the limit (ACTIVE_GUARD_LIMIT)", async () => {
    const supervisor = client(await supervisorToken());
    await createTemporaryGuard(await supervisorToken()); // 10 active
    const g09 = (await supervisor.listGuards()).items.find((g) => g.identifier === "g09")!;
    await expectProblem(supervisor.reactivateGuard(g09.id), 409, "ACTIVE_GUARD_LIMIT");
  });

  mockOnly("unlocks a locked guard before the 15 minutes are over (idempotent)", async () => {
    const supervisor = client(await supervisorToken());
    const locked = (await supervisor.listGuards()).items.find((g) => g.identifier === "glocked")!;
    expect(locked.lock.locked).toBe(true);
    await supervisor.unlockGuard(locked.id);
    await supervisor.unlockGuard(locked.id);
    const after = (await supervisor.listGuards()).items.find((g) => g.identifier === "glocked")!;
    expect(after.lock).toEqual({ locked: false, lockedUntil: null, failedCount: 0 });
  });

  mockOnly("lets a lock expire by itself after 15 minutes", async () => {
    await advanceClock(15 * 60 + 1);
    const locked = (await client(await supervisorToken()).listGuards()).items.find(
      (g) => g.identifier === "glocked",
    )!;
    expect(locked.lock.locked).toBe(false);
  });

  it("answers GUARD_NOT_FOUND on each action", async () => {
    const supervisor = client(await supervisorToken());
    const id = randomUUID();
    await expectProblem(supervisor.deactivateGuard(id), 404, "GUARD_NOT_FOUND");
    await expectProblem(supervisor.reactivateGuard(id), 404, "GUARD_NOT_FOUND");
    await expectProblem(supervisor.unlockGuard(id), 404, "GUARD_NOT_FOUND");
  });
});

suite("PATCH /blocs/{number}", () => {
  it("changes the representative, normalizes the phone and is seen by GET /blocs", async () => {
    const supervisor = client(await supervisorToken());
    const bloc = await supervisor.updateBloc(3, {
      representativeName: "Représentant Bloc 03",
      representativePhone: "0550 12 34-56",
    });
    expect(bloc).toEqual({
      number: 3,
      representativeName: "Représentant Bloc 03",
      representativePhone: "0550123456",
    });
    const seen = (await client(await guardToken("g01", "Gardien01")).listBlocs()).find(
      (b) => b.number === 3,
    );
    expect(seen?.representativePhone).toBe("0550123456");
    // a partial update keeps the other field; null clears one
    const cleared = await supervisor.updateBloc(3, { representativePhone: null });
    expect(cleared).toMatchObject({
      representativeName: "Représentant Bloc 03",
      representativePhone: null,
    });
  });

  it("answers PHONE_INVALID and VALIDATION_FAILED", async () => {
    const supervisor = client(await supervisorToken());
    void supervisor;
    const token = await supervisorToken();
    const phone = await rawAuthed(token, "PATCH", "/blocs/3", { representativePhone: "abc" });
    expect([phone.status, phone.body.code]).toEqual([400, "PHONE_INVALID"]);
    const empty = await rawAuthed(token, "PATCH", "/blocs/3", {});
    expect([empty.status, empty.body.code]).toEqual([400, "VALIDATION_FAILED"]);
  });

  mockOnly("shows Bloc 07 without representative", async () => {
    const blocs = await client(await supervisorToken()).listBlocs();
    expect(blocs.find((b) => b.number === 7)).toEqual({
      number: 7,
      representativeName: null,
      representativePhone: null,
    });
  });
});

suite("POST /auth/password", () => {
  it("changes the supervisor's own password; the other sessions end, this one stays (US4)", async () => {
    const first = await supervisorToken();
    const second = await supervisorToken();
    await client(second).changeOwnPassword({ currentPassword: "Responsable01", newPassword: GOOD });
    await client(second).getSession();
    await expectProblem(client(first).getSession(), 401, "SESSION_REVOKED");
    // restore for the next tests (the real backend keeps the change)
    await client(second).changeOwnPassword({ currentPassword: GOOD, newPassword: "Responsable01" });
  });

  it("answers CURRENT_PASSWORD_WRONG, PASSWORD_UNCHANGED and PASSWORD_POLICY with a 400", async () => {
    const supervisor = client(await supervisorToken());
    await expectProblem(
      supervisor.changeOwnPassword({ currentPassword: "wrong", newPassword: GOOD }),
      400,
      "CURRENT_PASSWORD_WRONG",
    );
    await expectProblem(
      supervisor.changeOwnPassword({
        currentPassword: "Responsable01",
        newPassword: "Responsable01",
      }),
      400,
      "PASSWORD_UNCHANGED",
    );
    const weak = await rawAuthed(await supervisorToken(), "POST", "/auth/password", {
      currentPassword: "Responsable01",
      newPassword: "abc",
    });
    expect([weak.status, weak.body.code]).toEqual([400, "PASSWORD_POLICY"]);
    await client(await supervisorToken()).getSession(); // the session stays open (400, not 401)
  });

  it("refuses a guard that does not have to change the password (FORBIDDEN_ROLE)", async () => {
    const guard = client(await guardToken("g01", "Gardien01"));
    await expectProblem(
      guard.changeOwnPassword({ currentPassword: "Gardien01", newPassword: GOOD }),
      403,
      "FORBIDDEN_ROLE",
    );
  });
});

suite("restricted session (mustChangePassword)", () => {
  mockOnly("limits a guard session to session, logout and own password change", async () => {
    const token = await guardToken("gnew", "Initial01");
    const gnew = client(token);
    expect((await gnew.getSession()).mustChangePassword).toBe(true);
    await expectProblem(gnew.listBlocs(), 403, "PASSWORD_CHANGE_REQUIRED");
    await expectProblem(gnew.listPresentVisits(), 403, "PASSWORD_CHANGE_REQUIRED");
    const raw = await rawRequest("GET", "/blocs");
    expect(raw.status).toBe(401); // no token at all stays a plain 401
  });

  mockOnly("is lifted by the guard's own change; other sessions end (FR-020)", async () => {
    const other = await guardToken("gnew", "Initial01");
    const token = await guardToken("gnew", "Initial01");
    const gnew = client(token);
    await gnew.changeOwnPassword({ currentPassword: "Initial01", newPassword: GOOD });
    await gnew.listBlocs();
    expect((await gnew.getSession()).mustChangePassword).toBe(false);
    await expectProblem(client(other).getSession(), 401, "SESSION_REVOKED");
    const session = await client().guardLogin({
      identifier: "gnew",
      password: GOOD,
      deviceId: newDeviceId(),
    });
    expect(session.mustChangePassword).toBe(false);
  });

  mockOnly("can still sign out", async () => {
    const gnew = client(await guardToken("gnew", "Initial01"));
    await gnew.logout();
  });
});
