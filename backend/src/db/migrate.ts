import { fileURLToPath } from "node:url";

import { migrate } from "drizzle-orm/node-postgres/migrator";

import { createDb, requireDatabaseUrl, type Db } from "./client.js";

export const migrationsFolder = fileURLToPath(new URL("./migrations", import.meta.url));

export async function runMigrations(db: Db): Promise<void> {
  await migrate(db, { migrationsFolder });
}

// `npm run db:migrate -w backend`
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const handle = createDb(requireDatabaseUrl());
  try {
    await runMigrations(handle.db);
    console.log("Migrations applied.");
  } finally {
    await handle.close();
  }
}
