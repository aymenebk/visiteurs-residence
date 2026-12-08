// In-memory state of the stateful mock (001:T019, research 001 PWD-6). Same rules as the backend
// (research 001 R-2…R-5), with a controllable clock so time-dependent behaviour can be tested.

export interface MockConfig {
  guardLockoutThreshold: number;
  guardLockoutSeconds: number;
  guardSessionTtlSeconds: number;
  supervisorSessionTtlSeconds: number;
  /** Shortened to 60 s in the mock (quickstart) so idle logout can be tried by hand. */
  supervisorIdleSeconds: number;
  /**
   * 003 seed: about 200 visits over 60 days, photos, flagged items. Off by default so the guard
   * app (002) keeps the small seed its tests count on; on for the supervisor app and the suites.
   */
  richSeed: boolean;
}

export const DEFAULT_MOCK_CONFIG: MockConfig = {
  guardLockoutThreshold: 5, // CDC §3.1
  guardLockoutSeconds: 15 * 60, // spec 001 Q1 [DECISION]
  guardSessionTtlSeconds: 12 * 3600, // research R-2 [REC]
  supervisorSessionTtlSeconds: 12 * 3600,
  supervisorIdleSeconds: 60,
  richSeed: false,
};

export interface MockGuard {
  id: string;
  identifier: string;
  password: string;
  active: boolean;
  /** Feature 004: set by creation and by the Responsable's reset; cleared by the guard's own change. */
  mustChangePassword: boolean;
  createdAt: number;
  deactivatedAt: number | null;
}

export interface LoginAttempts {
  failedCount: number;
  lockedUntil: number | null;
}

export interface Throttle {
  failedCount: number;
  nextAllowedAt: number;
}

export type EndReason = "logout" | "idle_timeout" | "expired" | "password_changed" | "deactivated";

export interface MockSession {
  token: string;
  role: "guard" | "supervisor";
  guardId: string | null;
  deviceId: string;
  createdAt: number;
  lastActivityAt: number;
  expiresAt: number;
  endedAt: number | null;
  endReason: EndReason | null;
  /** Feature 004: opened while the guard must change the password; only own-password routes work. */
  restricted: boolean;
}

/** Quickstart scenario accounts (same as the backend seed, 001:T007; extended by 004:T009). */
export const MOCK_ACCOUNTS = {
  guards: [
    { identifier: "g01", password: "Gardien01" },
    { identifier: "g02", password: "Gardien02" },
    { identifier: "g03", password: "Gardien03" },
    { identifier: "g04", password: "Gardien04" },
    { identifier: "g05", password: "Gardien05" },
    { identifier: "g06", password: "Gardien06" },
    { identifier: "g07", password: "Gardien07" },
    { identifier: "g08", password: "Gardien08", active: false },
    { identifier: "g09", password: "Gardien09", active: false },
    // 004: must change the initial password at the first sign-in.
    { identifier: "gnew", password: "Initial01", mustChangePassword: true },
    // 001 scenario, locked for 15 minutes. It counts as an active guard, so g08 is deactivated
    // too (changes.md has g01–g08 active): 9 active guards, room for exactly one creation.
    { identifier: "glocked", password: "Gardien03" },
  ],
  supervisorPassword: "Responsable01",
} as const;

/** Bloc representatives (004): Bloc 05 has one, Bloc 07 and the others show « aucun numéro ». */
export const MOCK_REPRESENTATIVES: Record<number, { name: string; phone: string }> = {
  5: { name: "Représentant Bloc 05", phone: "0550000005" },
};

/** Lockout counters are keyed by the normalized identifier, existing or not (research R-4). */
export function identifierKey(identifier: string): string {
  return identifier.trim().toLowerCase();
}

