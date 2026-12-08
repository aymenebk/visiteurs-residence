// 12-month dataset for the search performance test (003:T003, spec 003 SC-004).
//
//   npm run dataset:generate -w backend -- [--months 12] [--visits-per-day 150] [--vehicles 6000]
//                                          [--seed 42]
// Needs the guards of `npm run db:seed`; refuses to run twice on the same database.
//
// Writes straight to the database named by DATABASE_URL, with set-based SQL (about 55 000 visits in a
// few seconds). The volume is a test-sizing assumption, not a retention rule (spec 003 Assumptions):
// ~150 visits a day for a residence of 11 Blocs × up to 42 apartments.
//
// Shape of the data, so that every filter of the search has something to find:
// - visitors come back at very different rates (a few vehicles account for many visits);
// - 90 % of entries and 70 % of exits have a photo (rows only, no files); the rest are « sans photo »;
// - 3 % of plates are non-standard, 1 % of visits were closed on re-entry, 4 % were recorded offline;
// - the 40 most recent visits and a few old ones are still open (« présent depuis plus de N heures »);
// - the 3 guards (or fewer) already in the database share the entries and exits.
// The review_items triggers of migration 0004 fire as for real data.
import { fileURLToPath } from "node:url";

import { sql } from "drizzle-orm";

import { createDb, requireDatabaseUrl, type Db } from "../src/db/client.js";

export interface DatasetOptions {
  /** Length of the period ending now. */
  months: number;
  visitsPerDay: number;
  /** Distinct vehicles (plates). Must exceed 100: the open visits each need their own. */
  vehicles: number;
  /** Same seed, same data (apart from generated ids). */
  seed: number;
  /** Instant the period ends at; defaults to now. */
  now: Date;
}

export const DEFAULT_DATASET: DatasetOptions = {
  months: 12,
  visitsPerDay: 150,
  vehicles: 6000,
  seed: 42,
  now: new Date(),
};

export interface DatasetSummary {
  vehicles: number;
  visits: number;
  present: number;
  photos: number;
  reviewItems: number;
  seconds: number;
}

const CHUNK = 10_000;
/** The most recent visits left open, on top of the forgotten ones below. */
const OPEN_RECENT = 40;
/** One visit in this many is an old one whose exit was never recorded. */
const FORGOTTEN_EVERY = 6000;

/** Plate of vehicle number `n`: standard `XXXXXXX.XXX.XX`, except every 33rd (3 %), which is not. */
const plateOf = (n: ReturnType<typeof sql>) => sql`CASE WHEN ${n} % 33 = 0
  THEN 'AB.' || ${n}
  ELSE to_char(1000000 + ${n}, 'FM0000000') || '.' || to_char(100 + ${n} % 900, 'FM000')
       || '.' || to_char(1 + ${n} % 58, 'FM00') END`;

