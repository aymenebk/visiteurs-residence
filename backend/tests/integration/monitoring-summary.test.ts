import { MonitoringSummary, ReviewItemList } from "@visiteurs/contract";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { matchesEtag } from "../../src/monitoring/routes.js";
import {
  guardLogin,
  openTestApp,
  resetAuthState,
  supervisorLogin,
  testConfig,
  tokenOf,
  type TestApp,
} from "../helpers/app.js";
import { hasTestDatabase } from "../helpers/db.js";
import { getAs, guardId, insertVehicle, insertVisit, postAs } from "../helpers/monitoring.js";
import { entryData, exitData, postEntry, postExit } from "../helpers/visits.js";

// 003:T010 — dashboard summary (spec 003 US1, research D-1).
describe("matchesEtag", () => {
  it.each([
    ['"7-20261208"', '"7-20261208"', true],
    ['W/"7-20261208"', '"7-20261208"', true],
    ['"1", "7-20261208"', '"7-20261208"', true],
    ["*", '"7-20261208"', true],
    ['"6-20261208"', '"7-20261208"', false],
    ["", '"7-20261208"', false],
    [undefined, '"7-20261208"', false],
  ])("%s against %s → %s", (header, etag, expected) => {
    expect(matchesEtag(header, etag)).toBe(expected);
  });
});

