import { ExitWithoutEntryEvent, Quarantined, Visit } from "@visiteurs/contract";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { exitWithoutEntryEvents, visits } from "../../src/db/schema.js";
import {
  guardLogin,
  json,
  openTestApp,
  resetAuthState,
  tokenOf,
  type TestApp,
} from "../helpers/app.js";
import { hasTestDatabase } from "../helpers/db.js";
import { entryData, exitData, JPEG, postEntry, postExit, postJson } from "../helpers/visits.js";

// 002:T014 — exit rules (spec 002 US2; FR-013…FR-015; Q2; decisions 1–2 of 2026-12-03).
describe.skipIf(!hasTestDatabase)("POST /v1/visits/exits", () => {
  let t: TestApp;
  let token: string;
  const enter = (overrides: Record<string, unknown> = {}) =>
    postEntry(t.app, token, entryData({ withoutPhoto: true, ...overrides }));

  beforeAll(async () => {
    t = await openTestApp();
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetAuthState(t.handle);
    await t.handle.db.execute(sql`TRUNCATE quarantined_items, idempotency_records, calls,
      exit_without_entry_events, visits, photos, vehicles CASCADE`);
    token = await tokenOf(guardLogin(t.app, "g01", "Gardien01"));
  });

  it("closes the open visit with the exit photo, guard and server time (US2)", async () => {
    await enter();
    const response = await postExit(t.app, token, exitData(), JPEG);
    expect(response.statusCode).toBe(200);
    const visit = Visit.parse(response.json());
    expect(visit.exit).toMatchObject({ offline: false, withoutPhoto: false, hasPhoto: true });
    expect(visit.exit?.guard.identifier).toBe("g01");

    const present = await t.app.inject({
      method: "GET",
      url: "/v1/visits/present",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(json(present)["count"]).toBe(0);
  });

  it("records an exit « sans photo »", async () => {
    await enter();
    const response = await postExit(t.app, token, exitData({ withoutPhoto: true }));
    expect(Visit.parse(response.json()).exit).toMatchObject({
      withoutPhoto: true,
      hasPhoto: false,
    });
  });

  it("answers 404 NO_OPEN_VISIT when there is no open visit and no « sortie sans entrée »", async () => {
    const response = await postExit(t.app, token, exitData({ withoutPhoto: true }));
    expect([response.statusCode, json(response)["code"]]).toEqual([404, "NO_OPEN_VISIT"]);
  });

  it("records a « sortie sans entrée » (Q2): 201, no visit opened or closed", async () => {
    const response = await postExit(
      t.app,
      token,
      exitData({ plate: "7654321 456 16", recordWithoutEntry: true }),
      JPEG,
    );
    expect(response.statusCode).toBe(201);
    expect(ExitWithoutEntryEvent.parse(response.json()).plate).toBe("7654321.456.16");
    expect(await t.handle.db.select().from(visits)).toHaveLength(0);
    expect(await t.handle.db.select().from(exitWithoutEntryEvents)).toHaveLength(1);
  });

  it("answers 404 to a lookup of a vehicle that only has a « sortie sans entrée » (decision 1)", async () => {
    await postExit(t.app, token, exitData({ recordWithoutEntry: true, withoutPhoto: true }));
    const response = await postJson(t.app, "/v1/vehicles/lookup", token, {
      plate: "1234567.123.16",
    });
    expect([response.statusCode, json(response)["code"]]).toEqual([404, "VEHICLE_NOT_FOUND"]);
  });

  it("closes the visit normally when recordWithoutEntry is set but a visit is open", async () => {
    await enter();
    const response = await postExit(
      t.app,
      token,
      exitData({ recordWithoutEntry: true, withoutPhoto: true }),
    );
    expect(response.statusCode).toBe(200);
    expect(await t.handle.db.select().from(exitWithoutEntryEvents)).toHaveLength(0);
  });

  it("replays a closed visit with 200 and an exit without entry with 201 (decision 2)", async () => {
    await enter();
    const closing = exitData({ withoutPhoto: true });
    const a = await postExit(t.app, token, closing);
    const b = await postExit(t.app, token, closing);
    expect([a.statusCode, b.statusCode]).toEqual([200, 200]);
    expect(b.json()).toEqual(a.json());

    const event = exitData({
      plate: "7654321.456.16",
      recordWithoutEntry: true,
      withoutPhoto: true,
    });
    const c = await postExit(t.app, token, event);
    const d = await postExit(t.app, token, event);
    expect([c.statusCode, d.statusCode]).toEqual([201, 201]);
    expect(d.json()).toEqual(c.json());
    expect(await t.handle.db.select().from(exitWithoutEntryEvents)).toHaveLength(1);
  });

  it("quarantines an offline exit captured before the entry: EXIT_BEFORE_ENTRY", async () => {
    await enter();
    const capturedAt = new Date(Date.now() - 3600_000).toISOString();
    const response = await postExit(
      t.app,
      token,
      exitData({ capturedOffline: true, capturedAt, withoutPhoto: true }),
    );
    expect(response.statusCode).toBe(202);
    expect(Quarantined.parse(response.json()).reason).toBe("EXIT_BEFORE_ENTRY");
  });

  it("quarantines an offline exit with no open visit: NO_OPEN_VISIT", async () => {
    const response = await postExit(
      t.app,
      token,
      exitData({ capturedOffline: true, withoutPhoto: true }),
    );
    expect(response.statusCode).toBe(202);
    expect(Quarantined.parse(response.json()).reason).toBe("NO_OPEN_VISIT");
  });
});
