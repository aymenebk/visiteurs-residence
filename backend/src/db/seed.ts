// Development seed — the accounts of specs/001-auth-rbac/quickstart.md, identical to the mock's.
// Never for production: the first real Responsable password is set by the CLI of feature 004.
import { fileURLToPath } from "node:url";

import { eq, sql } from "drizzle-orm";

import { hashPassword } from "../auth/hashing.js";
import { createDb, requireDatabaseUrl, type Db } from "./client.js";
import { guardLoginAttempts, guards, supervisor, vehicles, visits } from "./schema.js";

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
    await seedVehicles(tx);
  });
}

/**
 * The two plates of the 002 mock (contracts/rules-and-errors.md, "Mock extension"):
 * 1234567.123.16 known, exited, 3 past visits; 7654321.456.16 currently inside. Added once.
 */
export async function seedVehicles(db: Pick<Db, "insert" | "select">): Promise<void> {
  const [g01] = await db.select({ id: guards.id }).from(guards).where(eq(guards.identifier, "g01"));
  if (!g01) return;
  const add = async (plate: string) => {
    const [vehicle] = await db
      .insert(vehicles)
      .values({ plate, plateNonstandard: false })
      .onConflictDoNothing()
      .returning({ id: vehicles.id });
    return vehicle?.id; // undefined when already seeded
  };
  const visit = (
    vehicleId: string,
    daysAgo: number,
    bloc: number,
    apartment: number,
    open = false,
  ) => ({
    vehicleId,
    bloc,
    apartment,
    entryGuardId: g01.id,
    enteredAt: sql`now() - make_interval(days => ${daysAgo})`,
    entryCapturedAt: sql`now() - make_interval(days => ${daysAgo})`,
    entrySentAt: sql`now() - make_interval(days => ${daysAgo})`,
    entryOffline: false,
    entryWithoutPhoto: true,
    ...(!open && {
      exitGuardId: g01.id,
      exitedAt: sql`now() - make_interval(days => ${daysAgo}) + interval '2 hours'`,
      exitCapturedAt: sql`now() - make_interval(days => ${daysAgo}) + interval '2 hours'`,
      exitSentAt: sql`now() - make_interval(days => ${daysAgo}) + interval '2 hours'`,
      exitOffline: false,
      exitWithoutPhoto: true,
    }),
  });

  const known = await add("1234567.123.16");
  if (known) {
    await db
      .insert(visits)
      .values([visit(known, 30, 3, 8), visit(known, 14, 5, 12), visit(known, 2, 5, 12)]);
  }
  const present = await add("7654321.456.16");
  if (present) await db.insert(visits).values(visit(present, 0, 9, 41, true));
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
    console.log("Seeded: g01, g02 (4 failures), glocked (locked 15 min), supervisor, 2 plates.");
  } finally {
    await handle.close();
  }
}
