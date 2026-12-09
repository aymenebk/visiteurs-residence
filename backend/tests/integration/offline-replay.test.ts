import { Quarantined, Visit } from "@visiteurs/contract";
import { eq, sql } from "drizzle-orm";
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import {
  auditLog,
  calls,
  exitWithoutEntryEvents,
  guards,
  quarantinedItems,
  visits,
} from "../../src/db/schema.js";
import { guardLogin, openTestApp, resetAuthState, tokenOf, type TestApp } from "../helpers/app.js";
import { hasTestDatabase } from "../helpers/db.js";
import { entryData, exitData, JPEG, postEntry, postExit, postJson } from "../helpers/visits.js";

// 005:T007 — 002's endpoints replayed with capturedOffline = true (contracts/sync.md): one record
// per key however often it is sent, official time = capturedAt, every rule violation → 202, and
// every acceptance and refusal in audit_log (FR-010).
describe.skipIf(!hasTestDatabase)("replay of offline items on 002's endpoints", () => {
  let t: TestApp;
  let token: string;
  let g02: string;

  const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
  const offline = (over: Record<string, unknown> = {}) => ({
    capturedOffline: true,
    withoutPhoto: true,
    capturedAt: minutesAgo(30),
    ...over,
  });
  /** The phone sets sentAt again on every send (engine.ts). */
  const resend = (data: Record<string, unknown>) => ({ ...data, sentAt: new Date().toISOString() });
  const count = async (table: typeof visits | typeof quarantinedItems | typeof calls) =>
    (await t.handle.db.select().from(table)).length;
  const audits = async (action: string) =>
    t.handle.db.select().from(auditLog).where(eq(auditLog.action, action));

  beforeAll(async () => {
    t = await openTestApp();
    g02 = (await t.handle.db.select().from(guards).where(eq(guards.identifier, "g02")))[0]!.id;
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetAuthState(t.handle);
    await t.handle.db.execute(sql`TRUNCATE review_items, quarantined_items, idempotency_records,
      calls, exit_without_entry_events, visits, photos, vehicles CASCADE`);
    await t.handle.db.update(guards).set({ active: true, deactivatedAt: null });
    token = await tokenOf(guardLogin(t.app, "g01", "Gardien01"));
  });

  describe("one record per key", () => {
    it("records an entry sent five times once, at its capture time", async () => {
      const data = entryData(offline());
      const answers = [];
      for (let i = 0; i < 5; i++) answers.push(await postEntry(t.app, token, resend(data)));
      expect(answers.map((a) => a.statusCode)).toEqual([201, 200, 200, 200, 200]);
      const ids = answers.map((a) => Visit.parse(a.json()).id);
      expect(new Set(ids).size).toBe(1);
      expect(await count(visits)).toBe(1);
      expect(Date.parse(Visit.parse(answers[0]!.json()).entry.at)).toBe(
        Date.parse(data["capturedAt"] as string),
      );
    });

    it("recognises a resend with a fresh sentAt and the same photo", async () => {
      const data = entryData(offline({ withoutPhoto: false }));
      expect((await postEntry(t.app, token, resend(data), JPEG)).statusCode).toBe(201);
      expect((await postEntry(t.app, token, resend(data), JPEG)).statusCode).toBe(200);
      expect(await count(visits)).toBe(1);
    });

    it("records an exit once and keeps its capture time", async () => {
      await postEntry(t.app, token, entryData(offline({ capturedAt: minutesAgo(60) })));
      const data = exitData(offline({ capturedAt: minutesAgo(10) }));
      const first = await postExit(t.app, token, resend(data));
      const again = await postExit(t.app, token, resend(data));
      expect([first.statusCode, again.statusCode]).toEqual([200, 200]);
      expect(Date.parse(Visit.parse(first.json()).exit!.at)).toBe(
        Date.parse(data["capturedAt"] as string),
      );
    });

    it("records a « sortie sans entrée » once (201 both times)", async () => {
      const data = exitData(offline({ recordWithoutEntry: true }));
      const first = await postExit(t.app, token, resend(data));
      const again = await postExit(t.app, token, resend(data));
      expect([first.statusCode, again.statusCode]).toEqual([201, 201]);
      expect(again.json()).toEqual(first.json());
      expect((await t.handle.db.select().from(exitWithoutEntryEvents)).length).toBe(1);
    });

    it("keeps a quarantined item once, same quarantine id", async () => {
      const data = exitData(offline()); // no open visit
      const first = await postExit(t.app, token, resend(data));
      const again = await postExit(t.app, token, resend(data));
      expect([first.statusCode, again.statusCode]).toEqual([202, 202]);
      expect(again.json()).toEqual(first.json());
      expect(await count(quarantinedItems)).toBe(1);
    });

    it("records an offline call once, at its capture time", async () => {
      const data = {
        idempotencyKey: randomUUID(),
        capturedOffline: true,
        capturedAt: minutesAgo(20),
        sentAt: new Date().toISOString(),
        bloc: 5,
      };
      expect((await postJson(t.app, "/v1/calls", token, data)).statusCode).toBe(201);
      expect((await postJson(t.app, "/v1/calls", token, resend(data))).statusCode).toBe(200);
      const rows = await t.handle.db.select().from(calls);
      expect(rows).toHaveLength(1);
      expect(rows[0]!.occurredAt.toISOString()).toBe(data.capturedAt);
    });

    it("still refuses the same key for different data (422 IDEMPOTENCY_KEY_REUSED)", async () => {
      const data = entryData(offline());
      await postEntry(t.app, token, data);
      const response = await postEntry(t.app, token, resend({ ...data, apartment: 13 }));
      expect([response.statusCode, response.json<{ code: string }>().code]).toEqual([
        422,
        "IDEMPOTENCY_KEY_REUSED",
      ]);
    });
  });

  describe("every rule violation is kept (202), never refused", () => {
    const reasonOf = (response: Awaited<ReturnType<typeof postEntry>>) => {
      expect(response.statusCode).toBe(202);
      return Quarantined.parse(response.json()).reason;
    };

    it("VISIT_ALREADY_OPEN", async () => {
      await postEntry(t.app, token, entryData(offline({ capturedAt: minutesAgo(60) })));
      expect(reasonOf(await postEntry(t.app, token, entryData(offline())))).toBe(
        "VISIT_ALREADY_OPEN",
      );
    });

    it("EXIT_BEFORE_ENTRY on an exit captured before the open entry", async () => {
      await postEntry(t.app, token, entryData({ withoutPhoto: true }));
      expect(
        reasonOf(await postExit(t.app, token, exitData(offline({ capturedAt: minutesAgo(60) })))),
      ).toBe("EXIT_BEFORE_ENTRY");
    });

    it("EXIT_BEFORE_ENTRY on a re-entry captured before the open entry", async () => {
      await postEntry(t.app, token, entryData({ withoutPhoto: true }));
      const response = await postEntry(
        t.app,
        token,
        entryData(offline({ closePreviousOpenVisit: true, capturedAt: minutesAgo(60) })),
      );
      expect(reasonOf(response)).toBe("EXIT_BEFORE_ENTRY");
    });

    it("NO_OPEN_VISIT", async () => {
      expect(reasonOf(await postExit(t.app, token, exitData(offline())))).toBe("NO_OPEN_VISIT");
    });

    it("PLATE_NONSTANDARD_UNCONFIRMED", async () => {
      const response = await postEntry(t.app, token, entryData(offline({ plate: "AB-123" })));
      expect(reasonOf(response)).toBe("PLATE_NONSTANDARD_UNCONFIRMED");
    });

    it("ATTRIBUTION_REJECTED and GUARD_INACTIVE (T005)", async () => {
      const unknown = await postEntry(
        t.app,
        token,
        entryData(offline({ madeByGuardId: randomUUID() })),
      );
      expect(reasonOf(unknown)).toBe("ATTRIBUTION_REJECTED");
      await tokenOf(guardLogin(t.app, "g02", "Gardien02"));
      await t.handle.db
        .update(guards)
        .set({ active: false, deactivatedAt: new Date() })
        .where(eq(guards.id, g02));
      const inactive = await postEntry(
        t.app,
        token,
        entryData(offline({ plate: "7654321.456.16", madeByGuardId: g02 })),
      );
      expect(reasonOf(inactive)).toBe("GUARD_INACTIVE");
    });

    it("an empty plate is a bad request, not a rule violation (FR-008)", async () => {
      const response = await postEntry(t.app, token, entryData(offline({ plate: "" })));
      expect(response.statusCode).toBe(400);
      expect(await count(quarantinedItems)).toBe(0);
    });
  });

  describe("audit_log (FR-010)", () => {
    it("logs the acceptance of an offline item with its author, never its plate", async () => {
      await postEntry(t.app, token, entryData(offline()));
      const [row] = await audits("visit.entry");
      expect(row).toMatchObject({ outcome: "success" });
      expect(row!.details).toMatchObject({ offline: true });
      expect(JSON.stringify(row!.details)).not.toContain("1234567");
    });

    it("logs a quarantine as denied, with the reason", async () => {
      await postExit(t.app, token, exitData(offline()));
      const [row] = await audits("item.quarantined");
      expect(row).toMatchObject({ outcome: "denied" });
      expect(row!.details).toMatchObject({ kind: "exit", reason: "NO_OPEN_VISIT" });
    });

    it("logs each resend, answered from the first result", async () => {
      const data = entryData(offline());
      await postEntry(t.app, token, data);
      await postEntry(t.app, token, resend(data));
      await postEntry(t.app, token, resend(data));
      const rows = await audits("item.replayed");
      expect(rows).toHaveLength(2);
      expect(rows[0]!.details).toMatchObject({ kind: "entry", status: 201 });
      expect(await audits("visit.entry")).toHaveLength(1);
    });

    it("logs the refusal of an offline item: bad request and reused key", async () => {
      await postEntry(t.app, token, entryData(offline({ plate: "" })));
      const data = entryData(offline());
      await postEntry(t.app, token, data);
      await postEntry(t.app, token, { ...data, apartment: 13 });
      const rows = await audits("item.refused");
      expect(rows.map((r) => r.details)).toEqual([
        { kind: "entry", code: "VALIDATION_FAILED" },
        { kind: "entry", code: "IDEMPOTENCY_KEY_REUSED" },
      ]);
      expect(rows.every((r) => r.outcome === "failure")).toBe(true);
    });

    it("does not log refusals of online requests as sync refusals", async () => {
      await postEntry(t.app, token, entryData({ withoutPhoto: true, plate: "" }));
      expect(await audits("item.refused")).toHaveLength(0);
    });
  });
});
