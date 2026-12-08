// Feature 003 routes of the mock (003:T009): dashboard summary, search, vehicle history, photos,
// deletions and « À vérifier ». It reads and edits 002's data (mock/visits.ts), so what a guard
// records through the guard endpoints shows up here, and the summary version moves with it.
//
// Seed (added to 002's, after it): ~200 visits over 60 days across the 11 Blocs and guards
// g01–g03, a vehicle present for 30 h, sample photos, and flagged items of every review type,
// including `offline_clock_drift` and `sync_quarantined` (so the screens exist before 005).
import { createHash, createHmac, randomUUID } from "node:crypto";

import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import {
  ResolveReviewItemRequest,
  ReviewItemsQuery,
  VisitSearch,
  type ReviewItem,
  type SearchResult,
  type VehicleHistory,
  type VisitWithPhotos,
} from "../src/monitoring";
import { normalizePlate } from "../src/plates";
import { toFastifyPath } from "../src/permissions";
import { routes } from "../src/routes";
import { sendProblem } from "./problem";
import type { MockState } from "./state";
import type { VisitsData } from "./visits";
import { reply200 } from "./validate";

type VisitRow = VisitsData["visits"][number];
type MovementRow = VisitRow["entry"];
type Side = "entry" | "exit";

/** Shown by the photo route: a 1×1 JPEG, standing for every sample photo. */
const SAMPLE_JPEG = Buffer.from(
  "/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////wgALCAABAAEBAREA/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxA=",
  "base64",
);
const PHOTO_LINK_SECONDS = 10 * 60; // signed links last 10 minutes (research 003)
const SIGNING_SECRET = "mock-photo-signing-secret";
const DEFAULT_PAGE = 50;
/** RESIDENCE_TIMEZONE of the mock: Africa/Algiers, UTC+1 all year. */
const RESIDENCE_OFFSET_MS = 3600_000;
const HOUR = 3600_000;
const DAY = 24 * HOUR;

/** A deterministic UUID derived from a label (review items keep the same id between calls). */
function stableUuid(label: string): string {
  const h = createHash("sha256").update(label).digest("hex");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** Small deterministic generator, so the seed is the same after every reset. */
function lcg(seed: number): () => number {
  let x = seed;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 2 ** 32;
  };
}

interface Flag {
  id: string;
  type: ReviewItem["type"];
  createdAt: number;
  ref: ReviewItem["ref"];
}

/** The visits a search matches, most recent first (shared by the search and the exports mock). */
export function filterVisits(data: VisitsData, f: VisitSearch, now: number): VisitRow[] {
  const ms = (value: string | undefined) => (value === undefined ? undefined : Date.parse(value));
  const enteredFrom = ms(f.enteredFrom);
  const enteredTo = ms(f.enteredTo);
  const exitedFrom = ms(f.exitedFrom);
  const exitedTo = ms(f.exitedTo);
  const needle = f.plateContains ? normalizePlate(f.plateContains).replace(/\./g, "") : "";
  const flagSet = new Set(f.flags ?? []);
  return data.visits
    .filter((v) => {
      const vehicle = data.vehicleById(v.vehicleId)!;
      if (enteredFrom !== undefined && v.entry.at < enteredFrom) return false;
      if (enteredTo !== undefined && v.entry.at > enteredTo) return false;
      if (exitedFrom !== undefined && (v.exit === null || v.exit.at < exitedFrom)) return false;
      if (exitedTo !== undefined && (v.exit === null || v.exit.at > exitedTo)) return false;
      if (needle && !vehicle.plate.replace(/\./g, "").includes(needle)) return false;
      if (f.bloc !== undefined && v.bloc !== f.bloc) return false;
      if (f.apartment !== undefined && v.apartment !== f.apartment) return false;
      if (f.guardId && v.entry.guardId !== f.guardId && v.exit?.guardId !== f.guardId) {
        return false;
      }
      if (f.status === "present" && v.exit !== null) return false;
      if (f.status === "exited" && v.exit === null) return false;
      if (
        f.presentForMoreThanHours !== undefined &&
        (v.exit !== null || now - v.entry.at <= f.presentForMoreThanHours * HOUR)
      ) {
        return false;
      }
      if (flagSet.has("without_photo") && !(v.entry.withoutPhoto || v.exit?.withoutPhoto)) {
        return false;
      }
      if (flagSet.has("nonstandard_plate") && !vehicle.nonStandard) return false;
      if (flagSet.has("closed_on_reentry") && !v.closedOnReentry) return false;
      if (flagSet.has("offline") && !(v.entry.offline || v.exit?.offline)) return false;
      return true;
    })
    .sort((a, b) => b.entry.at - a.entry.at || (a.id < b.id ? 1 : -1));
}

