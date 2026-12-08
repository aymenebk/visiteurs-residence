// Helpers for the account administration (004) tests.
import { sql } from "drizzle-orm";
import type { FastifyInstance } from "fastify";

import { hashPassword } from "../../src/auth/hashing.js";
import type { Db } from "../../src/db/client.js";

export const putAs = (app: FastifyInstance, url: string, token: string, payload: unknown = {}) =>
  app.inject({
    method: "PUT",
    url,
    headers: { authorization: `Bearer ${token}` },
    payload: payload as Record<string, unknown>,
  });

export const patchAs = (app: FastifyInstance, url: string, token: string, payload: unknown = {}) =>
  app.inject({
    method: "PATCH",
    url,
    headers: { authorization: `Bearer ${token}` },
    payload: payload as Record<string, unknown>,
  });

export interface GuardSeed {
  identifier: string;
  password: string;
  active?: boolean;
  mustChangePassword?: boolean;
}

/** A guard row with a real password hash, whatever the active-guard count: for test set-up. */
export async function createGuardRow(db: Db, g: GuardSeed): Promise<string> {
  const active = g.active ?? true;
  const hash = await hashPassword(g.password);
  const { rows } = await db.execute<{ id: string }>(sql`
    INSERT INTO guards (identifier, password_hash, password_changed_at, active, deactivated_at,
                        must_change_password)
    VALUES (${g.identifier}, ${hash}, now(), ${active}, ${active ? null : sql`now()`},
            ${g.mustChangePassword ?? false})
    RETURNING id`);
  return rows[0]!.id;
}
