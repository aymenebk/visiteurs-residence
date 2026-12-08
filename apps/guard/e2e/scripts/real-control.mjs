/* global process, console, URL -- Node.js script */
// 001:T041, 002:T028: the mock's two test controls, on the real backend's database, so the same
// Maestro flows run against `--api=real` unchanged. Development only: it wipes the 002 data,
// reseeds and ends sessions.
//
//   npx tsx --env-file=backend/.env apps/guard/e2e/scripts/real-control.mjs      (port 4011)
//   maestro test -e MOCK_URL=http://localhost:4011 apps/guard/e2e
//
// POST /v1/__mock/reset            → 204: clears login attempts and every vehicle, visit, photo row,
//                                     call and idempotency record, then `npm run db:seed` (g01, g02 at
//                                     4 failures, glocked; 1234567.123.16 known, 7654321.456.16
//                                     inside), puts `gnew` back (Initial01, must change it) and gives
//                                     Bloc 05 a representative, as in the mock
// POST /v1/__mock/revoke?guard=g01 → 200: ends the guard's open sessions as a password change does
import { createServer } from "node:http";

import { eq, sql } from "drizzle-orm";

import { hashPassword } from "../../../../backend/src/auth/hashing.js";
import { revokeGuardSessions } from "../../../../backend/src/auth/sessions.js";
import { createDb, requireDatabaseUrl } from "../../../../backend/src/db/client.js";
import { blocs, guardLoginAttempts, guards } from "../../../../backend/src/db/schema.js";
import { seed } from "../../../../backend/src/db/seed.js";

if (process.env["NODE_ENV"] === "production") {
  throw new Error("real-control is for development databases only");
}

const port = Number(process.env["E2E_CONTROL_PORT"] ?? 4011);
const { db } = createDb(requireDatabaseUrl());

async function reset() {
  await db.delete(guardLoginAttempts);
  // Photo files stay on disk (orphans, swept by the backend's photo sweeper).
  await db.execute(
    sql`TRUNCATE visits, exit_without_entry_events, calls, photos, vehicles, idempotency_records CASCADE`,
  );
  await seed(db);
  await resetGnew();
  // The mock's Bloc representatives: Bloc 05 has one, the others « aucun numéro disponible ».
  await db.update(blocs).set({ representativeName: null, representativePhone: null });
  await db
    .update(blocs)
    .set({ representativeName: "Représentant Bloc 05", representativePhone: "0550000005" })
    .where(eq(blocs.number, 5));
}

/**
 * `gnew`, the mock's new guard (004:T018): active, initial password `Initial01`, must choose a new
 * password at the first login. Put back every reset, since the flow changes it.
 */
async function resetGnew() {
  const passwordHash = await hashPassword("Initial01");
  const [gnew] = await db
    .insert(guards)
    .values({
      identifier: "gnew",
      passwordHash,
      mustChangePassword: true,
      passwordChangedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: guards.identifier,
      set: { passwordHash, active: true, mustChangePassword: true, passwordChangedAt: new Date() },
    })
    .returning({ id: guards.id });
  if (gnew) await revokeGuardSessions(db, gnew.id, "password_changed");
}

async function revoke(identifier) {
  const [guard] = await db
    .select({ id: guards.id })
    .from(guards)
    .where(eq(guards.identifier, identifier));
  if (!guard) throw new Error(`Unknown guard ${identifier}`);
  return revokeGuardSessions(db, guard.id, "password_changed");
}

createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://localhost");
  const run = async () => {
    if (req.method === "POST" && url.pathname === "/v1/__mock/reset") {
      await reset();
      res.writeHead(204).end();
    } else if (req.method === "POST" && url.pathname === "/v1/__mock/revoke") {
      const ended = await revoke(url.searchParams.get("guard") ?? "");
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ ended }));
    } else {
      res.writeHead(404).end();
    }
  };
  run().catch((error) => {
    console.error(error);
    res.writeHead(500).end(String(error));
  });
}).listen(port, "127.0.0.1", () => {
  console.log(
    `real-control on http://localhost:${port} (reset, revoke) → ${requireDatabaseUrl().replace(/\/\/.*@/, "//***@")}`,
  );
});