export function registerMonitoringRoutes(
  app: FastifyInstance,
  state: MockState,
  data: VisitsData,
): void {
  /** `${visitId}:${side}` → photo id, created when a movement with a photo is first listed. */
  const photoIds = new Map<string, string>();
  const photoOwner = new Map<string, { visitId: string; side: Side }>();
  const deletedPhotos = new Set<string>();
  const driftVisits = new Set<string>();
  const resolutions = new Map<string, { at: number; note: string | null }>();
  let versionCounter = 0;
  let lastSignature = "";

  const photoIdFor = (visitId: string, side: Side): string => {
    const key = `${visitId}:${side}`;
    let id = photoIds.get(key);
    if (!id) {
      id = randomUUID();
      photoIds.set(key, id);
      photoOwner.set(id, { visitId, side });
    }
    return id;
  };

  const rowOf = (visit: VisitRow, side: Side): MovementRow | null =>
    side === "entry" ? visit.entry : visit.exit;

  const iso = (ms: number) => new Date(ms).toISOString();

  // ---------- seed ----------

  state.onReset(() => {
    photoIds.clear();
    photoOwner.clear();
    deletedPhotos.clear();
    driftVisits.clear();
    resolutions.clear();
    versionCounter += 1;
    lastSignature = "";
    seed();
  });

  function seed(): void {
    if (!state.config.richSeed) return;
    const guards = ["g01", "g02", "g03"].flatMap((id) => {
      const g = state.guards.get(id);
      return g ? [g.id] : [];
    });
    if (guards.length === 0) return;
    const rand = lcg(2026);
    const pick = <T>(items: readonly T[]) => items[Math.floor(rand() * items.length)]!;
    const now = state.now();
    const movement = (at: number, offline = false, withPhoto = rand() < 0.8): MovementRow => ({
      at,
      guardId: pick(guards),
      offline,
      withoutPhoto: !withPhoto,
      hasPhoto: withPhoto,
    });

    const vehicles = Array.from({ length: 22 }, (_, i) =>
      data.addVehicle(`${1000000 + i * 37_131}.${100 + i * 7}.${String(16 + (i % 5))}`, false),
    );
    const odd = data.addVehicle("DZ.99.ABC", true); // non-standard plate, confirmed by the guard
    const foreign = data.addVehicle("AB123CD", true);
    vehicles.push(odd, foreign);

    for (let i = 0; i < 195; i += 1) {
      const vehicle = pick(vehicles);
      const enteredAt = now - (0.2 + rand() * 59.8) * DAY;
      const offline = rand() < 0.05;
      const visit: VisitRow = {
        id: randomUUID(),
        vehicleId: vehicle.id,
        bloc: 1 + Math.floor(rand() * 11),
        apartment: 1 + Math.floor(rand() * 42),
        entry: movement(enteredAt, offline),
        exit: null,
        closedOnReentry: false,
      };
      visit.exit = movement(enteredAt + (0.4 + rand() * 4.6) * HOUR, offline);
      if (rand() < 0.04) visit.closedOnReentry = true;
      data.visits.push(visit);
      if (rand() < 0.12) {
        data.calls.push({
          id: randomUUID(),
          bloc: visit.bloc,
          guardId: visit.entry.guardId,
          at: enteredAt - 3 * 60_000,
        });
      }
    }

    // A vehicle present for 30 hours, for the « présent depuis plus de N heures » filter.
    const long = data.addVehicle("2468013.579.31", false);
    data.visits.push({
      id: randomUUID(),
      vehicleId: long.id,
      bloc: 4,
      apartment: 17,
      entry: movement(now - 30 * HOUR, false, true),
      exit: null,
      closedOnReentry: false,
    });
    // One more inside right now, entered without photo.
    data.visits.push({
      id: randomUUID(),
      vehicleId: pick(vehicles).id,
      bloc: 11,
      apartment: 42,
      entry: movement(now - 20 * 60_000, false, false),
      exit: null,
      closedOnReentry: false,
    });

    // Two offline entries whose phone clock was off.
    for (const visit of data.visits.filter((v) => v.entry.offline).slice(0, 2)) {
      driftVisits.add(visit.id);
    }
    // « Sortie sans entrée » events.
    for (let i = 0; i < 3; i += 1) {
      data.exitWithoutEntry.push({
        id: randomUUID(),
        vehicleId: pick(vehicles).id,
        at: now - (1 + i * 6) * HOUR,
        guardId: pick(guards),
      });
    }
    // Items kept at sync (005): the review screen opens them.
    for (const reason of ["VISIT_ALREADY_OPEN", "ATTRIBUTION_REJECTED"]) {
      const capturedAt = now - 2 * HOUR - 30_000;
      data.quarantined.push({
        id: randomUUID(),
        kind: "entry",
        reason,
        payload: {
          plate: "1234567.123.16",
          bloc: 3,
          apartment: 8,
          capturedAt: iso(capturedAt),
          capturedOffline: true,
        },
        madeById: reason === "ATTRIBUTION_REJECTED" ? null : pick(guards),
        submittedById: pick(guards),
        capturedAt: iso(capturedAt),
        receivedAt: now - 2 * HOUR,
        clockOffsetSeconds: 30,
        hasPhoto: false,
        reviewItemId: randomUUID(),
      });
    }
  }

  // ---------- views ----------

  const identifierOf = (guardId: string) => state.guardById(guardId)?.identifier ?? "";

  const links = (base: string, photoId: string) => {
    const exp = Math.floor(state.now() / 1000) + PHOTO_LINK_SECONDS;
    const url = (v: "thumb" | "full") =>
      `${base}/v1/photos/${photoId}?v=${v}&exp=${exp}&sig=${sign(photoId, v, exp)}`;
    return {
      thumbUrl: url("thumb"),
      fullUrl: url("full"),
      expiresAt: iso(exp * 1000),
    };
  };
  const sign = (photoId: string, v: string, exp: number) =>
    createHmac("sha256", SIGNING_SECRET).update(`${photoId}.${v}.${exp}`).digest("hex");

  function movementView(base: string, visitId: string, side: Side, m: MovementRow) {
    const view = {
      at: iso(m.at),
      guard: { id: m.guardId, identifier: identifierOf(m.guardId) },
      offline: m.offline,
      withoutPhoto: m.withoutPhoto,
      hasPhoto: m.hasPhoto,
    };
    if (m.hasPhoto) return { ...view, photo: links(base, photoIdFor(visitId, side)) };
    if (deletedPhotos.has(`${visitId}:${side}`)) return { ...view, photoDeleted: true };
    return view;
  }

  function visitView(base: string, v: VisitRow): VisitWithPhotos {
    const vehicle = data.vehicleById(v.vehicleId)!;
    return {
      id: v.id,
      vehicleId: v.vehicleId,
      plate: vehicle.plate,
      plateNonStandard: vehicle.nonStandard,
      bloc: v.bloc,
      apartment: v.apartment,
      entry: movementView(base, v.id, "entry", v.entry),
      exit: v.exit ? movementView(base, v.id, "exit", v.exit) : null,
      closedOnReentry: v.closedOnReentry,
    };
  }

  const baseOf = (request: FastifyRequest) =>
    `${request.protocol}://${request.headers.host ?? "localhost"}`;

  // ---------- flagged items ----------

  function flags(): Flag[] {
    const items: Flag[] = [];
    const visitRef = (v: VisitRow) => ({
      visitId: v.id,
      vehicleId: v.vehicleId,
      eventId: null,
      quarantineId: null,
    });
    for (const v of data.visits) {
      const vehicle = data.vehicleById(v.vehicleId);
      const add = (type: Flag["type"], createdAt: number) =>
        items.push({ id: stableUuid(`${type}|${v.id}`), type, createdAt, ref: visitRef(v) });
      if (v.entry.withoutPhoto || v.exit?.withoutPhoto) add("visit_without_photo", v.entry.at);
      if (vehicle?.nonStandard) add("nonstandard_plate", v.entry.at);
      if (v.closedOnReentry) add("closed_on_reentry", v.exit?.at ?? v.entry.at);
      if (driftVisits.has(v.id)) add("offline_clock_drift", v.entry.at);
    }
    for (const e of data.exitWithoutEntry) {
      items.push({
        id: stableUuid(`exit_without_entry|${e.id}`),
        type: "exit_without_entry",
        createdAt: e.at,
        ref: { visitId: null, vehicleId: e.vehicleId, eventId: e.id, quarantineId: null },
      });
    }
    for (const q of data.quarantined) {
      items.push({
        // The id 005's detail endpoint gives as `reviewItemId`, so « À vérifier » opens the item.
        id: q.reviewItemId,
        type: "sync_quarantined",
        createdAt: q.receivedAt,
        ref: { visitId: null, vehicleId: null, eventId: null, quarantineId: q.id },
      });
    }
    return items.sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1));
  }

  const reviewView = (f: Flag): ReviewItem => {
    const resolution = resolutions.get(f.id);
    return {
      id: f.id,
      type: f.type,
      createdAt: iso(f.createdAt),
      resolvedAt: resolution ? iso(resolution.at) : null,
      note: resolution?.note ?? null,
      ref: f.ref,
    };
  };

  const openReviewCount = () => flags().filter((f) => !resolutions.has(f.id)).length;

  // ---------- version (ETag) ----------

  /** Moves whenever a visit, an exit, a deletion or a resolution changes what the summary says. */
  function version(): string {
    const signature = JSON.stringify([
      data.visits.length,
      data.visits.filter((v) => v.exit !== null).length,
      data.exitWithoutEntry.length,
      data.quarantined.length,
      data.vehicles.size,
      deletedPhotos.size,
      resolutions.size,
    ]);
    if (signature !== lastSignature) {
      lastSignature = signature;
      versionCounter += 1;
    }
    return String(versionCounter);
  }

  // ---------- routes ----------

  app.get(`/v1${toFastifyPath(routes.getMonitoringSummary.path)}`, (request, reply) => {
    const v = version();
    const etag = JSON.stringify(v);
    void reply.header("ETag", etag);
    if (request.headers["if-none-match"] === etag) return reply.code(304).send();
    const startOfDay =
      Math.floor((state.now() + RESIDENCE_OFFSET_MS) / DAY) * DAY - RESIDENCE_OFFSET_MS;
    return reply200(reply, routes.getMonitoringSummary, {
      version: v,
      presentCount: data.visits.filter((x) => x.exit === null).length,
      entriesToday: data.visits.filter((x) => x.entry.at >= startOfDay).length,
      reviewOpenCount: openReviewCount(),
    });
  });

  const searchInvalid = (reply: FastifyReply, message: string) =>
    sendProblem(reply, 400, "SEARCH_INVALID", { fields: [{ path: "", message }] });

  app.post(`/v1${toFastifyPath(routes.searchVisits.path)}`, (request, reply) => {
    const parsed = VisitSearch.safeParse(request.body ?? {});
    if (!parsed.success) {
      return sendProblem(reply, 400, "SEARCH_INVALID", {
        fields: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      });
    }
    const f = parsed.data;
    const ms = (iso: string | undefined) => (iso === undefined ? undefined : Date.parse(iso));
    const enteredFrom = ms(f.enteredFrom);
    const enteredTo = ms(f.enteredTo);
    const exitedFrom = ms(f.exitedFrom);
    const exitedTo = ms(f.exitedTo);
    if (
      (enteredFrom !== undefined && enteredTo !== undefined && enteredTo < enteredFrom) ||
      (exitedFrom !== undefined && exitedTo !== undefined && exitedTo < exitedFrom)
    ) {
      return searchInvalid(reply, "to is before from");
    }
    let after: { at: number; id: string } | undefined;
    if (f.cursor) {
      try {
        after = JSON.parse(Buffer.from(f.cursor, "base64url").toString("utf8")) as {
          at: number;
          id: string;
        };
        if (typeof after.at !== "number" || typeof after.id !== "string") throw new Error();
      } catch {
        return searchInvalid(reply, "cursor is not valid");
      }
    }

    const matches = filterVisits(data, f, state.now());

    const rest = after
      ? matches.filter((v) => v.entry.at < after.at || (v.entry.at === after.at && v.id < after.id))
      : matches;
    const limit = f.limit ?? DEFAULT_PAGE;
    const page = rest.slice(0, limit);
    const last = page.at(-1);
    const base = baseOf(request);
    const result: SearchResult = {
      total: matches.length,
      items: page.map((v) => visitView(base, v)),
      nextCursor:
        rest.length > limit && last
          ? Buffer.from(JSON.stringify({ at: last.entry.at, id: last.id })).toString("base64url")
          : null,
    };
    return reply200(reply, routes.searchVisits, result);
  });

  const vehicleFromParams = (request: FastifyRequest, reply: FastifyReply) => {
    const id = (request.params as { vehicleId?: string }).vehicleId ?? "";
    const vehicle = data.vehicleById(id);
    if (!vehicle) void sendProblem(reply, 404, "VEHICLE_NOT_FOUND");
    return vehicle;
  };

  app.get(`/v1${toFastifyPath(routes.getVehicleHistory.path)}`, (request, reply) => {
    const vehicle = vehicleFromParams(request, reply);
    if (!vehicle) return reply;
    const base = baseOf(request);
    const visits = data.visits
      .filter((v) => v.vehicleId === vehicle.id)
      .sort((a, b) => b.entry.at - a.entry.at);
    const blocs = new Set(visits.map((v) => v.bloc));
    const calls = data.calls
      .filter((c) =>
        visits.some((v) => c.bloc === v.bloc && Math.abs(v.entry.at - c.at) < 10 * 60_000),
      )
      .filter((c) => blocs.has(c.bloc))
      .map((c) => ({
        id: c.id,
        at: iso(c.at),
        guard: { id: c.guardId, identifier: identifierOf(c.guardId) },
        bloc: c.bloc,
        reason: null,
      }));
    const history: VehicleHistory = {
      vehicleId: vehicle.id,
      plate: vehicle.plate,
      plateNonStandard: vehicle.nonStandard,
      status: visits.some((v) => v.exit === null) ? "present" : "exited",
      visits: visits.map((v) => visitView(base, v)),
      exitsWithoutEntry: data.exitWithoutEntry
        .filter((e) => e.vehicleId === vehicle.id)
        .map((e) => ({
          id: e.id,
          plate: vehicle.plate,
          at: iso(e.at),
          guard: { id: e.guardId, identifier: identifierOf(e.guardId) },
        })),
      calls,
    };
    return reply200(reply, routes.getVehicleHistory, history);
  });

  function dropVisit(visit: VisitRow): void {
    data.visits = data.visits.filter((v) => v.id !== visit.id);
    for (const side of ["entry", "exit"] as const) {
      const key = `${visit.id}:${side}`;
      const photoId = photoIds.get(key);
      if (photoId) photoOwner.delete(photoId);
      photoIds.delete(key);
      deletedPhotos.delete(key);
    }
    driftVisits.delete(visit.id);
  }

  app.delete(`/v1${toFastifyPath(routes.deleteVehicleHistory.path)}`, (request, reply) => {
    const vehicle = vehicleFromParams(request, reply);
    if (!vehicle) return reply;
    for (const visit of data.visits.filter((v) => v.vehicleId === vehicle.id)) dropVisit(visit);
    data.exitWithoutEntry = data.exitWithoutEntry.filter((e) => e.vehicleId !== vehicle.id);
    data.vehicles.delete(vehicle.plate);
    return reply.code(204).send();
  });

  app.delete(`/v1${toFastifyPath(routes.deleteVisit.path)}`, (request, reply) => {
    const id = (request.params as { visitId?: string }).visitId ?? "";
    const visit = data.visits.find((v) => v.id === id);
    if (!visit) return sendProblem(reply, 404, "VISIT_NOT_FOUND");
    dropVisit(visit);
    return reply.code(204).send();
  });

  // Signed link: no bearer token; the signature and its expiry decide (research 003 D-2).
  app.get(`/v1${toFastifyPath(routes.getPhoto.path)}`, (request, reply) => {
    const photoId = (request.params as { photoId?: string }).photoId ?? "";
    const q = request.query as { v?: string; exp?: string; sig?: string };
    const exp = Number(q.exp);
    const valid =
      (q.v === "thumb" || q.v === "full") &&
      Number.isInteger(exp) &&
      exp * 1000 > state.now() &&
      q.sig === sign(photoId, q.v, exp);
    if (!valid) return sendProblem(reply, 403, "SIGNATURE_INVALID");
    const owner = photoOwner.get(photoId);
    const visit = owner && data.visits.find((v) => v.id === owner.visitId);
    const row = visit && owner ? rowOf(visit, owner.side) : null;
    if (!row?.hasPhoto) return sendProblem(reply, 404, "PHOTO_NOT_FOUND");
    return reply
      .code(200)
      .type("image/jpeg")
      .header("Cache-Control", "private, max-age=600")
      .send(SAMPLE_JPEG);
  });

  app.delete(`/v1${toFastifyPath(routes.deletePhoto.path)}`, (request, reply) => {
    const photoId = (request.params as { photoId?: string }).photoId ?? "";
    const owner = photoOwner.get(photoId);
    const visit = owner && data.visits.find((v) => v.id === owner.visitId);
    const row = visit && owner ? rowOf(visit, owner.side) : null;
    if (!owner || !row?.hasPhoto) return sendProblem(reply, 404, "PHOTO_NOT_FOUND");
    row.hasPhoto = false;
    deletedPhotos.add(`${owner.visitId}:${owner.side}`);
    return reply.code(204).send();
  });

  app.get(`/v1${toFastifyPath(routes.listReviewItems.path)}`, (request, reply) => {
    const parsed = ReviewItemsQuery.safeParse(request.query);
    if (!parsed.success) {
      return sendProblem(reply, 400, "VALIDATION_FAILED", {
        fields: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      });
    }
    const wantResolved = parsed.data.status === "resolved";
    const all = flags().filter((f) => resolutions.has(f.id) === wantResolved);
    const offset = parsed.data.cursor ? Number(parsed.data.cursor) : 0;
    if (!Number.isInteger(offset) || offset < 0) {
      return sendProblem(reply, 400, "VALIDATION_FAILED");
    }
    const page = all.slice(offset, offset + DEFAULT_PAGE);
    return reply200(reply, routes.listReviewItems, {
      items: page.map(reviewView),
      nextCursor: offset + DEFAULT_PAGE < all.length ? String(offset + DEFAULT_PAGE) : null,
    });
  });

  app.post(`/v1${toFastifyPath(routes.resolveReviewItem.path)}`, (request, reply) => {
    const id = (request.params as { id?: string }).id ?? "";
    const item = flags().find((f) => f.id === id);
    if (!item) return sendProblem(reply, 404, "REVIEW_ITEM_NOT_FOUND");
    const body = ResolveReviewItemRequest.safeParse(request.body ?? {});
    if (!body.success) return sendProblem(reply, 400, "VALIDATION_FAILED");
    // Idempotent: a second resolve keeps the first time and note.
    if (!resolutions.has(id)) {
      resolutions.set(id, { at: state.now(), note: body.data.note ?? null });
    }
    return reply200(reply, routes.resolveReviewItem, reviewView(item));
  });
}
