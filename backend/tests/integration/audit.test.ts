import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { writeAudit } from "../../src/audit/audit.js";
import type { DbHandle } from "../../src/db/client.js";
import { auditLog } from "../../src/db/schema.js";
import { hasTestDatabase, openTestDb, resetTestDb } from "../helpers/db.js";

// 001:T006 — the writer stores one append-only row per event.
describe.skipIf(!hasTestDatabase)("writeAudit", () => {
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

  it("inserts the event with a server timestamp", async () => {
    await writeAudit(handle.db, {
      actorRole: "anonymous",
      attemptedIdentifier: "nobody",
      action: "auth.login",
      outcome: "failure",
      sourceIp: "192.0.2.7",
      deviceId: "device-1",
    });
    const rows = await handle.db.select().from(auditLog);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      actorRole: "anonymous",
      attemptedIdentifier: "nobody",
      action: "auth.login",
      outcome: "failure",
      sourceIp: "192.0.2.7",
      deviceId: "device-1",
    });
    expect(rows[0]?.occurredAt).toBeInstanceOf(Date);
  });
});
