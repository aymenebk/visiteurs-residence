// Development seed — the accounts of specs/001-auth-rbac/quickstart.md, identical to the mock's.
// Never for production: the first real Responsable password is set by the CLI of feature 004.
import { fileURLToPath } from "node:url";

import { sql } from "drizzle-orm";

import { hashPassword } from "../auth/hashing.js";
import { createDb, requireDatabaseUrl, type Db } from "./client.js";
import { guardLoginAttempts, guards, supervisor } from "./schema.js";

export const SEED_ACCOUNTS = {
  guards: [
    { identifier: "g01", password: "Gardien01" }, // normal guard
    { identifier: "g02", password: "Gardien02" }, // 4 failures: the next wrong password locks it
    { identifier: "glocked", password: "Gardien03" }, // locked for 15 minutes
  ],
  supervisorPassword: "Responsable01",
} as const;

const LOCK_MINUTES = 15; // spec 001 Q1 [DECISION]

export async function seed(db: Db): Promise<void> {
  if (process.env["NODE_ENV"] === "production") {
    throw new Error("Refusing to seed demo accounts when NODE_ENV is production");
  }

  await db.transaction(async (tx) => {
    for (const account of SEED_ACCOUNTS.guards) {
      const passwordHash = await hashPassword(account.password);
      await tx
        .insert(guards)
        .values({ identifier: account.identifier, passwordHash, passwordChangedAt: new Date() })
        .onConflictDoUpdate({
          target: guards.identifier,
          set: {
            passwordHash,
            active: true,
            mustChangePassword: false,
            passwordChangedAt: new Date(),
          },
        });
    }

    const supervisorHash = await hashPassword(SEED_ACCOUNTS.supervisorPassword);
    await tx
      .insert(supervisor)
      .values({ id: 1, passwordHash: supervisorHash, passwordChangedAt: new Date() })
      .onConflictDoUpdate({
        target: supervisor.id,
        set: { passwordHash: supervisorHash, passwordChangedAt: new Date() },
      });

    await seedLoginAttempts(tx);
  });
}

/** g02 at 4 failures (the next wrong password locks it) and glocked locked for 15 minutes. */
export async function seedLoginAttempts(db: Pick<Db, "insert">): Promise<void> {
  const attempts = [
    { identifierKey: "g02", failedCount: 4, lockedUntil: null },
    {
      identifierKey: "glocked",
      failedCount: 5,
      lockedUntil: sql`now() + make_interval(mins => ${LOCK_MINUTES})`,
    },
  ];
  for (const row of attempts) {
    await db
      .insert(guardLoginAttempts)
      .values({ ...row, lastFailedAt: sql`now()` })
      .onConflictDoUpdate({
        target: guardLoginAttempts.identifierKey,
        set: {
          failedCount: row.failedCount,
          lockedUntil: row.lockedUntil,
          lastFailedAt: sql`now()`,
        },
      });
  }
}

// `npm run db:seed -w backend`
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const handle = createDb(requireDatabaseUrl());
  try {
    await seed(handle.db);
    console.log("Seeded: g01, g02 (4 failures), glocked (locked 15 min), supervisor.");
  } finally {
    await handle.close();
  }
}
