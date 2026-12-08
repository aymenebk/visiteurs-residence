// Feature 002 routes of the mock (002:T010): lookup, entries, exits, vehicles present, Blocs, calls.
// Same rules and order of checks as the backend (backend/src/visits, calls, blocs) and
// specs/002-vehicle-entry-exit/contracts/rules-and-errors.md, including the three behaviours
// settled on 2026-12-03 (lookup without visit → 404, replay statuses, photo with withoutPhoto).
import { createHash, randomUUID } from "node:crypto";

import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import { isStandardPlate, normalizePlate } from "../src/plates";
import { routes } from "../src/routes";
import {
  PHOTO_MAX_BYTES,
  type EntryRequest,
  type ExitRequest,
  type ExitWithoutEntryEvent,
  type Movement,
  type Visit,
} from "../src/visits";
import { sendProblem } from "./problem";
import type { MockState } from "./state";
import { parseBody, reply200 } from "./validate";

// ---------- in-memory data ----------

interface MovementRow {
  at: number;
  guardId: string;
  offline: boolean;
  withoutPhoto: boolean;
  hasPhoto: boolean;
}

interface VisitRow {
  id: string;
  vehicleId: string;
  bloc: number;
  apartment: number;
  entry: MovementRow;
  exit: MovementRow | null;
  closedOnReentry: boolean;
}

interface VehicleRow {
  id: string;
  plate: string;
  nonStandard: boolean;
}

interface StoredAnswer {
  status: number;
  response: unknown;
}

interface IdempotencyRecord extends StoredAnswer {
  route: string;
  hash: string;
}

/** Bloc representatives in the mock: Bloc 05 has one, the others show « aucun numéro ». */
const MOCK_REPRESENTATIVES: Record<number, { name: string; phone: string }> = {
  5: { name: "Représentant Bloc 05", phone: "0550000005" },
};

/** Plate whose offline items are always quarantined by the mock (005:T011), to test the queue. */
export const SYNC_QUARANTINE_PLATE = "0000000.000.00";

/** An offline item kept for the Responsable (005 `GET /quarantined-items/{id}`). */
export interface QuarantinedRow {
  id: string;
  kind: "entry" | "exit";
  reason: string;
  /** The original request as the phone sent it. */
  payload: Record<string, unknown>;
  /** Author named by the phone; null when that guard is unknown. */
  madeById: string | null;
  submittedById: string;
  capturedAt: string;
  receivedAt: number;
  /** Server clock minus phone clock at send time, in seconds (005 research D-3). */
  clockOffsetSeconds: number;
  hasPhoto: boolean;
  reviewItemId: string;
}

export class VisitsData {
  vehicles = new Map<string, VehicleRow>(); // by normalized plate
  visits: VisitRow[] = [];
  exitWithoutEntry: { id: string; vehicleId: string; at: number; guardId: string }[] = [];
  calls: { id: string; bloc: number; guardId: string; at: number }[] = [];
  quarantined: QuarantinedRow[] = [];
  idempotency = new Map<string, IdempotencyRecord>();

  /**
   * Same seed as the backend's dev seed (backend/src/db/seed.ts): 1234567.123.16 known, exited,
   * 3 past visits (last Bloc 05 / Apt 12); 7654321.456.16 inside since today (Bloc 09 / Apt 41).
   */
  seed(state: MockState): void {
    this.vehicles.clear();
    this.visits = [];
    this.exitWithoutEntry = [];
    this.calls = [];
    this.quarantined = [];
    this.idempotency.clear();
    const g01 = state.guards.get("g01");
    if (!g01) return;
    const day = 24 * 3600 * 1000;
    const now = state.now();
    const movement = (at: number): MovementRow => ({
      at,
      guardId: g01.id,
      offline: false,
      withoutPhoto: true,
      hasPhoto: false,
    });
    const visit = (vehicleId: string, daysAgo: number, bloc: number, apt: number, open = false) => {
      const enteredAt = now - daysAgo * day;
      this.visits.push({
        id: randomUUID(),
        vehicleId,
        bloc,
        apartment: apt,
        entry: movement(enteredAt),
        exit: open ? null : movement(enteredAt + 2 * 3600 * 1000),
        closedOnReentry: false,
      });
    };
    const known = this.addVehicle("1234567.123.16", false);
    visit(known.id, 30, 3, 8);
    visit(known.id, 14, 5, 12);
    visit(known.id, 2, 5, 12);
    const present = this.addVehicle("7654321.456.16", false);
    visit(present.id, 0, 9, 41, true);
  }

