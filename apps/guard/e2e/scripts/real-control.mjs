/* global process, console, URL -- Node.js script */
// 001:T041: the mock's two test controls, on the real backend's database, so the same Maestro
// flows run against `--api=real` unchanged. Development only: it reseeds and ends sessions.
//
//   npx tsx --env-file=backend/.env apps/guard/e2e/scripts/real-control.mjs      (port 4011)
//   maestro test -e MOCK_URL=http://localhost:4011 apps/guard/e2e
//
// POST /v1/__mock/reset            → 204: clears login attempts, then `npm run db:seed` (accounts as
//                                     in the quickstart: g01, g02 at 4 failures, glocked)
// POST /v1/__mock/revoke?guard=g01 → 200: ends the guard's open sessions as a password change does
import { createServer } from "node:http";

import { eq } from "drizzle-orm";

import { revokeGuardSessions } from "../../../../backend/src/auth/sessions.js";
import { createDb, requireDatabaseUrl } from "../../../../backend/src/db/client.js";
import { guardLoginAttempts, guards } from "../../../../backend/src/db/schema.js";
import { seed } from "../../../../backend/src/db/seed.js";

if (process.env["NODE_ENV"] === "production") {
  throw new Error("real-control is for development databases only");
}

const port = Number(process.env["E2E_CONTROL_PORT"] ?? 4011);
const { db } = createDb(requireDatabaseUrl());

async function reset() {
  await db.delete(guardLoginAttempts);
  await seed(db);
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
