// In-memory state of the stateful mock (001:T019, research 001 PWD-6). Same rules as the backend
// (research 001 R-2…R-5), with a controllable clock so time-dependent behaviour can be tested.

export interface MockConfig {
  guardLockoutThreshold: number;
  guardLockoutSeconds: number;
  guardSessionTtlSeconds: number;
  supervisorSessionTtlSeconds: number;
  /** Shortened to 60 s in the mock (quickstart) so idle logout can be tried by hand. */
  supervisorIdleSeconds: number;
}

export const DEFAULT_MOCK_CONFIG: MockConfig = {
  guardLockoutThreshold: 5, // CDC §3.1
  guardLockoutSeconds: 15 * 60, // spec 001 Q1 [DECISION]
  guardSessionTtlSeconds: 12 * 3600, // research R-2 [REC]
  supervisorSessionTtlSeconds: 12 * 3600,
  supervisorIdleSeconds: 60,
};

export interface MockGuard {
  id: string;
  identifier: string;
  password: string;
  active: boolean;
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
}

/** Quickstart scenario accounts (same as the backend seed, 001:T007). */
export const MOCK_ACCOUNTS = {
  guards: [
    { identifier: "g01", password: "Gardien01" },
    { identifier: "g02", password: "Gardien02" },
    { identifier: "glocked", password: "Gardien03" },
  ],
  supervisorPassword: "Responsable01",
} as const;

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
    for (const account of MOCK_ACCOUNTS.guards) {
      const id = globalThis.crypto.randomUUID();
      this.guards.set(account.identifier, { id, ...account, active: true });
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
  revokeGuard(identifier: string): number {
    const guard = this.guards.get(identifierKey(identifier));
    if (!guard) return 0;
    let count = 0;
    for (const session of this.sessions.values()) {
      if (session.guardId === guard.id && session.endedAt === null) {
        this.endSession(session, "password_changed");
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
