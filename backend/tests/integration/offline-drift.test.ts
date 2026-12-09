import { Quarantined, Visit } from "@visiteurs/contract";
import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { reviewItems } from "../../src/db/schema.js";
import { guardLogin, openTestApp, resetAuthState, tokenOf, type TestApp } from "../helpers/app.js";
import { hasTestDatabase } from "../helpers/db.js";
import { entryData, exitData, postEntry, postExit } from "../helpers/visits.js";

// 005:T006 — the clock-drift flag (FR-007, research D-3): an `offline_clock_drift` review item on
// the visit, the « sortie sans entrée » event or the quarantined item; the time is not changed.
describe.skipIf(!hasTestDatabase)("offline clock drift", () => {
  let t: TestApp;
  let token: string;

  const minutesFromNow = (m: number) => new Date(Date.now() + m * 60_000).toISOString();
  const offline = (over: Record<string, unknown> = {}) => ({
    capturedOffline: true,
    withoutPhoto: true,
    capturedAt: minutesFromNow(-30),
    sentAt: minutesFromNow(0),
    ...over,
  });
  const driftItems = () =>
    t.handle.db.select().from(reviewItems).where(eq(reviewItems.type, "offline_clock_drift"));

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
    token = await tokenOf(guardLogin(t.app, "g01", "Gardien01"));
  });

  it("flags the visit when the phone clock is 10 minutes behind, keeps the capture time", async () => {
    const data = entryData(
      offline({ sentAt: minutesFromNow(-10), capturedAt: minutesFromNow(-40) }),
    );
    const response = await postEntry(t.app, token, data);
    expect(response.statusCode).toBe(201);
    const visit = Visit.parse(response.json());
    expect(Date.parse(visit.entry.at)).toBe(Date.parse(data["capturedAt"] as string));
    expect(await driftItems()).toMatchObject([{ visitId: visit.id, resolvedAt: null }]);
  });

  it("flags a capture time in the future", async () => {
    await postEntry(t.app, token, entryData(offline({ capturedAt: minutesFromNow(30) })));
    expect(await driftItems()).toHaveLength(1);
  });

  it("does not flag a right clock after a 3-hour outage", async () => {
    await postEntry(t.app, token, entryData(offline({ capturedAt: minutesFromNow(-180) })));
    expect(await driftItems()).toHaveLength(0);
  });

  it("does not flag an online item whatever its sentAt", async () => {
    await postEntry(t.app, token, entryData({ withoutPhoto: true, sentAt: minutesFromNow(-60) }));
    expect(await driftItems()).toHaveLength(0);
  });

  it("flags the visit closed by an offline exit", async () => {
    const entry = Visit.parse(
      (
        await postEntry(
          t.app,
          token,
          entryData({ withoutPhoto: true, capturedAt: minutesFromNow(-60) }),
        )
      ).json(),
    );
    const response = await postExit(
      t.app,
      token,
      exitData(offline({ capturedAt: minutesFromNow(5), sentAt: minutesFromNow(15) })),
    );
    expect(response.statusCode).toBe(200);
    expect(await driftItems()).toMatchObject([{ visitId: entry.id }]);
  });

  it("flags the « sortie sans entrée » event", async () => {
    const response = await postExit(
      t.app,
      token,
      exitData(offline({ recordWithoutEntry: true, sentAt: minutesFromNow(-20) })),
    );
    expect(response.statusCode).toBe(201);
    const event = response.json<{ id: string }>();
    expect(await driftItems()).toMatchObject([{ eventId: event.id, visitId: null }]);
  });

  it("flags the quarantined item, next to its sync_quarantined review item", async () => {
    const response = await postExit(
      t.app,
      token,
      exitData(offline({ sentAt: minutesFromNow(-20) })),
    );
    expect(response.statusCode).toBe(202); // NO_OPEN_VISIT
    const { quarantineId } = Quarantined.parse(response.json());
    expect(await driftItems()).toMatchObject([{ quarantineId }]);
    const types = await t.handle.db
      .select({ type: reviewItems.type })
      .from(reviewItems)
      .where(eq(reviewItems.quarantineId, quarantineId));
    expect(types.map((r) => r.type).sort()).toEqual(["offline_clock_drift", "sync_quarantined"]);
  });

  it("flags once: a resent item is answered from its first result", async () => {
    const data = entryData(offline({ sentAt: minutesFromNow(-10) }));
    await postEntry(t.app, token, data);
    expect((await postEntry(t.app, token, data)).statusCode).toBe(200);
    expect(await driftItems()).toHaveLength(1);
  });
});
