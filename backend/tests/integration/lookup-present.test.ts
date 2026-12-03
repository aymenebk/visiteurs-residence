import { PresentVisits, VehicleRecord } from "@visiteurs/contract";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { visits } from "../../src/db/schema.js";
import {
  guardLogin,
  json,
  openTestApp,
  resetAuthState,
  supervisorLogin,
  tokenOf,
  type TestApp,
} from "../helpers/app.js";
import { hasTestDatabase } from "../helpers/db.js";
import { entryData, exitData, postEntry, postExit, postJson } from "../helpers/visits.js";

// 002:T016 — vehicle lookup and present list (spec 002 US3, US5; FR-006, FR-016, FR-017).
describe.skipIf(!hasTestDatabase)("lookup and vehicles present", () => {
  let t: TestApp;
  let token: string;
  const enter = (overrides: Record<string, unknown>) =>
    postEntry(t.app, token, entryData({ withoutPhoto: true, ...overrides }));
  const leave = (plate: string) => postExit(t.app, token, exitData({ plate, withoutPhoto: true }));
  const lookup = (plate: string, as = token) =>
    postJson(t.app, "/v1/vehicles/lookup", as, { plate });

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

  it("returns a known vehicle's last destination and history, most recent first (US3)", async () => {
    await enter({ bloc: 2, apartment: 7 });
    await leave("1234567.123.16");
    await enter({ bloc: 9, apartment: 30 });
    await leave("1234567.123.16");

    const record = VehicleRecord.parse((await lookup("1234567 123 16")).json());
    expect(record).toMatchObject({
      plate: "1234567.123.16",
      status: "exited",
      lastDestination: { bloc: 9, apartment: 30 },
      openVisit: null,
    });
    expect(record.history.map((v) => v.bloc)).toEqual([9, 2]);
  });

  it("shows a present vehicle with its open visit", async () => {
    await enter({ plate: "7654321.456.16" });
    const record = VehicleRecord.parse((await lookup("7654321.456.16")).json());
    expect(record.status).toBe("present");
    expect(record.openVisit?.bloc).toBe(5);
  });

  it("answers 404 VEHICLE_NOT_FOUND for an unknown plate", async () => {
    const response = await lookup("0000001.001.01");
    expect([response.statusCode, json(response)["code"]]).toEqual([404, "VEHICLE_NOT_FOUND"]);
  });

  it("lets the Responsable look a vehicle up too", async () => {
    await enter({});
    const supervisor = await tokenOf(supervisorLogin(t.app, "Responsable01"));
    expect((await lookup("1234567.123.16", supervisor)).statusCode).toBe(200);
  });

  it("keeps at most 50 visits in the history", async () => {
    await enter({});
    await t.handle.db.execute(sql`
      INSERT INTO visits (vehicle_id, bloc, apartment, entry_guard_id, entered_at, entry_captured_at,
        entry_sent_at, entry_offline, entry_without_photo, exit_guard_id, exited_at, exit_captured_at,
        exit_sent_at, exit_offline, exit_without_photo)
      SELECT vehicle_id, 1, 1, entry_guard_id, now() - make_interval(days => g), now(), now(), false, true,
             entry_guard_id, now() - make_interval(days => g) + interval '1 hour', now(), now(), false, true
      FROM visits, generate_series(1, 60) AS g`);
    const record = VehicleRecord.parse((await lookup("1234567.123.16")).json());
    expect(record.history).toHaveLength(50);
    expect(record.history[0]?.exit).toBeNull(); // the open visit is the most recent
  });

  it("lists exactly the open visits, oldest first (FR-017)", async () => {
    await enter({ plate: "1111111.111.11" });
    await enter({ plate: "2222222.222.22" });
    await enter({ plate: "3333333.333.33" });
    await leave("2222222.222.22");
    await t.handle.db.execute(sql`UPDATE ${visits} SET entered_at = now() - interval '2 hours'
      WHERE vehicle_id = (SELECT id FROM vehicles WHERE plate = '3333333.333.33')`);

    const response = await t.app.inject({
      method: "GET",
      url: "/v1/visits/present",
      headers: { authorization: `Bearer ${token}` },
    });
    const present = PresentVisits.parse(response.json());
    expect(present.count).toBe(2);
    expect(present.items.map((v) => v.plate)).toEqual(["3333333.333.33", "1111111.111.11"]);
  });
});
