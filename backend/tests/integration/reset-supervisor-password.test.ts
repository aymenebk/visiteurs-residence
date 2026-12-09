import { eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { verifyPassword } from "../../src/auth/hashing.js";
import {
  PasswordRuleError,
  resetSupervisorPassword,
  runCli,
} from "../../src/cli/reset-supervisor-password.js";
import { auditLog, supervisor } from "../../src/db/schema.js";
import {
  getSession,
  resetAuthState,
  supervisorLogin,
  openTestApp,
  tokenOf,
  type TestApp,
} from "../helpers/app.js";
import { hasTestDatabase } from "../helpers/db.js";

// 004:T003 — the Responsable password CLI (research D-4): rule, hash, every supervisor session
// ended, audit `system`; also the first password at installation.
describe.skipIf(!hasTestDatabase)("admin:reset-supervisor-password", () => {
  let t: TestApp;

  const storedHash = async () =>
    (await t.handle.db.select().from(supervisor).where(eq(supervisor.id, 1)))[0]?.passwordHash;
  const resets = () =>
    t.handle.db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "system.supervisor_password_reset"));
  /** Answers the prompts in order and keeps what was printed. */
  const io = (...answers: string[]) => {
    const printed: string[] = [];
    return {
      printed,
      ask: () => Promise.resolve(answers.shift() ?? ""),
      print: (line: string) => printed.push(line),
    };
  };

  beforeAll(async () => {
    t = await openTestApp();
  });
  afterAll(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetAuthState(t.handle);
  });

  it("stores the new hash and ends every supervisor session", async () => {
    const first = await tokenOf(supervisorLogin(t.app, "Responsable01"));
    const second = await tokenOf(supervisorLogin(t.app, "Responsable01"));
    const result = await resetSupervisorPassword(t.handle.db, "Nouveau2026");
    expect(result).toEqual({ firstPassword: false, endedSessions: 2 });
    expect(await verifyPassword((await storedHash())!, "Nouveau2026")).toBe(true);
    for (const token of [first, second]) {
      const response = await getSession(t.app, token);
      expect([response.statusCode, response.json<{ code: string }>().code]).toEqual([
        401,
        "SESSION_REVOKED",
      ]);
    }
    expect((await supervisorLogin(t.app, "Responsable01")).statusCode).toBe(401);
    expect((await supervisorLogin(t.app, "Nouveau2026")).statusCode).toBe(200);
    await resetSupervisorPassword(t.handle.db, "Responsable01"); // the seed password, for the others
  });

  it("logs the reset with actor system and no password", async () => {
    await resetSupervisorPassword(t.handle.db, "Nouveau2026");
    const rows = await resets();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ actorRole: "system", outcome: "success" });
    expect(rows[0]!.details).toEqual({ installation: false, endedSessions: 0 });
    const text = JSON.stringify(rows[0], (_k, v: unknown) =>
      typeof v === "bigint" ? v.toString() : v,
    );
    expect(text).not.toContain("Nouveau2026");
    await resetSupervisorPassword(t.handle.db, "Responsable01");
  });

  it("sets the first password at installation", async () => {
    await t.handle.db.execute(sql`DELETE FROM supervisor`);
    const result = await resetSupervisorPassword(t.handle.db, "Premier2026");
    expect(result.firstPassword).toBe(true);
    expect((await supervisorLogin(t.app, "Premier2026")).statusCode).toBe(200);
    await resetSupervisorPassword(t.handle.db, "Responsable01");
  });

  it.each(["court1", "sanschiffre", "12345678", `a1${"x".repeat(127)}`])(
    "refuses a password against the rule, changes nothing: %j",
    async (password) => {
      const before = await storedHash();
      const session = await tokenOf(supervisorLogin(t.app, "Responsable01"));
      await expect(resetSupervisorPassword(t.handle.db, password)).rejects.toThrow(
        PasswordRuleError,
      );
      expect(await storedHash()).toBe(before);
      expect((await getSession(t.app, session)).statusCode).toBe(200);
      expect(await resets()).toHaveLength(0);
    },
  );

  describe("dialogue", () => {
    it("asks twice and confirms", async () => {
      const dialogue = io("Nouveau2026", "Nouveau2026");
      expect(await runCli(t.handle.db, dialogue)).toBe(0);
      expect(dialogue.printed.at(-1)).toMatch(/^Mot de passe du Responsable changé/);
      await resetSupervisorPassword(t.handle.db, "Responsable01");
    });

    it("changes nothing when the two entries differ", async () => {
      const before = await storedHash();
      const dialogue = io("Nouveau2026", "Nouveau2027");
      expect(await runCli(t.handle.db, dialogue)).toBe(1);
      expect(dialogue.printed.at(-1)).toMatch(/différentes/);
      expect(await storedHash()).toBe(before);
    });

    it("explains the rule on refusal", async () => {
      const dialogue = io("court", "court");
      expect(await runCli(t.handle.db, dialogue)).toBe(1);
      expect(dialogue.printed.at(-1)).toMatch(/au moins une lettre et un chiffre/);
    });
  });
});
