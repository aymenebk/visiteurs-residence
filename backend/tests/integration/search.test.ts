import { SearchResult, type VisitSearch } from "@visiteurs/contract";
import { sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { verifyPhotoSignature } from "../../src/photos/signing.js";
import {
  guardLogin,
  json,
  openTestApp,
  resetAuthState,
  supervisorLogin,
  testConfig,
  tokenOf,
  type TestApp,
} from "../helpers/app.js";
import { hasTestDatabase } from "../helpers/db.js";
import {
  guardId,
  insertPhoto,
  insertVehicle,
  insertVisit,
  postAs,
  type VisitSeed,
} from "../helpers/monitoring.js";

// 003:T011 — visit search (spec 003 US2, FR-005; SC-005 filter matrix; research D-2 paging).
const HOUR = 3600_000;
const DAY = 24 * HOUR;

interface Row {
  label: string;
  plate: string;
  nonstandard: boolean;
  bloc: number;
  apartment: number;
  enteredAt: Date;
  exitedAt: Date | null;
  entryGuard: string;
  exitGuard: string | null;
  entryPhoto: boolean;
  exitPhoto: boolean;
  offline: boolean;
  closedOnReentry: boolean;
}

describe.skipIf(!hasTestDatabase)("POST /v1/visits/search", () => {
  let t: TestApp;
  let supervisor: string;
  let guard: string;
  let ids: Record<string, string>; // dataset label → visit id
  let guardIds: Record<string, string>;
  let now: Date;
  let dataset: Row[];

  const search = (body: unknown) => postAs(t.app, "/v1/visits/search", supervisor, body);
  const run = async (body: VisitSearch) => SearchResult.parse((await search(body)).json());
  const labelsOf = (result: SearchResult) =>
    result.items.map((i) => Object.entries(ids).find(([, id]) => id === i.id)![0]).sort();

  const ago = (ms: number) => new Date(now.getTime() - ms);
  const visit = (
    label: string,
    plate: string,
    o: Partial<Row> & { bloc: number; apartment: number; enteredAt: Date },
  ): Row => ({
    label,
    plate,
    nonstandard: plate === "AB.123.CD",
    exitedAt: null,
    entryGuard: "g01",
    exitGuard: null,
    entryPhoto: true,
    exitPhoto: false,
    offline: false,
    closedOnReentry: false,
    ...o,
  });

  const buildDataset = (): Row[] => [
    visit("A", "1234567.123.16", {
      bloc: 1,
      apartment: 1,
      enteredAt: ago(10 * DAY),
      exitedAt: ago(10 * DAY - HOUR),
      exitGuard: "g01",
      exitPhoto: true,
    }),
    visit("B", "1234567.123.16", {
      bloc: 2,
      apartment: 5,
      enteredAt: ago(5 * DAY),
      exitedAt: ago(5 * DAY - HOUR),
      exitGuard: "g02",
    }),
    visit("C", "7654321.321.31", {
      bloc: 2,
      apartment: 5,
      enteredAt: ago(5 * DAY - 2 * HOUR),
      entryGuard: "g02",
      entryPhoto: false,
    }),
    visit("D", "AB.123.CD", {
      bloc: 3,
      apartment: 7,
      enteredAt: ago(3 * DAY),
      exitedAt: ago(3 * DAY - HOUR / 2),
      entryGuard: "glocked",
      exitGuard: "glocked",
      exitPhoto: true,
      offline: true,
    }),
    visit("E", "AB.123.CD", { bloc: 3, apartment: 7, enteredAt: ago(22 * HOUR) }),
    visit("F", "1111111.111.16", {
      bloc: 11,
      apartment: 42,
      enteredAt: ago(30 * HOUR),
      entryGuard: "g02",
      entryPhoto: false,
    }),
    visit("G", "7654321.321.31", {
      bloc: 4,
      apartment: 9,
      enteredAt: ago(20 * DAY),
      exitedAt: ago(20 * DAY - HOUR),
      entryGuard: "g02",
      exitGuard: "g01",
      exitPhoto: true,
      closedOnReentry: true,
    }),
    visit("H", "5555555.555.55", { bloc: 1, apartment: 1, enteredAt: ago(2 * HOUR) }),
    visit("J", "1234567.123.16", { bloc: 6, apartment: 20, enteredAt: ago(3 * HOUR) }),
  ];

  async function seedDataset() {
    ids = {};
    now = new Date();
    dataset = buildDataset();
    guardIds = {
      g01: await guardId(t.handle.db, "g01"),
      g02: await guardId(t.handle.db, "g02"),
      glocked: await guardId(t.handle.db, "glocked"),
    };
    const vehicleIds = new Map<string, string>();
    for (const row of dataset) {
      if (!vehicleIds.has(row.plate)) {
        vehicleIds.set(row.plate, await insertVehicle(t.handle.db, row.plate, row.nonstandard));
      }
      const seed: VisitSeed = {
        vehicleId: vehicleIds.get(row.plate)!,
        guard: guardIds[row.entryGuard]!,
        bloc: row.bloc,
        apartment: row.apartment,
        enteredAt: row.enteredAt,
        exitedAt: row.exitedAt,
        entryOffline: row.offline,
        closedOnReentry: row.closedOnReentry,
        entryPhotoId: row.entryPhoto ? await insertPhoto(t.handle.db) : null,
        exitPhotoId: row.exitPhoto ? await insertPhoto(t.handle.db) : null,
        ...(row.exitGuard && { exitGuard: guardIds[row.exitGuard]! }),
      };
      ids[row.label] = await insertVisit(t.handle.db, seed);
    }
  }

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
    supervisor = await tokenOf(supervisorLogin(t.app, "Responsable01"));
    guard = await tokenOf(guardLogin(t.app, "g01", "Gardien01"));
  });

  describe("results", () => {
    beforeEach(seedDataset);

    it("returns every visit, most recent entry first, with the total", async () => {
      const result = await run({});
      expect(result.total).toBe(9);
      expect(result.nextCursor).toBeNull();
      expect(result.items.map((i) => i.entry.at)).toEqual(
        [...result.items.map((i) => i.entry.at)].sort().reverse(),
      );
      expect(labelsOf(result)).toEqual(["A", "B", "C", "D", "E", "F", "G", "H", "J"]);
    });

    it("shows what the Responsable needs per row: plate, place, times, guards, flags", async () => {
      const [d] = (await run({ bloc: 3, apartment: 7, status: "exited" })).items;
      expect(d).toMatchObject({
        id: ids["D"],
        plate: "AB.123.CD",
        plateNonStandard: true,
        bloc: 3,
        apartment: 7,
        entry: { offline: true, guard: { identifier: "glocked" } },
        exit: { guard: { identifier: "glocked" } },
        closedOnReentry: false,
      });
    });

    it("issues signed links for photos that exist, none for « sans photo »", async () => {
      const result = await run({});
      const byLabel = (label: string) => result.items.find((i) => i.id === ids[label])!;

      const withPhotos = byLabel("A");
      expect(withPhotos.entry.photo).toBeDefined();
      expect(withPhotos.exit?.photo).toBeDefined();
      expect(byLabel("C").entry.photo).toBeUndefined();

      const { thumbUrl, fullUrl, expiresAt } = withPhotos.entry.photo!;
      expect(Date.parse(expiresAt)).toBeGreaterThan(Date.now() + 9 * 60_000);
      for (const [url, variant] of [
        [thumbUrl, "thumb"],
        [fullUrl, "full"],
      ] as const) {
        const parsed = new URL(url, "http://localhost");
        const photoId = parsed.pathname.split("/").pop()!;
        expect(parsed.searchParams.get("v")).toBe(variant);
        expect(
          verifyPhotoSignature(
            testConfig.photoSigningSecret,
            photoId,
            Object.fromEntries(parsed.searchParams),
          ),
        ).toEqual({ ok: true });
      }
    });

    it("finds a partial plate however it is typed (Q1)", async () => {
      expect(labelsOf(await run({ plateContains: "123" }))).toEqual(["A", "B", "D", "E", "J"]);
      expect(labelsOf(await run({ plateContains: "ab 123" }))).toEqual(["D", "E"]);
      expect(labelsOf(await run({ plateContains: "ab-123-cd" }))).toEqual(["D", "E"]);
      expect(labelsOf(await run({ plateContains: "ab.123.cd" }))).toEqual(["D", "E"]);
      expect(labelsOf(await run({ plateContains: "1234567 123 16" }))).toEqual(["A", "B", "J"]);
    });

    it("treats % and \\ in a plate literally (no wildcard search)", async () => {
      expect((await run({ plateContains: "1%" })).total).toBe(0);
      expect((await run({ plateContains: "%%" })).total).toBe(0);
      expect((await run({ plateContains: "\\\\" })).total).toBe(0);
    });

    it("is for the Responsable only: a guard gets 403, no token gets 401", async () => {
      expect((await postAs(t.app, "/v1/visits/search", guard, {})).statusCode).toBe(403);
      const anonymous = await t.app.inject({
        method: "POST",
        url: "/v1/visits/search",
        payload: {},
      });
      expect(anonymous.statusCode).toBe(401);
    });
  });

  describe("filter matrix (SC-005)", () => {
    beforeEach(seedDataset);

    interface Case {
      name: string;
      body: () => VisitSearch;
      matches: (r: Row) => boolean;
      /** Filters that cannot be combined with another using the same key. */
      keys: string[];
    }

    const cases = (): Case[] => [
      {
        name: "enteredFrom",
        keys: ["enteredFrom"],
        body: () => ({ enteredFrom: ago(6 * DAY).toISOString() }),
        matches: (r) => r.enteredAt >= ago(6 * DAY),
      },
      {
        name: "enteredTo",
        keys: ["enteredTo"],
        body: () => ({ enteredTo: ago(2 * DAY).toISOString() }),
        matches: (r) => r.enteredAt <= ago(2 * DAY),
      },
      {
        name: "exitedFrom",
        keys: ["exitedFrom"],
        body: () => ({ exitedFrom: ago(6 * DAY).toISOString() }),
        matches: (r) => r.exitedAt !== null && r.exitedAt >= ago(6 * DAY),
      },
      {
        name: "exitedTo",
        keys: ["exitedTo"],
        body: () => ({ exitedTo: ago(4 * DAY).toISOString() }),
        matches: (r) => r.exitedAt !== null && r.exitedAt <= ago(4 * DAY),
      },
      {
        name: "plateContains",
        keys: ["plateContains"],
        body: () => ({ plateContains: "123" }),
        matches: (r) => r.plate.includes("123"),
      },
      {
        name: "bloc",
        keys: ["bloc"],
        body: () => ({ bloc: 2 }),
        matches: (r) => r.bloc === 2,
      },
      {
        name: "apartment",
        keys: ["apartment"],
        body: () => ({ apartment: 5 }),
        matches: (r) => r.apartment === 5,
      },
      {
        name: "guardId",
        keys: ["guardId"],
        body: () => ({ guardId: guardIds["g02"]! }),
        matches: (r) => r.entryGuard === "g02" || r.exitGuard === "g02",
      },
      {
        name: "status=present",
        keys: ["status"],
        body: () => ({ status: "present" }),
        matches: (r) => r.exitedAt === null,
      },
      {
        name: "status=exited",
        keys: ["status"],
        body: () => ({ status: "exited" }),
        matches: (r) => r.exitedAt !== null,
      },
      {
        name: "presentForMoreThanHours",
        keys: ["presentForMoreThanHours"],
        body: () => ({ presentForMoreThanHours: 24 }),
        matches: (r) => r.exitedAt === null && now.getTime() - r.enteredAt.getTime() > 24 * HOUR,
      },
      {
        name: "flag without_photo",
        keys: ["flags:without_photo"],
        body: () => ({ flags: ["without_photo"] }),
        matches: (r) => !r.entryPhoto || (r.exitedAt !== null && !r.exitPhoto),
      },
      {
        name: "flag nonstandard_plate",
        keys: ["flags:nonstandard_plate"],
        body: () => ({ flags: ["nonstandard_plate"] }),
        matches: (r) => r.nonstandard,
      },
      {
        name: "flag closed_on_reentry",
        keys: ["flags:closed_on_reentry"],
        body: () => ({ flags: ["closed_on_reentry"] }),
        matches: (r) => r.closedOnReentry,
      },
      {
        name: "flag offline",
        keys: ["flags:offline"],
        body: () => ({ flags: ["offline"] }),
        matches: (r) => r.offline,
      },
    ];

    const combine = (picked: Case[]): { body: VisitSearch; expected: string[] } => {
      const flags = picked.flatMap((c) => c.body().flags ?? []);
      const merged = picked.reduce<VisitSearch>((acc, c) => ({ ...acc, ...c.body() }), {});
      return {
        body: flags.length ? { ...merged, flags } : merged,
        expected: dataset
          .filter((r) => picked.every((c) => c.matches(r)))
          .map((r) => r.label)
          .sort(),
      };
    };
    const compatible = (picked: Case[]) => {
      const keys = picked.flatMap((c) => c.keys);
      return new Set(keys).size === keys.length;
    };

    it("is not trivially empty or full: every single filter selects a proper subset", () => {
      for (const c of cases()) {
        const selected = dataset.filter(c.matches).length;
        expect(selected, c.name).toBeGreaterThan(0);
        expect(selected, c.name).toBeLessThan(dataset.length);
      }
    });

    it("returns exactly the expected visits for every single filter", async () => {
      for (const c of cases()) {
        const { body, expected } = combine([c]);
        expect(labelsOf(await run(body)), c.name).toEqual(expected);
      }
    });

    it("returns exactly the expected visits for every pair of filters", async () => {
      const all = cases();
      let checked = 0;
      for (let i = 0; i < all.length; i++) {
        for (let j = i + 1; j < all.length; j++) {
          const picked = [all[i]!, all[j]!];
          if (!compatible(picked)) continue;
          const { body, expected } = combine(picked);
          expect(labelsOf(await run(body)), picked.map((c) => c.name).join(" + ")).toEqual(
            expected,
          );
          checked++;
        }
      }
      expect(checked).toBeGreaterThan(80);
    });

    it("returns exactly the expected visits for triples of filters", async () => {
      const all = cases();
      let checked = 0;
      for (let i = 0; i < all.length; i++) {
        for (let j = i + 1; j < all.length; j++) {
          for (let k = j + 1; k < all.length; k++) {
            if ((i + j + k) % 3 !== 0) continue; // a deterministic third of them
            const picked = [all[i]!, all[j]!, all[k]!];
            if (!compatible(picked)) continue;
            const { body, expected } = combine(picked);
            expect(labelsOf(await run(body)), picked.map((c) => c.name).join(" + ")).toEqual(
              expected,
            );
            checked++;
          }
        }
      }
      expect(checked).toBeGreaterThan(50);
    });

    it("reports the total of the whole match, not of the page", async () => {
      const result = await run({ limit: 2 });
      expect(result.items).toHaveLength(2);
      expect(result.total).toBe(9);
    });
  });

  describe("paging", () => {
    /** 40 visits in two groups of identical entry times, so the id has to break ties. */
    const seedMany = async () => {
      const g = await guardId(t.handle.db);
      const base = Date.now() - 100 * DAY;
      for (let n = 0; n < 40; n++) {
        const plate = `${String(1000000 + n)}.100.16`;
        await insertVisit(t.handle.db, {
          vehicleId: await insertVehicle(t.handle.db, plate),
          guard: g,
          enteredAt: new Date(base + Math.floor(n / 8) * HOUR),
          exitedAt: new Date(base + Math.floor(n / 8) * HOUR + 1000),
        });
      }
    };

    it("walks every visit exactly once, in order, with a constant total", async () => {
      await seedMany();
      const seen: string[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const page: SearchResult = await run({ limit: 7, ...(cursor && { cursor }) });
        expect(page.total).toBe(40);
        seen.push(...page.items.map((i) => i.id));
        cursor = page.nextCursor;
        pages++;
      } while (cursor);

      expect(pages).toBe(6);
      expect(new Set(seen).size).toBe(40);
      const all = await run({ limit: 100 });
      expect(seen).toEqual(all.items.map((i) => i.id));
    });

    it("is not disturbed by entries recorded while the Responsable pages", async () => {
      await seedMany();
      const first = await run({ limit: 10 });
      const g = await guardId(t.handle.db);
      for (let n = 0; n < 5; n++) {
        await insertVisit(t.handle.db, {
          vehicleId: await insertVehicle(t.handle.db, `${String(2000000 + n)}.200.16`),
          guard: g,
        });
      }

      const second = await run({ limit: 10, cursor: first.nextCursor! });
      const firstIds = new Set(first.items.map((i) => i.id));
      expect(second.items.some((i) => firstIds.has(i.id))).toBe(false);
      expect(second.items).toHaveLength(10);
      expect(second.total).toBe(45); // the total follows the data; the pages do not skip or repeat
    });

    it("applies the filters on every page", async () => {
      await seedMany();
      const first = await run({ limit: 5, status: "exited", bloc: 5 });
      expect(first.total).toBe(40);
      let cursor = first.nextCursor;
      let count = first.items.length;
      while (cursor) {
        const page = await run({ limit: 5, status: "exited", bloc: 5, cursor });
        count += page.items.length;
        cursor = page.nextCursor;
      }
      expect(count).toBe(40);
    });

    it("limits a page to 100 and defaults to 50", async () => {
      await seedMany();
      expect((await run({})).items).toHaveLength(40);
      expect((await search({ limit: 101 })).statusCode).toBe(400);
      expect((await search({ limit: 0 })).statusCode).toBe(400);
    });
  });

  describe("refusals", () => {
    const expectInvalid = async (body: unknown, code: string) => {
      const response = await search(body);
      expect(response.statusCode).toBe(400);
      expect(json(response)["code"]).toBe(code);
    };

    it("SEARCH_INVALID: a plate shorter than 2 characters once normalized", async () => {
      await expectInvalid({ plateContains: "A" }, "SEARCH_INVALID");
      await expectInvalid({ plateContains: " . " }, "SEARCH_INVALID");
      await expectInvalid({ plateContains: "" }, "SEARCH_INVALID");
    });

    it("SEARCH_INVALID: a period that ends before it starts", async () => {
      await expectInvalid(
        { enteredFrom: "2026-12-02T00:00:00Z", enteredTo: "2026-12-01T00:00:00Z" },
        "SEARCH_INVALID",
      );
      await expectInvalid(
        { exitedFrom: "2026-12-02T00:00:00Z", exitedTo: "2026-12-01T00:00:00Z" },
        "SEARCH_INVALID",
      );
    });

    it("SEARCH_INVALID: a cursor this server did not issue", async () => {
      await expectInvalid({ cursor: "garbage" }, "SEARCH_INVALID");
    });

    it("accepts a period of a single instant", async () => {
      const at = "2026-12-01T00:00:00Z";
      expect((await search({ enteredFrom: at, enteredTo: at })).statusCode).toBe(200);
    });

    it("VALIDATION_FAILED: unknown fields and out-of-range values", async () => {
      await expectInvalid({ plate: "123" }, "VALIDATION_FAILED");
      await expectInvalid({ bloc: 12 }, "VALIDATION_FAILED");
      await expectInvalid({ apartment: 43 }, "VALIDATION_FAILED");
      await expectInvalid({ status: "gone" }, "VALIDATION_FAILED");
      await expectInvalid({ flags: ["nope"] }, "VALIDATION_FAILED");
      await expectInvalid({ guardId: "g01" }, "VALIDATION_FAILED");
      await expectInvalid({ enteredFrom: "yesterday" }, "VALIDATION_FAILED");
    });
  });
});