export async function generateDataset(
  db: Db,
  overrides: Partial<DatasetOptions> = {},
): Promise<DatasetSummary> {
  const o = { ...DEFAULT_DATASET, ...overrides };
  if (o.vehicles <= 100) throw new Error("--vehicles must be above 100");
  const started = performance.now();

  const spanSeconds = Math.round(o.months * 30.4375 * 86_400);
  const start = new Date(o.now.getTime() - spanSeconds * 1000);
  const total = Math.round(o.months * 30.4375 * o.visitsPerDay);

  await db.transaction(async (tx) => {
    // Pinned to this connection, so the random() draws below are reproducible.
    await tx.execute(sql`SELECT setseed(${o.seed / 1000}::float8)`);

    const guardCount = (await tx.execute<{ n: number }>(sql`SELECT count(*)::int AS n FROM guards`))
      .rows[0]!.n;
    if (guardCount === 0) throw new Error("No guard in the database: run `npm run db:seed` first");

    const already = await tx.execute(sql`SELECT 1 FROM vehicles WHERE plate = ${plateOf(sql`1`)}`);
    if (already.rows.length > 0) {
      throw new Error("A generated dataset is already in this database: use an empty one");
    }

    await tx.execute(sql`
      INSERT INTO vehicles (plate, plate_nonstandard, created_at)
      SELECT ${plateOf(sql`n`)}, n % 33 = 0, ${start.toISOString()}::timestamptz
      FROM generate_series(1, ${o.vehicles}::int) AS n`);

    for (let lo = 1; lo <= total; lo += CHUNK) {
      const hi = Math.min(lo + CHUNK - 1, total);
      await tx.execute(sql`
        WITH g AS (SELECT array_agg(id ORDER BY identifier) AS ids FROM guards),
        base AS (
          SELECT i, gen_random_uuid() AS visit_id,
                 random() AS r_time, random() AS r_vehicle, random() AS r_bloc, random() AS r_apt,
                 random() AS r_entry_photo, random() AS r_exit_photo, random() AS r_entry_guard,
                 random() AS r_exit_guard, random() AS r_duration, random() AS r_offline_in,
                 random() AS r_offline_out, random() AS r_reentry,
                 gen_random_uuid() AS entry_photo, gen_random_uuid() AS exit_photo
          FROM generate_series(${lo}::int, ${hi}::int) AS i
        ),
        calc AS (
          SELECT base.*,
            (i > ${total - OPEN_RECENT}::int OR i % ${FORGOTTEN_EVERY}::int = 0) AS is_open,
            -- vehicles at the top of the numbering are kept for the open visits (one each)
            CASE WHEN i > ${total - OPEN_RECENT}::int THEN ${o.vehicles}::int - (${total}::int - i)
                 WHEN i % ${FORGOTTEN_EVERY}::int = 0 THEN ${o.vehicles}::int - ${OPEN_RECENT}::int - i / ${FORGOTTEN_EVERY}::int
                 ELSE 1 + floor((${o.vehicles}::int - 100) * power(r_vehicle, 2.2))::int END AS vnum,
            least(
              ${start.toISOString()}::timestamptz
                + make_interval(secs => (i::float8 / ${total}) * ${spanSeconds} + (r_time - 0.5) * 1200),
              ${o.now.toISOString()}::timestamptz - interval '1 minute') AS entered_at
          FROM base
        ),
        timed AS (
          SELECT calc.*,
            greatest(entered_at, least(
              entered_at + make_interval(secs => 900 + r_duration * r_duration * 20000),
              ${o.now.toISOString()}::timestamptz - interval '10 seconds')) AS exited_at
          FROM calc
        ),
        with_photos AS (
          SELECT timed.*,
            r_entry_photo < 0.90 AS has_entry_photo,
            NOT is_open AND r_exit_photo < 0.70 AS has_exit_photo
          FROM timed
        ),
        new_photos AS (
          INSERT INTO photos (id, bytes, sha256, width, height, created_at)
          SELECT pid, 400000 + (random() * 900000)::int,
                 decode(md5(pid::text) || md5(reverse(pid::text)), 'hex'), 1600, 1200, at
          FROM (
            SELECT entry_photo AS pid, entered_at AS at FROM with_photos WHERE has_entry_photo
            UNION ALL
            SELECT exit_photo, exited_at FROM with_photos WHERE has_exit_photo
          ) p
          RETURNING id
        )
        INSERT INTO visits (
          id, vehicle_id, bloc, apartment,
          entry_guard_id, entered_at, entry_captured_at, entry_sent_at, entry_offline,
          entry_photo_id, entry_without_photo,
          exit_guard_id, exited_at, exit_captured_at, exit_sent_at, exit_offline,
          exit_photo_id, exit_without_photo, closed_on_reentry)
        SELECT
          w.visit_id, v.id, 1 + floor(r_bloc * 11)::int, 1 + floor(r_apt * 42)::int,
          g.ids[1 + floor(r_entry_guard * cardinality(g.ids))::int], w.entered_at, w.entered_at,
          w.entered_at, r_offline_in < 0.04,
          CASE WHEN has_entry_photo THEN entry_photo END, NOT has_entry_photo,
          CASE WHEN NOT is_open THEN g.ids[1 + floor(r_exit_guard * cardinality(g.ids))::int] END,
          CASE WHEN NOT is_open THEN w.exited_at END,
          CASE WHEN NOT is_open THEN w.exited_at END,
          CASE WHEN NOT is_open THEN w.exited_at END,
          CASE WHEN NOT is_open THEN r_offline_out < 0.04 END,
          CASE WHEN has_exit_photo THEN exit_photo END,
          CASE WHEN NOT is_open THEN NOT has_exit_photo END,
          NOT is_open AND r_reentry < 0.01
        FROM with_photos w
        CROSS JOIN g
        JOIN vehicles v ON v.plate = ${plateOf(sql`w.vnum`)}`);
    }
  });

  await db.execute(sql`ANALYZE vehicles, visits, photos, review_items`);

  const count = async (table: string) =>
    Number(
      (await db.execute<{ n: string }>(sql.raw(`SELECT count(*) AS n FROM ${table}`))).rows[0]!.n,
    );
  return {
    vehicles: await count("vehicles"),
    visits: await count("visits"),
    present: Number(
      (
        await db.execute<{ n: string }>(
          sql`SELECT count(*) AS n FROM visits WHERE exited_at IS NULL`,
        )
      ).rows[0]!.n,
    ),
    photos: await count("photos"),
    reviewItems: await count("review_items"),
    seconds: Math.round((performance.now() - started) / 100) / 10,
  };
}

function parseArgs(argv: string[]): Partial<DatasetOptions> {
  const options: Partial<DatasetOptions> = {};
  const number = (flag: string, value: string | undefined) => {
    const parsed = Number(value);
    if (!Number.isFinite(parsed) || parsed <= 0) throw new Error(`${flag} needs a positive number`);
    return parsed;
  };
  for (let i = 0; i < argv.length; i++) {
    const flag = argv[i]!;
    if (flag === "--months") options.months = number(flag, argv[++i]);
    else if (flag === "--visits-per-day") options.visitsPerDay = number(flag, argv[++i]);
    else if (flag === "--vehicles") options.vehicles = number(flag, argv[++i]);
    else if (flag === "--seed") options.seed = number(flag, argv[++i]);
    else throw new Error(`Unknown option ${flag}`);
  }
  return options;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const options = parseArgs(process.argv.slice(2));
  const handle = createDb(requireDatabaseUrl());
  try {
    const summary = await generateDataset(handle.db, options);
    console.log("Dataset generated:", summary);
  } finally {
    await handle.close();
  }
}