export class MockState {
  readonly config: MockConfig;
  private clockOffsetMs = 0;
  guards = new Map<string, MockGuard>();
  supervisorPassword: string = MOCK_ACCOUNTS.supervisorPassword;
  guardAttempts = new Map<string, LoginAttempts>();
  supervisorThrottle = new Map<string, Throttle>();
  sessions = new Map<string, MockSession>();
  /** Bloc number → representative; edited by 004's PATCH /blocs/{number}. */
  representatives = new Map<number, { name: string | null; phone: string | null }>();
  /** Feature modules (e.g. mock/visits.ts for 002) reset their own data with the scenarios. */
  private readonly resetHooks: (() => void)[] = [];

  constructor(config: Partial<MockConfig> = {}) {
    this.config = { ...DEFAULT_MOCK_CONFIG, ...config };
    this.reset();
  }

  now(): number {
    return Date.now() + this.clockOffsetMs;
  }

  advanceClock(seconds: number): void {
    this.clockOffsetMs += seconds * 1000;
  }

  /** Back to the quickstart scenarios: g02 at 4 failures, glocked locked for 15 minutes. */
  reset(): void {
    this.clockOffsetMs = 0;
    this.guards.clear();
    this.guardAttempts.clear();
    this.supervisorThrottle.clear();
    this.sessions.clear();
    this.supervisorPassword = MOCK_ACCOUNTS.supervisorPassword;
    this.representatives.clear();
    for (const [bloc, rep] of Object.entries(MOCK_REPRESENTATIVES)) {
      this.representatives.set(Number(bloc), { name: rep.name, phone: rep.phone });
    }
    for (const account of MOCK_ACCOUNTS.guards) {
      const id = globalThis.crypto.randomUUID();
      const active = !("active" in account) || account.active;
      this.guards.set(account.identifier, {
        id,
        identifier: account.identifier,
        password: account.password,
        active,
        mustChangePassword: "mustChangePassword" in account && account.mustChangePassword,
        createdAt: this.now(),
        deactivatedAt: active ? null : this.now(),
      });
    }
    this.guardAttempts.set("g02", { failedCount: 4, lockedUntil: null });
    this.guardAttempts.set("glocked", {
      failedCount: this.config.guardLockoutThreshold,
      lockedUntil: this.now() + this.config.guardLockoutSeconds * 1000,
    });
    for (const hook of this.resetHooks) hook();
  }

  /** Registers a feature module's reset and runs it once now. */
  onReset(hook: () => void): void {
    this.resetHooks.push(hook);
    hook();
  }

  activeGuardCount(): number {
    return [...this.guards.values()].filter((g) => g.active).length;
  }

  guardById(id: string): MockGuard | undefined {
    return [...this.guards.values()].find((g) => g.id === id);
  }

  createSession(role: MockSession["role"], guardId: string | null, deviceId: string): MockSession {
    const now = this.now();
    const ttl =
      role === "guard"
        ? this.config.guardSessionTtlSeconds
        : this.config.supervisorSessionTtlSeconds;
    const session: MockSession = {
      token: randomToken(),
      role,
      guardId,
      deviceId,
      createdAt: now,
      lastActivityAt: now,
      expiresAt: now + ttl * 1000,
      endedAt: null,
      endReason: null,
      restricted: role === "guard" && (this.guardById(guardId ?? "")?.mustChangePassword ?? false),
    };
    this.sessions.set(session.token, session);
    return session;
  }

  endSession(session: MockSession, reason: EndReason): void {
    if (session.endedAt === null) {
      session.endedAt = this.now();
      session.endReason = reason;
    }
  }

  /** Simulates a password change (feature 004): every open session of the guard ends. */
  revokeGuard(identifier: string, reason: EndReason = "password_changed"): number {
    const guard = this.guards.get(identifierKey(identifier));
    if (!guard) return 0;
    let count = 0;
    for (const session of this.sessions.values()) {
      if (session.guardId === guard.id && session.endedAt === null) {
        this.endSession(session, reason);
        count++;
      }
    }
    return count;
  }
}

function randomToken(): string {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}