describe.skipIf(!hasTestDatabase)("GET /v1/monitoring/summary", () => {
  let t: TestApp;
  let supervisor: string;
  let guard: string;
  const summaryResponse = (headers: Record<string, string> = {}) =>
    getAs(t.app, "/v1/monitoring/summary", supervisor, headers);
  const summary = async () => MonitoringSummary.parse((await summaryResponse()).json());
  /** Local midnight in the residence's zone, as the database computes it. */
  const todayStart = async () => {
    const { rows } = await t.handle.db.execute<{ start: Date }>(sql`
      SELECT date_trunc('day', now() AT TIME ZONE ${testConfig.residenceTimezone}::text)
             AT TIME ZONE ${testConfig.residenceTimezone}::text AS start`);
    return new Date(rows[0]!.start);
  };

  beforeAll(async () => {
    t = await openTestApp();
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetAuthState(t.handle);
    await t.handle.db.execute(sql`TRUNCATE review_items, quarantined_items, idempotency_records,
      calls, exit_without_entry_events, visits, photos, vehicles CASCADE`);
    supervisor = await tokenOf(supervisorLogin(t.app, "Responsable01"));
    guard = await tokenOf(guardLogin(t.app, "g01", "Gardien01"));
  });

  it("is all zeros on an empty database", async () => {
    expect(await summary()).toMatchObject({ presentCount: 0, entriesToday: 0, reviewOpenCount: 0 });
  });

  it("counts the vehicles present, not the ones that left", async () => {
    await postEntry(t.app, guard, entryData({ plate: "1111111.111.16", withoutPhoto: true }));
    await postEntry(t.app, guard, entryData({ plate: "2222222.222.16", withoutPhoto: true }));
    await postExit(t.app, guard, exitData({ plate: "1111111.111.16", withoutPhoto: true }));
    expect(await summary()).toMatchObject({ presentCount: 1, entriesToday: 2 });
  });

  it("counts today's entries in the residence's time zone, midnight to midnight", async () => {
    const g = await guardId(t.handle.db);
    const start = await todayStart();
    const at = async (plate: string, instant: Date) =>
      insertVisit(t.handle.db, {
        vehicleId: await insertVehicle(t.handle.db, plate),
        guard: g,
        enteredAt: instant,
        exitedAt: new Date(instant.getTime() + 1000),
      });
    await at("1000000.100.16", new Date(start.getTime() - 1000)); // 23:59:59 yesterday
    await at("2000000.200.16", start); // 00:00:00 today
    await at("3000000.300.16", new Date(start.getTime() + 3600_000)); // 01:00 today
    await at("4000000.400.16", new Date(start.getTime() + 24 * 3600_000)); // 00:00 tomorrow (no DST here)

    expect((await summary()).entriesToday).toBe(2);
  });

  it("counts open review items only", async () => {
    await insertVehicle(t.handle.db, "AB1", true);
    await insertVehicle(t.handle.db, "AB2", true);
    expect((await summary()).reviewOpenCount).toBe(2);

    const { items } = ReviewItemList.parse(
      (await getAs(t.app, "/v1/review-items", supervisor)).json(),
    );
    await postAs(t.app, `/v1/review-items/${items[0]!.id}/resolve`, supervisor);
    expect((await summary()).reviewOpenCount).toBe(1);
  });

  describe("version and ETag", () => {
    it("sends the version as the ETag, private and revalidated", async () => {
      const response = await summaryResponse();
      const { version } = MonitoringSummary.parse(response.json());
      expect(response.headers["etag"]).toBe(`"${version}"`);
      expect(response.headers["cache-control"]).toBe("private, no-cache");
    });

    it("answers 304 with no body while nothing changed", async () => {
      const first = await summaryResponse();
      const etag = first.headers["etag"] as string;
      expect((await summaryResponse()).headers["etag"]).toBe(etag);

      const again = await summaryResponse({ "if-none-match": etag });
      expect(again.statusCode).toBe(304);
      expect(again.body).toBe("");
      expect(again.headers["etag"]).toBe(etag);
      expect((await summaryResponse({ "if-none-match": `W/${etag}` })).statusCode).toBe(304);
    });

    it("changes when a guard records an entry or an exit", async () => {
      const before = (await summaryResponse()).headers["etag"] as string;
      await postEntry(t.app, guard, entryData({ withoutPhoto: true }));
      const afterEntry = await summaryResponse({ "if-none-match": before });
      expect(afterEntry.statusCode).toBe(200);
      const entryTag = afterEntry.headers["etag"] as string;
      expect(entryTag).not.toBe(before);

      await postExit(t.app, guard, exitData({ withoutPhoto: true }));
      const afterExit = await summaryResponse({ "if-none-match": entryTag });
      expect(afterExit.statusCode).toBe(200);
      expect(afterExit.headers["etag"]).not.toBe(entryTag);
    });

    it("changes when an exit without entry is recorded", async () => {
      const before = (await summaryResponse()).headers["etag"] as string;
      await postExit(
        t.app,
        guard,
        exitData({ plate: "9999999.999.16", withoutPhoto: true, recordWithoutEntry: true }),
      );
      expect((await summaryResponse({ "if-none-match": before })).statusCode).toBe(200);
    });

    it("changes when a review item is resolved, since the count shows on the dashboard", async () => {
      await insertVehicle(t.handle.db, "AB1", true);
      const before = (await summaryResponse()).headers["etag"] as string;
      const { items } = ReviewItemList.parse(
        (await getAs(t.app, "/v1/review-items", supervisor)).json(),
      );
      await postAs(t.app, `/v1/review-items/${items[0]!.id}/resolve`, supervisor);
      expect((await summaryResponse({ "if-none-match": before })).statusCode).toBe(200);
    });

    it("changes on the very first change of a fresh database (sequence not yet called)", async () => {
      await t.handle.db.execute(sql`SELECT setval('monitoring_version', 1, false)`);
      const before = await summary();
      await postEntry(t.app, guard, entryData({ withoutPhoto: true }));
      expect((await summary()).version).not.toBe(before.version);
    });
  });

  it("is for the Responsable only: a guard gets 403, no token gets 401", async () => {
    expect((await getAs(t.app, "/v1/monitoring/summary", guard)).statusCode).toBe(403);
    expect((await t.app.inject({ method: "GET", url: "/v1/monitoring/summary" })).statusCode).toBe(
      401,
    );
  });
});
