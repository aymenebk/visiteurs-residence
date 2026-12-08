// Offline guard sign-in (005:T004, spec FR-012, research D-4).
//
// After every successful ONLINE login the app derives a scrypt verifier from the password and
// keeps it in secure storage. Offline sign-in checks the typed password against it. The readable
// password is never stored. The 5-attempt / 15-minute lockout of 001 applies here too, and
// offline sign-in is refused when the guard's last online sign-in on this phone is older than 7 days.
import type { SecureStorage } from "@visiteurs/mobile-core/session";

import { equalHex, type Kdf, type ScryptParams, DEFAULT_SCRYPT_PARAMS } from "./kdf";

export const OFFLINE_LOCKOUT_THRESHOLD = 5; // spec 001 / CDC §3.1
export const OFFLINE_LOCKOUT_MS = 15 * 60 * 1000; // spec 001 Q1
export const OFFLINE_MAX_AGE_MS = 7 * 24 * 3600 * 1000; // [DECISION 2026-12-01], FR-012

/** Same rule as the server: 1–32 letters, digits, `.` `_` `-` (contract GUARD_IDENTIFIER_PATTERN). */
const IDENTIFIER_PATTERN = /^[a-z0-9._-]{1,32}$/;

interface StoredVerifier {
  guardId: string;
  identifier: string;
  salt: string;
  verifier: string;
  params: ScryptParams;
  /** Device clock (ms) of the last successful online sign-in. */
  lastOnlineLoginAt: number;
}

interface StoredLockout {
  failedCount: number;
  lockedUntil: number | null;
}

export type OfflineSignInResult =
  | { status: "ok"; guardId: string; identifier: string }
  /** This guard never signed in online on this phone (or the verifier was deleted). */
  | { status: "unavailable" }
  /** Last online sign-in is older than 7 days: sign in online again. */
  | { status: "expired" }
  | { status: "invalid"; attemptsLeft: number }
  /** Too many failures: refused, even with the right password, until `until` (device clock, ms). */
  | { status: "locked"; until: number };

export interface OfflineAuthOptions {
  storage: SecureStorage;
  kdf: Kdf;
  /** Device clock in ms; replaced in tests. */
  now?: () => number;
  params?: ScryptParams;
}

/** Storage key of an identifier, or null when it cannot be a guard identifier. */
function keyOf(identifier: string): string | null {
  const key = identifier.trim().toLowerCase();
  return IDENTIFIER_PATTERN.test(key) ? key : null;
}

const verifierKey = (key: string) => `offline_verifier.${key}`;
const lockoutKey = (key: string) => `offline_lockout.${key}`;

export class OfflineAuth {
  private readonly storage: SecureStorage;
  private readonly kdf: Kdf;
  private readonly now: () => number;
  private readonly params: ScryptParams;

  constructor(options: OfflineAuthOptions) {
    this.storage = options.storage;
    this.kdf = options.kdf;
    this.now = options.now ?? Date.now;
    this.params = options.params ?? DEFAULT_SCRYPT_PARAMS;
  }

  /**
   * Call after a successful online guard login: (re)creates the verifier with a new salt, restarts
   * the 7-day period and clears the offline lockout of this guard.
   */
  async rememberLogin(login: {
    guardId: string;
    identifier: string;
    password: string;
  }): Promise<void> {
    const key = keyOf(login.identifier);
    if (key === null) return;
    const salt = this.kdf.randomSalt();
    const stored: StoredVerifier = {
      guardId: login.guardId,
      identifier: login.identifier,
      salt,
      verifier: await this.kdf.derive(login.password, salt, this.params),
      params: this.params,
      lastOnlineLoginAt: this.now(),
    };
    await this.storage.set(verifierKey(key), JSON.stringify(stored));
    await this.storage.remove(lockoutKey(key));
  }

  /** Offline sign-in with the identifier and password the guard typed. */
  async signIn(identifier: string, password: string): Promise<OfflineSignInResult> {
    const key = keyOf(identifier);
    if (key === null) return { status: "unavailable" };
    const stored = await this.readVerifier(key);
    if (!stored) return { status: "unavailable" };

    const now = this.now();
    // Refused before looking at the password, so these answers reveal nothing about it.
    if (now - stored.lastOnlineLoginAt > OFFLINE_MAX_AGE_MS) return { status: "expired" };
    const lockout = await this.readLockout(key);
    if (lockout.lockedUntil !== null && lockout.lockedUntil > now) {
      return { status: "locked", until: lockout.lockedUntil };
    }

    const derived = await this.kdf.derive(password, stored.salt, stored.params);
    if (equalHex(derived, stored.verifier)) {
      await this.storage.remove(lockoutKey(key));
      return { status: "ok", guardId: stored.guardId, identifier: stored.identifier };
    }

    // A lock that has run out starts a new count (001: the first failure after it counts 1).
    const before = lockout.lockedUntil !== null ? 0 : lockout.failedCount;
    const failedCount = before + 1;
    if (failedCount >= OFFLINE_LOCKOUT_THRESHOLD) {
      const until = now + OFFLINE_LOCKOUT_MS;
      await this.writeLockout(key, { failedCount: OFFLINE_LOCKOUT_THRESHOLD, lockedUntil: until });
      return { status: "locked", until };
    }
    await this.writeLockout(key, { failedCount, lockedUntil: null });
    return { status: "invalid", attemptsLeft: OFFLINE_LOCKOUT_THRESHOLD - failedCount };
  }

  /**
   * Deletes what allows an offline sign-in for this guard: when the server reports a revoked
   * session or refuses the login online (password changed, account deactivated).
   */
  async forget(identifier: string): Promise<void> {
    const key = keyOf(identifier);
    if (key === null) return;
    await this.storage.remove(verifierKey(key));
    await this.storage.remove(lockoutKey(key));
  }

  /** Whether this guard could sign in offline right now (verifier present, not older than 7 days). */
  async canSignInOffline(identifier: string): Promise<boolean> {
    const key = keyOf(identifier);
    const stored = key === null ? undefined : await this.readVerifier(key);
    return stored !== undefined && this.now() - stored.lastOnlineLoginAt <= OFFLINE_MAX_AGE_MS;
  }

  // ── storage (a damaged value is treated as absent, never as a crash) ────────────────────────

  private async readVerifier(key: string): Promise<StoredVerifier | undefined> {
    const raw = await this.storage.get(verifierKey(key));
    if (raw === null) return undefined;
    try {
      const value = JSON.parse(raw) as Partial<StoredVerifier>;
      return typeof value.salt === "string" &&
        typeof value.verifier === "string" &&
        typeof value.guardId === "string" &&
        typeof value.identifier === "string" &&
        typeof value.lastOnlineLoginAt === "number" &&
        value.params !== undefined
        ? (value as StoredVerifier)
        : undefined;
    } catch {
      return undefined;
    }
  }

  private async readLockout(key: string): Promise<StoredLockout> {
    const raw = await this.storage.get(lockoutKey(key));
    if (raw === null) return { failedCount: 0, lockedUntil: null };
    try {
      const value = JSON.parse(raw) as Partial<StoredLockout>;
      return {
        failedCount: typeof value.failedCount === "number" ? value.failedCount : 0,
        lockedUntil: typeof value.lockedUntil === "number" ? value.lockedUntil : null,
      };
    } catch {
      return { failedCount: 0, lockedUntil: null };
    }
  }

  private writeLockout(key: string, lockout: StoredLockout): Promise<void> {
    return this.storage.set(lockoutKey(key), JSON.stringify(lockout));
  }
}
