// Server configuration from the environment (specs/001-auth-rbac/data-model.md, "Configuration").
// Timeouts are adjustable without an app release (spec 001 FR-008).
import { randomBytes } from "node:crypto";

import { z } from "zod";

function isTimeZone(name: string): boolean {
  try {
    new Intl.DateTimeFormat("en", { timeZone: name });
    return true;
  } catch {
    return false;
  }
}

const intFromEnv = (fallback: number) => z.coerce.number().int().positive().default(fallback);

const EnvSchema = z.object({
  DATABASE_URL: z.string().min(1),
  PORT: intFromEnv(3000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  /** true behind the HTTPS reverse proxy, so request.ip is the client's address (throttling, audit). */
  TRUST_PROXY: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  GUARD_SESSION_TTL_HOURS: intFromEnv(12), // REC
  SUPERVISOR_IDLE_TIMEOUT_MINUTES: intFromEnv(15), // DECISION Q2
  SUPERVISOR_SESSION_TTL_HOURS: intFromEnv(12), // REC
  GUARD_LOCKOUT_THRESHOLD: intFromEnv(5), // CDC §3.1
  GUARD_LOCKOUT_MINUTES: intFromEnv(15), // DECISION Q1
  /** Photo files (research 002 D-3); back it up together with the database dump. */
  PHOTO_DIR: z.string().min(1).default("./data/photos"),
  /** Export files (006 data-model): their own folder, never with the photos; purged after 1 h. */
  EXPORT_DIR: z.string().min(1).default("./data/exports"),
  /** Typst CLI that renders PDF exports (006 research D-1); a path or a name on PATH. */
  TYPST_BIN: z.string().min(1).default("typst"),
  /**
   * HMAC key for signed photo URLs (003 research D-3). Unset → a random key per process: links
   * issued before a restart stop working, which is acceptable for 10-minute URLs but means
   * production should set it (≥ 32 characters).
   */
  /** IANA time zone of the residence: decides what "today" is for the dashboard (003 research D-2). */
  RESIDENCE_TIMEZONE: z
    .string()
    .min(1)
    .refine(isTimeZone, { message: "not an IANA time zone name (e.g. Africa/Algiers)" }),
  PHOTO_SIGNING_SECRET: z.string().min(32).optional(),
  /** 005 research D-3: device clock offset at send time that flags an offline item. */
  OFFLINE_CLOCK_DRIFT_MINUTES: intFromEnv(5), // DECISION 2026-12-01
  /** 005 FR-014: an offline item's author needs an online session on the device this recently. */
  OFFLINE_ATTRIBUTION_DAYS: intFromEnv(30), // DECISION 2026-12-01
  /** 005:T014 soak-test counters under /v1/__test; refused when NODE_ENV=production. */
  TEST_SUPPORT: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  NODE_ENV: z.string().optional(),
});

export interface Config {
  databaseUrl: string;
  port: number;
  logLevel: z.infer<typeof EnvSchema>["LOG_LEVEL"];
  trustProxy: boolean;
  guardSessionTtlSeconds: number;
  supervisorIdleTimeoutSeconds: number;
  supervisorSessionTtlSeconds: number;
  guardLockoutThreshold: number;
  guardLockoutSeconds: number;
  photoDir: string;
  exportDir: string;
  typstBin: string;
  photoSigningSecret: string;
  residenceTimezone: string;
  offlineClockDriftSeconds: number;
  offlineAttributionDays: number;
  testSupport: boolean;
}

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
    throw new Error(`Invalid configuration:\n  ${problems.join("\n  ")}`);
  }
  const e = parsed.data;
  if (e.TEST_SUPPORT && e.NODE_ENV === "production") {
    throw new Error("Invalid configuration:\n  TEST_SUPPORT: must not be true in production");
  }
  return {
    databaseUrl: e.DATABASE_URL,
    port: e.PORT,
    logLevel: e.LOG_LEVEL,
    trustProxy: e.TRUST_PROXY,
    guardSessionTtlSeconds: e.GUARD_SESSION_TTL_HOURS * 3600,
    supervisorIdleTimeoutSeconds: e.SUPERVISOR_IDLE_TIMEOUT_MINUTES * 60,
    supervisorSessionTtlSeconds: e.SUPERVISOR_SESSION_TTL_HOURS * 3600,
    guardLockoutThreshold: e.GUARD_LOCKOUT_THRESHOLD,
    guardLockoutSeconds: e.GUARD_LOCKOUT_MINUTES * 60,
    photoDir: e.PHOTO_DIR,
    exportDir: e.EXPORT_DIR,
    typstBin: e.TYPST_BIN,
    residenceTimezone: e.RESIDENCE_TIMEZONE,
    photoSigningSecret: e.PHOTO_SIGNING_SECRET ?? randomBytes(32).toString("hex"),
    offlineClockDriftSeconds: e.OFFLINE_CLOCK_DRIFT_MINUTES * 60,
    offlineAttributionDays: e.OFFLINE_ATTRIBUTION_DAYS,
    testSupport: e.TEST_SUPPORT,
  };
}