  addVehicle(plate: string, nonStandard: boolean): VehicleRow {
    const existing = this.vehicles.get(plate);
    if (existing) return existing;
    const vehicle = { id: randomUUID(), plate, nonStandard };
    this.vehicles.set(plate, vehicle);
    return vehicle;
  }

  vehicleById(id: string): VehicleRow | undefined {
    return [...this.vehicles.values()].find((v) => v.id === id);
  }

  openVisitOf(vehicleId: string): VisitRow | undefined {
    return this.visits.find((v) => v.vehicleId === vehicleId && v.exit === null);
  }
}

// ---------- helpers ----------

/** A rule of rules-and-errors.md broken: problem+json online, 202 Quarantined offline. */
class RuleViolation extends Error {
  constructor(
    readonly code:
      | "VISIT_ALREADY_OPEN"
      | "NO_OPEN_VISIT"
      | "PLATE_NONSTANDARD_UNCONFIRMED"
      | "ATTRIBUTION_REJECTED"
      | "GUARD_INACTIVE"
      | "EXIT_BEFORE_ENTRY",
    readonly openVisit?: VisitRow,
  ) {
    super(code);
  }

  get status(): number {
    return this.code === "VISIT_ALREADY_OPEN" ? 409 : this.code === "NO_OPEN_VISIT" ? 404 : 422;
  }
}

function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, canonical((value as Record<string, unknown>)[k])]),
    );
  }
  return value;
}

/** Same request = same data (key order ignored) and same photo bytes (backend hashRequest). */
function hashRequest(data: unknown, photo?: Buffer): string {
  const hash = createHash("sha256").update(JSON.stringify(canonical(data)));
  if (photo) hash.update(createHash("sha256").update(photo).digest());
  return hash.digest("hex");
}

function isJpeg(data: Buffer): boolean {
  return (
    data.length > 0 &&
    data.length <= PHOTO_MAX_BYTES &&
    data[0] === 0xff &&
    data[1] === 0xd8 &&
    data[2] === 0xff
  );
}

function checkPlate(raw: string, confirmed: boolean): { plate: string; nonStandard: boolean } {
  const plate = normalizePlate(raw);
  const nonStandard = !isStandardPlate(plate);
  if (nonStandard && !confirmed) throw new RuleViolation("PLATE_NONSTANDARD_UNCONFIRMED");
  return { plate, nonStandard };
}

interface ItemParts {
  data: unknown;
  malformed: boolean;
  photo?: Buffer;
  photoTooLarge: boolean;
}

/** One JSON `data` part + an optional JPEG `photo` part ≤ 2 MB (research 002 D-4). */
async function readItemParts(request: FastifyRequest): Promise<ItemParts> {
  const result: ItemParts = { data: undefined, malformed: false, photoTooLarge: false };
  try {
    for await (const part of request.parts({ limits: { fileSize: PHOTO_MAX_BYTES, files: 1 } })) {
      if (part.type === "file") {
        if (part.fieldname !== "photo") {
          await part.toBuffer().catch(() => undefined);
          continue;
        }
        try {
          result.photo = await part.toBuffer();
        } catch (error) {
          if ((error as { code?: string }).code !== "FST_REQ_FILE_TOO_LARGE") throw error;
          result.photoTooLarge = true;
        }
      } else if (part.fieldname === "data") {
        const value = part.value;
        if (typeof value === "string") {
          try {
            result.data = JSON.parse(value);
          } catch {
            result.malformed = true;
          }
        } else {
          result.data = value;
        }
      }
    }
  } catch (error) {
    if ((error as { code?: string }).code !== "FST_REQ_FILE_TOO_LARGE") throw error;
    result.photoTooLarge = true;
  }
  return result;
}

// ---------- routes ----------

