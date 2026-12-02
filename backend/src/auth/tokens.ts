// Session tokens — research R-2: opaque random tokens; only their SHA-256 is stored.
import { createHash, randomBytes } from "node:crypto";

/** 32 random bytes, base64url (43 characters). Sent as `Authorization: Bearer <token>`. */
export function generateToken(): string {
  return randomBytes(32).toString("base64url");
}

/** The value stored in `sessions.token_hash` and used to look a session up. */
export function hashToken(token: string): Buffer {
  return createHash("sha256").update(token, "utf8").digest();
}
