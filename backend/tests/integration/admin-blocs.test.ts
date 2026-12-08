import { Bloc, BlocList } from "@visiteurs/contract";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  guardLogin,
  json,
  openTestApp,
  resetAuthState,
  supervisorLogin,
  tokenOf,
  type TestApp,
} from "../helpers/app.js";
import { patchAs } from "../helpers/admin.js";
import { hasTestDatabase } from "../helpers/db.js";
import { getAs } from "../helpers/monitoring.js";

// 004:T015 — PATCH /blocs/{number} (spec 004 US2; research D-5, D-6).
describe.skipIf(!hasTestDatabase)("Bloc contacts", () => {
  let t: TestApp;
  let supervisor: string;
  let guard: string;

  const update = (number: number | string, body: unknown) =>
    patchAs(t.app, `/v1/blocs/${number}`, supervisor, body);
  const errorOf = (r: { statusCode: number; json: () => unknown }) => [
    r.statusCode,
    (r.json() as { code?: string }).code,
  ];
  /** The list the guard's call screen reads. */
  const blocAsGuard = async (number: number) => {
    const response = await getAs(t.app, "/v1/blocs", guard);
    return BlocList.parse(response.json()).find((b) => b.number === number)!;
  };

  beforeAll(async () => {
    t = await openTestApp();
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetAuthState(t.handle);
    await t.handle.db.execute(sql`
      UPDATE blocs SET representative_name = NULL, representative_phone = NULL`);
    supervisor = await tokenOf(supervisorLogin(t.app, "Responsable01"));
    guard = await tokenOf(guardLogin(t.app, "g01", "Gardien01"));
  });

  it("changes the name and the phone, and answers with the Bloc", async () => {
    const response = await update(7, {
      representativeName: "Mme Benali",
      representativePhone: "0555123456",
    });
    expect(response.statusCode).toBe(200);
    expect(Bloc.parse(response.json())).toEqual({
      number: 7,
      representativeName: "Mme Benali",
      representativePhone: "0555123456",
    });
  });

  it("is used at once by the guards' next call (no cache, D-6)", async () => {
    expect(await blocAsGuard(7)).toMatchObject({
      representativeName: null,
      representativePhone: null,
    });
    await update(7, { representativePhone: "0555123456" });
    expect((await blocAsGuard(7)).representativePhone).toBe("0555123456");
    await update(7, { representativePhone: "0666987654" });
    expect((await blocAsGuard(7)).representativePhone).toBe("0666987654");
    const response = await getAs(t.app, "/v1/blocs", guard);
    expect(response.headers["cache-control"]).toBe("no-store");
  });

  it.each([
    ["0555 12 34 56", "0555123456"],
    ["0555-12-34-56", "0555123456"],
    ["0555.12.34.56", "0555123456"],
    ["+213 555 123 456", "+213555123456"],
    ["  0555123456 ".trim(), "0555123456"],
  ])("stores %s as %s", async (typed, stored) => {
    const response = await update(3, { representativePhone: typed });
    expect(response.statusCode).toBe(200);
    expect(Bloc.parse(response.json()).representativePhone).toBe(stored);
    expect((await blocAsGuard(3)).representativePhone).toBe(stored);
  });

  it("changes only what was sent", async () => {
    await update(2, { representativeName: "M. Haddad", representativePhone: "0555123456" });
    await update(2, { representativeName: "M. Haddad-Amrani" });
    expect(await blocAsGuard(2)).toMatchObject({
      representativeName: "M. Haddad-Amrani",
      representativePhone: "0555123456",
    });
    await update(2, { representativePhone: "0666987654" });
    expect(await blocAsGuard(2)).toMatchObject({
      representativeName: "M. Haddad-Amrani",
      representativePhone: "0666987654",
    });
  });

  it("clears a field with null, and a blank name counts as none", async () => {
    await update(4, { representativeName: "M. Haddad", representativePhone: "0555123456" });
    await update(4, { representativePhone: null });
    expect(await blocAsGuard(4)).toMatchObject({
      representativeName: "M. Haddad",
      representativePhone: null,
    });
    await update(4, { representativeName: "   " });
    expect(await blocAsGuard(4)).toMatchObject({ representativeName: null });
    await update(4, { representativeName: "  M. Haddad  " });
    expect((await blocAsGuard(4)).representativeName).toBe("M. Haddad");
  });

  it("leaves the other Blocs alone", async () => {
    await update(5, { representativeName: "Cinq", representativePhone: "0555000005" });
    const others = BlocList.parse((await getAs(t.app, "/v1/blocs", guard)).json()).filter(
      (b) => b.number !== 5,
    );
    expect(others).toHaveLength(10);
    for (const bloc of others) {
      expect(bloc).toMatchObject({ representativeName: null, representativePhone: null });
    }
  });

  it("moves updated_at", async () => {
    const before = await t.handle.db.execute<{ updated_at: Date }>(
      sql`SELECT updated_at FROM blocs WHERE number = 6`,
    );
    await update(6, { representativeName: "Six" });
    const after = await t.handle.db.execute<{ updated_at: Date }>(
      sql`SELECT updated_at FROM blocs WHERE number = 6`,
    );
    expect(new Date(after.rows[0]!.updated_at).getTime()).toBeGreaterThan(
      new Date(before.rows[0]!.updated_at).getTime(),
    );
  });

  describe("refusals", () => {
    it.each([
      ["letters", "05551234ab"],
      ["too short", "1234567"],
      ["too long", "1234567890123456"],
      ["a plus in the middle", "0555+123456"],
      ["nothing but separators", "---"],
      ["an empty string", ""],
    ])("PHONE_INVALID for a number with %s, and changes nothing", async (_label, phone) => {
      await update(7, { representativeName: "Avant", representativePhone: "0555123456" });
      const response = await update(7, { representativeName: "Après", representativePhone: phone });
      expect(errorOf(response)).toEqual([400, "PHONE_INVALID"]);
      const fields = json(response)["fields"] as { path: string }[];
      expect(fields.map((f) => f.path)).toContain("representativePhone");
      expect(await blocAsGuard(7)).toMatchObject({
        representativeName: "Avant",
        representativePhone: "0555123456",
      });
    });

    it("VALIDATION_FAILED for an empty body, an unknown field, a name over 80 characters or a wrong type", async () => {
      for (const body of [
        {},
        { representativeCity: "Alger" },
        { representativeName: "x".repeat(81) },
        { representativeName: 12 },
        { representativePhone: 555123456 },
      ]) {
        expect(errorOf(await update(7, body)), JSON.stringify(body)).toEqual([
          400,
          "VALIDATION_FAILED",
        ]);
      }
      expect((await update(7, { representativeName: "x".repeat(80) })).statusCode).toBe(200);
    });

    it("VALIDATION_FAILED for a Bloc number outside 1–11", async () => {
      for (const number of [0, 12, "abc", "1.5", -1]) {
        expect(errorOf(await update(number, { representativeName: "X" })), String(number)).toEqual([
          400,
          "VALIDATION_FAILED",
        ]);
      }
    });
  });

  it("is logged with the Bloc and the fields, never the name or the number", async () => {
    await update(7, { representativeName: "Mme Benali", representativePhone: "0555123456" });
    await update(7, { representativePhone: null });
    const { rows } = await t.handle.db.execute<{
      actor_role: string;
      details: Record<string, unknown>;
    }>(sql`
      SELECT actor_role, details FROM audit_log WHERE action = 'admin.bloc_contact_updated' ORDER BY id`);
    expect(rows).toEqual([
      {
        actor_role: "supervisor",
        details: { bloc: 7, fields: ["representativeName", "representativePhone"] },
      },
      { actor_role: "supervisor", details: { bloc: 7, fields: ["representativePhone"] } },
    ]);
    const all = await t.handle.db.execute<{ text: string }>(
      sql`SELECT details::text AS text FROM audit_log`,
    );
    for (const { text } of all.rows) {
      expect(text).not.toContain("0555123456");
      expect(text).not.toContain("Benali");
    }
  });

  it("is not logged when the request is refused", async () => {
    await update(7, { representativePhone: "abc" });
    const { rows } = await t.handle.db.execute(
      sql`SELECT 1 FROM audit_log WHERE action = 'admin.bloc_contact_updated'`,
    );
    expect(rows).toEqual([]);
  });

  it("is for the Responsable only: a guard gets 403, no token gets 401", async () => {
    const response = await patchAs(t.app, "/v1/blocs/7", guard, { representativeName: "X" });
    expect(errorOf(response)).toEqual([403, "FORBIDDEN_ROLE"]);
    expect((await blocAsGuard(7)).representativeName).toBeNull();
    const anonymous = await t.app.inject({
      method: "PATCH",
      url: "/v1/blocs/7",
      payload: { representativeName: "X" },
    });
    expect(anonymous.statusCode).toBe(401);
  });
});
