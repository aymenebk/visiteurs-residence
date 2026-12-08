// Feature 002 routes: lookup, entries, exits, vehicles present.
import { randomUUID } from "node:crypto";

import {
  BASE_PATH,
  normalizePlate,
  routes,
  type EntryRequest,
  type ExitRequest,
  type Quarantined,
  type VehicleRecord,
} from "@visiteurs/contract";
import { and, asc, desc, eq, isNull } from "drizzle-orm";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import { writeAudit } from "../audit/audit.js";
import type { Config } from "../config.js";
import type { Db } from "../db/client.js";
import { guards, photos, quarantinedItems, vehicles, visits } from "../db/schema.js";
import { sendProblem } from "../http/problem.js";
import { parseBody, sendOk } from "../http/validate.js";
import {
  hashRequest,
  IdempotencyKeyReusedError,
  withIdempotency,
  type StoredAnswer,
  type Tx,
} from "../idempotency/idempotency.js";
import { PhotoInvalidError, validatePhoto, type PhotoStore } from "../photos/photo-store.js";
import { loadVisit, loadVisits } from "./dto.js";
import { RuleViolation } from "./errors.js";
import { MalformedDataError, readItemParts } from "./multipart.js";
import { registerEntry, registerExit, type ItemContext, type PhotoToRecord } from "./rules.js";

export interface VisitDeps {
  db: Db;
  config: Config;
  photoStore: PhotoStore;
}

type Kind = "entry" | "exit";

/** Offline items that break a rule are kept for the Responsable instead of refused (202). */
async function quarantine(
  tx: Tx,
  kind: Kind,
  data: EntryRequest | ExitRequest,
  reason: string,
  context: ItemContext & { submittedById: string; authorKnown: boolean },
): Promise<StoredAnswer> {
  if (context.photo) {
    await tx.insert(photos).values({
      id: context.photo.id,
      bytes: context.photo.bytes,
      sha256: context.photo.sha256,
    });
  }
  const [item] = await tx
    .insert(quarantinedItems)
    .values({
      idempotencyKey: data.idempotencyKey,
      kind,
      payload: data,
      photoId: context.photo?.id ?? null,
      reason,
      madeByGuardId: context.authorKnown ? context.authorId : null,
      submittedByGuardId: context.submittedById,
    })
    .returning({ id: quarantinedItems.id });
  await writeAudit(tx, {
    actorRole: "guard",
    actorGuardId: context.submittedById,
    action: "item.quarantined",
    outcome: "denied",
    sourceIp: context.sourceIp,
    deviceId: context.deviceId,
    details: { quarantineId: item!.id, kind, reason },
  });
  const response: Quarantined = { status: "quarantined", quarantineId: item!.id, reason };
  return { status: 202, response, resourceId: item!.id };
}

