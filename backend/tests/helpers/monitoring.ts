// Helpers for the supervisor-side (003) tests: authenticated requests and direct row inserts, so a
// test can build a history without going through the guard routes.
import { randomUUID } from "node:crypto";

import { eq } from "drizzle-orm";
import type { FastifyInstance } from "fastify";

import type { Db } from "../../src/db/client.js";
import { guards, photos, vehicles, visits } from "../../src/db/schema.js";

type Headers = Record<string, string>;

export const getAs = (app: FastifyInstance, url: string, token: string, headers: Headers = {}) =>
  app.inject({ method: "GET", url, headers: { authorization: `Bearer ${token}`, ...headers } });

export const deleteAs = (app: FastifyInstance, url: string, token: string) =>
  app.inject({ method: "DELETE", url, headers: { authorization: `Bearer ${token}` } });

export const postAs = (app: FastifyInstance, url: string, token: string, payload: unknown = {}) =>
  app.inject({
    method: "POST",
    url,
    headers: { authorization: `Bearer ${token}` },
    payload: payload as Record<string, unknown>,
  });

export async function guardId(db: Db, identifier = "g01"): Promise<string> {
  const [guard] = await db
    .select({ id: guards.id })
    .from(guards)
    .where(eq(guards.identifier, identifier));
  if (!guard) throw new Error(`seed guard ${identifier} is missing`);
  return guard.id;
}

export async function insertVehicle(db: Db, plate: string, nonstandard = false): Promise<string> {
  const [row] = await db
    .insert(vehicles)
    .values({ plate, plateNonstandard: nonstandard })
    .returning({ id: vehicles.id });
  return row!.id;
}

export async function insertPhoto(db: Db): Promise<string> {
  const id = randomUUID();
  await db.insert(photos).values({ id, bytes: 2000, sha256: Buffer.alloc(32, 1) });
  return id;
}

export interface VisitSeed {
  vehicleId: string;
  guard: string;
  enteredAt?: Date;
  exitedAt?: Date | null;
  exitGuard?: string;
  bloc?: number;
  apartment?: number;
  entryPhotoId?: string | null;
  exitPhotoId?: string | null;
  entryOffline?: boolean;
  closedOnReentry?: boolean;
}

/** A visit with sensible defaults: entered now, still open, no photo (« sans photo »). */
export async function insertVisit(db: Db, v: VisitSeed): Promise<string> {
  const enteredAt = v.enteredAt ?? new Date();
  const exitedAt = v.exitedAt ?? null;
  const [row] = await db
    .insert(visits)
    .values({
      vehicleId: v.vehicleId,
      bloc: v.bloc ?? 5,
      apartment: v.apartment ?? 12,
      entryGuardId: v.guard,
      enteredAt,
      entryCapturedAt: enteredAt,
      entrySentAt: enteredAt,
      entryOffline: v.entryOffline ?? false,
      entryPhotoId: v.entryPhotoId ?? null,
      entryWithoutPhoto: !v.entryPhotoId,
      closedOnReentry: v.closedOnReentry ?? false,
      ...(exitedAt && {
        exitGuardId: v.exitGuard ?? v.guard,
        exitedAt,
        exitCapturedAt: exitedAt,
        exitSentAt: exitedAt,
        exitOffline: false,
        exitPhotoId: v.exitPhotoId ?? null,
        exitWithoutPhoto: !v.exitPhotoId,
      }),
    })
    .returning({ id: visits.id });
  return row!.id;
}
