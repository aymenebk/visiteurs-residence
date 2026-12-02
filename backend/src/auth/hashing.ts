// Password hashing — research R-1 (Argon2id) and R-6 (constant work for unknown identifiers).
import { randomBytes } from "node:crypto";

import argon2 from "argon2";

/**
 * Argon2id with 64 MiB, 3 passes: one verification takes roughly 200–400 ms on the server,
 * which slows password guessing without hurting sign-in time (spec 001 SC-001).
 * Parameters are stored inside each hash, so they can be raised later without breaking old ones.
 */
export const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 64 * 1024,
  timeCost: 3,
  parallelism: 1,
} as const;

export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, ARGON2_OPTIONS);
}

/** True only if `password` matches `storedHash`; a malformed hash counts as a mismatch. */
export async function verifyPassword(storedHash: string, password: string): Promise<boolean> {
  try {
    return await argon2.verify(storedHash, password);
  } catch {
    return false;
  }
}

// Created once, with the same parameters as real hashes, from a random secret nobody knows.
let dummyHash: Promise<string> | undefined;

/**
 * Runs a full verification that always fails. Used when the identifier does not exist, so the
 * response time does not reveal which identifiers exist (spec 001 FR-002, research R-6).
 */
export async function verifyAgainstDummy(password: string): Promise<false> {
  dummyHash ??= hashPassword(randomBytes(32).toString("base64url"));
  await verifyPassword(await dummyHash, password);
  return false;
}
