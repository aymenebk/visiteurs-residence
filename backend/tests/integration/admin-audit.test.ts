import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  guardLogin,
  openTestApp,
  resetAuthState,
  supervisorLogin,
  tokenOf,
  type TestApp,
} from "../helpers/app.js";
import { hashPassword } from "../../src/auth/hashing.js";
import { patchAs, putAs } from "../helpers/admin.js";
import { hasTestDatabase } from "../helpers/db.js";
import { postAs } from "../helpers/monitoring.js";

// 004:T016 — every administration action is logged, and no entry holds a password or a phone number
// (spec 004 FR-010; data-model "Audit actions").
describe.skipIf(!hasTestDatabase)("audit of the administration actions", () => {
  let t: TestApp;

  // Distinctive values, so that finding one anywhere in the log is unmistakable.
  const SECRETS = {
    initial: "Zx-Initial-7741",
    reset: "Zx-Reset-5530",
    guardOwn: "Zx-GuardOwn-9182",
    supervisorOwn: "Zx-SupervisorOwn-3066",
  };
  const PHONE = "0555731946";
  const PHONE_SPACED = "0555 73 19 46";
  const REPRESENTATIVE = "Zx Representative";

  beforeAll(async () => {
    t = await openTestApp();
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetAuthState(t.handle);
    await t.handle.db.execute(sql`
      DELETE FROM guards WHERE identifier NOT IN ('g01', 'g02', 'glocked')`);
  });

  afterEach(async () => {
    // the seed password is shared with the other files' set-up: put it back
    await t.handle.db.execute(sql`
      UPDATE supervisor SET password_hash = ${await hashPassword("Responsable01")}`);
  });

  it("logs create, reset, deactivate, reactivate, unlock, contact change and both password changes", async () => {
    const supervisor = await tokenOf(supervisorLogin(t.app, "Responsable01"));
    const created = await postAs(t.app, "/v1/guards", supervisor, {
      identifier: "zaudit",
      initialPassword: SECRETS.initial,
    });
    expect(created.statusCode).toBe(201);
    const id = created.json<{ id: string }>().id;

    // the new guard's first login changes the initial password
    const guardToken = await tokenOf(guardLogin(t.app, "zaudit", SECRETS.initial));
    expect(
      (
        await postAs(t.app, "/v1/auth/password", guardToken, {
          currentPassword: SECRETS.initial,
          newPassword: SECRETS.guardOwn,
        })
      ).statusCode,
    ).toBe(204);

    expect(
      (await putAs(t.app, `/v1/guards/${id}/password`, supervisor, { newPassword: SECRETS.reset }))
        .statusCode,
    ).toBe(204);
    expect((await postAs(t.app, `/v1/guards/${id}/deactivate`, supervisor)).statusCode).toBe(204);
    expect((await postAs(t.app, `/v1/guards/${id}/reactivate`, supervisor)).statusCode).toBe(204);
    const [locked] = (
      await t.handle.db.execute<{ id: string }>(
        sql`SELECT id FROM guards WHERE identifier = 'glocked'`,
      )
    ).rows;
    expect((await postAs(t.app, `/v1/guards/${locked!.id}/unlock`, supervisor)).statusCode).toBe(
      204,
    );
    expect(
      (
        await patchAs(t.app, "/v1/blocs/7", supervisor, {
          representativeName: REPRESENTATIVE,
          representativePhone: PHONE_SPACED,
        })
      ).statusCode,
    ).toBe(200);
    expect(
      (
        await postAs(t.app, "/v1/auth/password", supervisor, {
          currentPassword: "Responsable01",
          newPassword: SECRETS.supervisorOwn,
        })
      ).statusCode,
    ).toBe(204);

    const { rows } = await t.handle.db.execute<{ action: string; actor_role: string }>(sql`
      SELECT action, actor_role FROM audit_log
      WHERE action LIKE 'admin.%' OR action = 'auth.password_changed' ORDER BY id`);
    expect(rows).toEqual([
      { action: "admin.guard_created", actor_role: "supervisor" },
      { action: "auth.password_changed", actor_role: "guard" },
      { action: "admin.guard_password_reset", actor_role: "supervisor" },
      { action: "admin.guard_deactivated", actor_role: "supervisor" },
      { action: "admin.guard_reactivated", actor_role: "supervisor" },
      { action: "admin.guard_unlocked", actor_role: "supervisor" },
      { action: "admin.bloc_contact_updated", actor_role: "supervisor" },
      { action: "auth.password_changed", actor_role: "supervisor" },
    ]);

    // …and nothing in the whole log, whatever the table column, holds a password or a phone number.
    const everything = await t.handle.db.execute<{ row: string }>(
      sql`SELECT t::text AS row FROM audit_log t`,
    );
    expect(everything.rows.length).toBeGreaterThan(8);
    const forbidden = [
      ...Object.values(SECRETS),
      PHONE,
      PHONE_SPACED,
      "Responsable01",
      REPRESENTATIVE,
    ];
    for (const { row } of everything.rows) {
      for (const value of forbidden) expect(row, value).not.toContain(value);
    }
  });

  it("every admin entry says who did it and from which device", async () => {
    const supervisor = await tokenOf(supervisorLogin(t.app, "Responsable01"));
    await postAs(t.app, "/v1/guards", supervisor, {
      identifier: "zaudit",
      initialPassword: SECRETS.initial,
    });
    await patchAs(t.app, "/v1/blocs/7", supervisor, { representativePhone: PHONE });

    const { rows } = await t.handle.db.execute<{
      actor_role: string;
      device_id: string | null;
      source_ip: string | null;
    }>(sql`SELECT actor_role, device_id, source_ip FROM audit_log WHERE action LIKE 'admin.%'`);
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.actor_role).toBe("supervisor");
      expect(row.device_id).toEqual(expect.any(String));
      expect(row.source_ip).toEqual(expect.any(String));
    }
  });

  it("logs nothing for requests that change nothing: refusals and unknown guards", async () => {
    const supervisor = await tokenOf(supervisorLogin(t.app, "Responsable01"));
    await postAs(t.app, "/v1/guards", supervisor, {
      identifier: "g01",
      initialPassword: SECRETS.initial,
    }); // taken
    await postAs(t.app, "/v1/guards", supervisor, { identifier: "zweak", initialPassword: "weak" });
    await putAs(t.app, "/v1/guards/6f0c1f8e-3b7a-4c55-9d2e-0a1b2c3d4e5f/password", supervisor, {
      newPassword: SECRETS.reset,
    });
    await patchAs(t.app, "/v1/blocs/7", supervisor, { representativePhone: "abc" });
    await postAs(t.app, "/v1/auth/password", supervisor, {
      currentPassword: "wrong",
      newPassword: SECRETS.supervisorOwn,
    });

    const { rows } = await t.handle.db.execute(sql`
      SELECT 1 FROM audit_log WHERE action LIKE 'admin.%' OR action = 'auth.password_changed'`);
    expect(rows).toEqual([]);
  });
});