export function registerVisitRoutes(app: FastifyInstance, state: MockState): VisitsData {
  const data = new VisitsData();
  state.onReset(() => data.seed(state));

  const identifierOf = (guardId: string) => state.guardById(guardId)?.identifier ?? "";
  const toMovement = (m: MovementRow): Movement => ({
    at: new Date(m.at).toISOString(),
    guard: { id: m.guardId, identifier: identifierOf(m.guardId) },
    offline: m.offline,
    withoutPhoto: m.withoutPhoto,
    hasPhoto: m.hasPhoto,
  });
  const toVisit = (v: VisitRow): Visit => {
    const vehicle = data.vehicleById(v.vehicleId)!;
    return {
      id: v.id,
      vehicleId: v.vehicleId,
      plate: vehicle.plate,
      plateNonStandard: vehicle.nonStandard,
      bloc: v.bloc,
      apartment: v.apartment,
      entry: toMovement(v.entry),
      exit: v.exit ? toMovement(v.exit) : null,
      closedOnReentry: v.closedOnReentry,
    };
  };

  /** Official time: mock clock online, capture time offline (FR-024). */
  const officialTime = (item: { capturedOffline: boolean; capturedAt: string }) =>
    item.capturedOffline ? Date.parse(item.capturedAt) : state.now();

  function registerEntry(item: EntryRequest, authorId: string, hasPhoto: boolean): StoredAnswer {
    const { plate, nonStandard } = checkPlate(item.plate, item.plateNonStandardConfirmed);
    if (item.capturedOffline && plate === SYNC_QUARANTINE_PLATE) {
      throw new RuleViolation("EXIT_BEFORE_ENTRY");
    }
    const open = data.vehicles.get(plate) && data.openVisitOf(data.vehicles.get(plate)!.id);
    if (open) {
      if (!item.closePreviousOpenVisit) throw new RuleViolation("VISIT_ALREADY_OPEN", open);
      if (item.capturedOffline && Date.parse(item.capturedAt) < open.entry.at) {
        throw new RuleViolation("EXIT_BEFORE_ENTRY");
      }
    }
    const vehicle = data.addVehicle(plate, nonStandard);
    if (open) {
      // Closed on re-entry (spec 002 US4): this entry's time, the current guard, no exit photo.
      open.exit = {
        at: item.capturedOffline
          ? Date.parse(item.capturedAt)
          : Math.max(state.now(), open.entry.at),
        guardId: authorId,
        offline: item.capturedOffline,
        withoutPhoto: false,
        hasPhoto: false,
      };
      open.closedOnReentry = true;
    }
    const visit: VisitRow = {
      id: randomUUID(),
      vehicleId: vehicle.id,
      bloc: item.bloc,
      apartment: item.apartment,
      entry: {
        at: officialTime(item),
        guardId: authorId,
        offline: item.capturedOffline,
        withoutPhoto: item.withoutPhoto,
        hasPhoto,
      },
      exit: null,
      closedOnReentry: false,
    };
    data.visits.push(visit);
    return { status: 201, response: toVisit(visit) };
  }

  function registerExit(item: ExitRequest, authorId: string, hasPhoto: boolean): StoredAnswer {
    const { plate, nonStandard } = checkPlate(item.plate, item.plateNonStandardConfirmed);
    if (item.capturedOffline && plate === SYNC_QUARANTINE_PLATE) {
      throw new RuleViolation("EXIT_BEFORE_ENTRY");
    }
    const known = data.vehicles.get(plate);
    const open = known ? data.openVisitOf(known.id) : undefined;
    if (open) {
      if (item.capturedOffline && Date.parse(item.capturedAt) < open.entry.at) {
        throw new RuleViolation("EXIT_BEFORE_ENTRY");
      }
      open.exit = {
        at: item.capturedOffline
          ? Date.parse(item.capturedAt)
          : Math.max(state.now(), open.entry.at),
        guardId: authorId,
        offline: item.capturedOffline,
        withoutPhoto: item.withoutPhoto,
        hasPhoto,
      };
      return { status: 200, response: toVisit(open) };
    }
    if (!item.recordWithoutEntry) throw new RuleViolation("NO_OPEN_VISIT");
    // « Sortie sans entrée » (spec 002 Q2): no visit opened or closed.
    const vehicle = known ?? data.addVehicle(plate, nonStandard);
    const event = {
      id: randomUUID(),
      vehicleId: vehicle.id,
      at: officialTime(item),
      guardId: authorId,
    };
    data.exitWithoutEntry.push(event);
    const response: ExitWithoutEntryEvent = {
      id: event.id,
      plate: vehicle.plate,
      at: new Date(event.at).toISOString(),
      guard: { id: authorId, identifier: identifierOf(authorId) },
    };
    return { status: 201, response };
  }

  async function handleItem(kind: "entry" | "exit", request: FastifyRequest, reply: FastifyReply) {
    const route = kind === "entry" ? routes.registerEntry : routes.registerExit;

    // 1–2. Body and photo (rules-and-errors.md step 2; decision 3 of 2026-12-03).
    const parts = await readItemParts(request);
    if (parts.malformed) {
      return sendProblem(reply, 400, "VALIDATION_FAILED", {
        fields: [{ path: "data", message: "the data part is not valid JSON" }],
      });
    }
    if (parts.data === undefined) {
      return sendProblem(reply, 400, "VALIDATION_FAILED", {
        fields: [{ path: "data", message: "Required" }],
      });
    }
    const parsed = route.request.multipart.safeParse(parts.data);
    if (!parsed.success) {
      return sendProblem(reply, 400, "VALIDATION_FAILED", {
        fields: parsed.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      });
    }
    const item = parsed.data;
    const hasPhoto = parts.photo !== undefined || parts.photoTooLarge;
    if (item.withoutPhoto && hasPhoto) {
      return sendProblem(reply, 400, "VALIDATION_FAILED", {
        fields: [{ path: "photo", message: "A photo was sent with withoutPhoto = true" }],
      });
    }
    if (!item.withoutPhoto && !hasPhoto) return sendProblem(reply, 400, "PHOTO_REQUIRED");
    if (hasPhoto && (parts.photoTooLarge || !parts.photo || !isJpeg(parts.photo))) {
      return sendProblem(reply, 400, "PHOTO_INVALID");
    }

    // Attribution (D-7): online, madeByGuardId must be the session guard.
    const sessionGuardId = request.mockSession!.guardId!;
    const authorId = item.madeByGuardId ?? sessionGuardId;
    if (authorId !== sessionGuardId && !item.capturedOffline) {
      return sendProblem(reply, 422, "ATTRIBUTION_REJECTED");
    }

    // Idempotency (D-6): same key + same request → stored answer; same key, other request → 422.
    const hash = hashRequest(item, parts.photo);
    const stored = data.idempotency.get(item.idempotencyKey);
    if (stored) {
      if (stored.route !== route.operationId || stored.hash !== hash) {
        return sendProblem(reply, 422, "IDEMPOTENCY_KEY_REUSED");
      }
      // Decision 2 of 2026-12-03: an entry's 201 is replayed as 200; other statuses unchanged.
      const status = kind === "entry" && stored.status === 201 ? 200 : stored.status;
      return reply200(reply, route, stored.response, status);
    }

    let answer: StoredAnswer;
    try {
      if (authorId !== sessionGuardId) {
        // Offline attribution (sync.md): an unknown author is ATTRIBUTION_REJECTED, a deactivated
        // one GUARD_INACTIVE; both end in quarantine. (The 30-day device rule is backend-only.)
        const author = state.guardById(authorId);
        if (!author) throw new RuleViolation("ATTRIBUTION_REJECTED");
        if (!author.active) throw new RuleViolation("GUARD_INACTIVE");
      }
      answer =
        kind === "entry"
          ? registerEntry(item as EntryRequest, authorId, parts.photo !== undefined)
          : registerExit(item as ExitRequest, authorId, parts.photo !== undefined);
    } catch (error) {
      if (!(error instanceof RuleViolation)) throw error;
      if (!item.capturedOffline) {
        return sendProblem(
          reply,
          error.status,
          error.code,
          error.openVisit ? { openVisit: toVisit(error.openVisit) } : {},
        );
      }
      // Offline: kept for the Responsable instead of refused (consumed by 005).
      const quarantineId = randomUUID();
      const receivedAt = state.now();
      data.quarantined.push({
        id: quarantineId,
        kind,
        reason: error.code,
        payload: item,
        madeById: state.guardById(authorId) ? authorId : null,
        submittedById: sessionGuardId,
        capturedAt: item.capturedAt,
        receivedAt,
        // Device clock at send time vs the mock clock (drift check, research D-3).
        clockOffsetSeconds: Math.round((receivedAt - Date.parse(item.sentAt)) / 1000),
        hasPhoto: parts.photo !== undefined,
        reviewItemId: randomUUID(),
      });
      answer = {
        status: 202,
        response: { status: "quarantined", quarantineId, reason: error.code },
      };
    }
    data.idempotency.set(item.idempotencyKey, { route: route.operationId, hash, ...answer });
    return reply200(reply, route, answer.response, answer.status);
  }

  app.post(`/v1${routes.registerEntry.path}`, (request, reply) =>
    handleItem("entry", request, reply),
  );
  app.post(`/v1${routes.registerExit.path}`, (request, reply) =>
    handleItem("exit", request, reply),
  );

  app.post(`/v1${routes.lookupVehicle.path}`, (request, reply) => {
    const body = parseBody(routes.lookupVehicle.request.json, request, reply);
    if (!body) return reply;
    const vehicle = data.vehicles.get(normalizePlate(body.plate));
    const history = vehicle
      ? data.visits
          .filter((v) => v.vehicleId === vehicle.id)
          .sort((a, b) => b.entry.at - a.entry.at)
          .slice(0, 50)
      : [];
    // Decision 1 of 2026-12-03: a vehicle with no visit yet is "not found".
    const last = history[0];
    if (!vehicle || !last) return sendProblem(reply, 404, "VEHICLE_NOT_FOUND");
    const open = data.openVisitOf(vehicle.id);
    return reply200(reply, routes.lookupVehicle, {
      vehicleId: vehicle.id,
      plate: vehicle.plate,
      plateNonStandard: vehicle.nonStandard,
      status: open ? "present" : "exited",
      lastDestination: { bloc: last.bloc, apartment: last.apartment },
      openVisit: open ? toVisit(open) : null,
      history: history.map(toVisit),
    });
  });

  app.get(`/v1${routes.listPresentVisits.path}`, (_request, reply) => {
    const items = data.visits
      .filter((v) => v.exit === null)
      .sort((a, b) => a.entry.at - b.entry.at)
      .map(toVisit);
    return reply200(reply, routes.listPresentVisits, { count: items.length, items });
  });

  app.get(`/v1${routes.listBlocs.path}`, (_request, reply) => {
    const list = Array.from({ length: 11 }, (_, i) => {
      const rep = MOCK_REPRESENTATIVES[i + 1];
      return {
        number: i + 1,
        representativeName: rep?.name ?? null,
        representativePhone: rep?.phone ?? null,
      };
    });
    void reply.header("Cache-Control", "no-store");
    return reply200(reply, routes.listBlocs, list);
  });

  app.post(`/v1${routes.recordCall.path}`, (request, reply) => {
    const call = parseBody(routes.recordCall.request.json, request, reply);
    if (!call) return reply;
    const guardId = request.mockSession!.guardId!;
    if (call.madeByGuardId && call.madeByGuardId !== guardId && !call.capturedOffline) {
      return sendProblem(reply, 422, "ATTRIBUTION_REJECTED");
    }
    const hash = hashRequest(call);
    const stored = data.idempotency.get(call.idempotencyKey);
    if (stored) {
      if (stored.route !== "recordCall" || stored.hash !== hash) {
        return sendProblem(reply, 422, "IDEMPOTENCY_KEY_REUSED");
      }
      return reply.code(200).send(); // decision 2: a replayed 201 is answered 200
    }
    if (call.vehicleId && !data.vehicleById(call.vehicleId)) {
      return sendProblem(reply, 400, "VALIDATION_FAILED", {
        fields: [{ path: "vehicleId", message: "Unknown vehicle" }],
      });
    }
    data.calls.push({
      id: randomUUID(),
      bloc: call.bloc,
      guardId: call.madeByGuardId ?? guardId,
      at: officialTime(call),
    });
    data.idempotency.set(call.idempotencyKey, {
      route: "recordCall",
      hash,
      status: 201,
      response: null,
    });
    return reply.code(201).send();
  });

  return data;
}
