import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { verifyPassword } from "../../src/auth/hashing.js";
import type { DbHandle } from "../../src/db/client.js";
import { guardLoginAttempts, guards, supervisor, vehicles, visits } from "../../src/db/schema.js";
import { SEED_ACCOUNTS, seed } from "../../src/db/seed.js";
import { hasTestDatabase, openTestDb, resetTestDb } from "../helpers/db.js";

// 001:T007 — quickstart accounts (specs/001-auth-rbac/quickstart.md, "Mode B").
describe.skipIf(!hasTestDatabase)("seed", () => {
  let handle: DbHandle;

  beforeAll(async () => {
    handle = await openTestDb();
  });
  afterAll(async () => {
    await handle.close();
  });
  beforeEach(async () => {
    await resetTestDb(handle);
  });

  it("creates the quickstart guards and the Responsable with working passwords", async () => {
    await seed(handle.db);

    const rows = await handle.db.select().from(guards);
    expect(rows.map((g) => g.identifier).sort()).toEqual(["g01", "g02", "glocked"]);
    for (const account of SEED_ACCOUNTS.guards) {
      const row = rows.find((g) => g.identifier === account.identifier);
      expect(row?.active).toBe(true);
      expect(await verifyPassword(row!.passwordHash, account.password)).toBe(true);
    }

    const [boss] = await handle.db.select().from(supervisor);
    expect(boss?.id).toBe(1);
    expect(await verifyPassword(boss!.passwordHash, SEED_ACCOUNTS.supervisorPassword)).toBe(true);
  });

  it("puts g02 at 4 failures and locks glocked for 15 minutes", async () => {
    const before = Date.now();
    await seed(handle.db);

    const attempts = await handle.db.select().from(guardLoginAttempts);
    const g02 = attempts.find((a) => a.identifierKey === "g02");
    const locked = attempts.find((a) => a.identifierKey === "glocked");
    expect(g02).toMatchObject({ failedCount: 4, lockedUntil: null });
    expect(locked?.failedCount).toBe(5);
    const minutes = (locked!.lockedUntil!.getTime() - before) / 60_000;
    expect(minutes).toBeGreaterThan(14);
    expect(minutes).toBeLessThanOrEqual(15.5);
  });

  it("adds the 002 mock plates: one known with 3 past visits, one inside (rules-and-errors.md)", async () => {
    await seed(handle.db);
    await seed(handle.db); // added once only
    const plates = await handle.db.select().from(vehicles);
    expect(plates.map((v) => v.plate).sort()).toEqual(["1234567.123.16", "7654321.456.16"]);
    const rows = await handle.db.select().from(visits);
    expect(rows).toHaveLength(4);
    expect(rows.filter((v) => v.exitedAt === null)).toHaveLength(1);
  });

  it("can run twice (idempotent)", async () => {
    await seed(handle.db);
    await seed(handle.db);
    expect(await handle.db.select().from(guards)).toHaveLength(3);
    expect(await handle.db.select().from(supervisor)).toHaveLength(1);
    expect(await handle.db.select().from(guardLoginAttempts)).toHaveLength(2);
  });
});

describe("seed safety", () => {
  it("refuses to run when NODE_ENV is production", async () => {
    const previous = process.env["NODE_ENV"];
    process.env["NODE_ENV"] = "production";
    try {
      await expect(seed({} as never)).rejects.toThrow(/production/);
    } finally {
      process.env["NODE_ENV"] = previous;
    }
  });
});