async function handleItem(
  deps: VisitDeps,
  kind: Kind,
  request: FastifyRequest,
  reply: FastifyReply,
): Promise<FastifyReply> {
  const route = kind === "entry" ? routes.registerEntry : routes.registerExit;

  // 1–2. Body and photo (rules-and-errors.md step 2; decision 3 of 2026-12-03).
  let parts;
  try {
    parts = await readItemParts(request);
  } catch (error) {
    if (error instanceof MalformedDataError) {
      return sendProblem(reply, 400, "VALIDATION_FAILED", {
        fields: [{ path: "data", message: error.message }],
      });
    }
    throw error;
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
  const data = parsed.data;
  const hasPhoto = parts.photo !== undefined || parts.photoTooLarge;
  if (data.withoutPhoto && hasPhoto) {
    return sendProblem(reply, 400, "VALIDATION_FAILED", {
      fields: [{ path: "photo", message: "A photo was sent with withoutPhoto = true" }],
    });
  }
  if (!data.withoutPhoto && !hasPhoto) return sendProblem(reply, 400, "PHOTO_REQUIRED");
  let photo: PhotoToRecord | undefined;
  if (hasPhoto) {
    try {
      if (parts.photoTooLarge || !parts.photo) throw new PhotoInvalidError("over 2 MB");
      photo = { id: randomUUID(), ...validatePhoto(parts.photo) };
    } catch (error) {
      if (error instanceof PhotoInvalidError) return sendProblem(reply, 400, "PHOTO_INVALID");
      throw error;
    }
  }

  // Attribution (rules-and-errors.md D-7): online, madeByGuardId must be the session guard.
  const session = request.auth!.session;
  const sessionGuardId = session.guardId!;
  const authorId = data.madeByGuardId ?? sessionGuardId;
  if (authorId !== sessionGuardId && !data.capturedOffline) {
    return sendProblem(reply, 422, "ATTRIBUTION_REJECTED");
  }

  // 8. The photo file is written before the transaction; removed again if it is not recorded.
  if (photo && parts.photo) await deps.photoStore.put(photo.id, parts.photo);
  const context = {
    authorId,
    submittedById: sessionGuardId,
    authorKnown: true,
    sourceIp: request.ip,
    deviceId: session.deviceId,
    ...(photo && { photo }),
  };

  let result: StoredAnswer & { replay: boolean };
  try {
    result = await withIdempotency(
      deps.db,
      {
        key: data.idempotencyKey,
        guardId: sessionGuardId,
        route: route.operationId,
        requestHash: hashRequest(data, photo?.sha256),
      },
      async (tx) => {
        try {
          return await tx.transaction(async (inner) => {
            if (authorId !== sessionGuardId) {
              // 005 adds the device–guard rules; until then only an existing, active guard qualifies.
              const [author] = await inner.select().from(guards).where(eq(guards.id, authorId));
              if (!author?.active) {
                context.authorKnown = Boolean(author);
                throw new RuleViolation("ATTRIBUTION_REJECTED");
              }
            }
            return kind === "entry"
              ? registerEntry(inner, data as EntryRequest, context)
              : registerExit(inner, data as ExitRequest, context);
          });
        } catch (error) {
          if (error instanceof RuleViolation && data.capturedOffline) {
            return quarantine(tx, kind, data, error.code, context);
          }
          throw error;
        }
      },
    );
  } catch (error) {
    if (photo) await deps.photoStore.delete(photo.id);
    if (error instanceof IdempotencyKeyReusedError) {
      return sendProblem(reply, 422, "IDEMPOTENCY_KEY_REUSED");
    }
    if (error instanceof RuleViolation) {
      const extra = error.openVisitId
        ? { openVisit: await loadVisit(deps.db, error.openVisitId) }
        : {};
      return sendProblem(reply, error.status, error.code, extra);
    }
    throw error;
  }

  if (result.replay && photo) await deps.photoStore.delete(photo.id);
  // Decision 2 of 2026-12-03: an entry's 201 is replayed as 200; other statuses unchanged.
  const status = result.replay && kind === "entry" && result.status === 201 ? 200 : result.status;
  return sendOk(reply, route, status, result.response);
}

export function registerVisitRoutes(app: FastifyInstance, deps: VisitDeps): void {
  const { db } = deps;

  app.post(`${BASE_PATH}${routes.registerEntry.path}`, (request, reply) =>
    handleItem(deps, "entry", request, reply),
  );
  app.post(`${BASE_PATH}${routes.registerExit.path}`, (request, reply) =>
    handleItem(deps, "exit", request, reply),
  );

  app.post(`${BASE_PATH}${routes.lookupVehicle.path}`, async (request, reply) => {
    const body = parseBody(routes.lookupVehicle.request.json, request, reply);
    if (!body) return reply;
    const [vehicle] = await db
      .select()
      .from(vehicles)
      .where(eq(vehicles.plate, normalizePlate(body.plate)));
    const history = vehicle
      ? await loadVisits(db, {
          where: eq(visits.vehicleId, vehicle.id),
          orderBy: desc(visits.enteredAt),
          limit: 50,
        })
      : [];
    // Decision 1 of 2026-12-03: a vehicle with no visit yet is "not found".
    const last = history[0];
    if (!vehicle || !last) return sendProblem(reply, 404, "VEHICLE_NOT_FOUND");

    const [open] = await db
      .select({ id: visits.id })
      .from(visits)
      .where(and(eq(visits.vehicleId, vehicle.id), isNull(visits.exitedAt)));
    const { session } = request.auth!;
    await writeAudit(db, {
      actorRole: session.role,
      ...(session.guardId && { actorGuardId: session.guardId }),
      action: "vehicle.lookup",
      outcome: "success",
      sourceIp: request.ip,
      deviceId: session.deviceId,
      details: { vehicleId: vehicle.id },
    });
    const record: VehicleRecord = {
      vehicleId: vehicle.id,
      plate: vehicle.plate,
      plateNonStandard: vehicle.plateNonstandard,
      status: open ? "present" : "exited",
      lastDestination: { bloc: last.bloc, apartment: last.apartment },
      openVisit: open
        ? (history.find((v) => v.id === open.id) ?? (await loadVisit(db, open.id)))
        : null,
      history,
    };
    return sendOk(reply, routes.lookupVehicle, 200, record);
  });

  app.get(`${BASE_PATH}${routes.listPresentVisits.path}`, async (_request, reply) => {
    const items = await loadVisits(db, {
      where: isNull(visits.exitedAt),
      orderBy: asc(visits.enteredAt),
    });
    return sendOk(reply, routes.listPresentVisits, 200, { count: items.length, items });
  });
}
