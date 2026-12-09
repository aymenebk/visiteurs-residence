// `npm run admin:reset-supervisor-password -w backend` — 004 research D-4: the Responsable's password
// is set or reset on the server, never over the network. Reads the new password twice without echo,
// applies the password rule (D-3), stores the Argon2id hash, ends every supervisor session and
// writes `system.supervisor_password_reset` to the audit log. Also sets the first password at
// installation. Procedure: docs/operations/reset-responsable-password.md.
import { fileURLToPath } from "node:url";

import { passwordPolicy } from "@visiteurs/contract";
import { and, eq, isNull, sql } from "drizzle-orm";

import { writeAudit } from "../audit/audit.js";
import { hashPassword } from "../auth/hashing.js";
import { createDb, requireDatabaseUrl, type Db } from "../db/client.js";
import { sessions, supervisor } from "../db/schema.js";

export class PasswordRuleError extends Error {
  constructor(readonly problems: string[]) {
    super(`Password refused: ${problems.join("; ")}`);
    this.name = "PasswordRuleError";
  }
}

export interface ResetResult {
  /** True when there was no Responsable password yet (installation). */
  firstPassword: boolean;
  endedSessions: number;
}

/** Checks the rule, stores the hash, ends the supervisor sessions and audits — in one transaction. */
export async function resetSupervisorPassword(db: Db, password: string): Promise<ResetResult> {
  const checked = passwordPolicy.safeParse(password);
  if (!checked.success) throw new PasswordRuleError(checked.error.issues.map((i) => i.message));
  const passwordHash = await hashPassword(password);

  return db.transaction(async (tx) => {
    const [existing] = await tx.select({ id: supervisor.id }).from(supervisor).for("update");
    await tx
      .insert(supervisor)
      .values({ id: 1, passwordHash, passwordChangedAt: new Date() })
      .onConflictDoUpdate({
        target: supervisor.id,
        set: { passwordHash, passwordChangedAt: new Date() },
      });
    // Every supervisor session belongs to the one account: all of them end (SESSION_REVOKED).
    const ended = await tx
      .update(sessions)
      .set({ endedAt: sql`now()`, endReason: "password_changed" })
      .where(and(eq(sessions.role, "supervisor"), isNull(sessions.endedAt)))
      .returning({ id: sessions.id });
    const result = { firstPassword: !existing, endedSessions: ended.length };
    await writeAudit(tx, {
      actorRole: "system",
      action: "system.supervisor_password_reset",
      outcome: "success",
      // The audit refuses any key that mentions a password: "installation" says the same.
      details: { installation: result.firstPassword, endedSessions: result.endedSessions },
    });
    return result;
  });
}

/** Reads one line from the terminal without echoing it. Ctrl+C aborts. */
export function readHidden(prompt: string): Promise<string> {
  const input = process.stdin;
  const output = process.stdout;
  if (!input.isTTY) {
    return Promise.reject(
      new Error(
        "No terminal: run this command in an interactive terminal (docker compose exec, not -T), " +
          "so the password is typed and never passed as an argument or through a pipe.",
      ),
    );
  }
  output.write(prompt);
  input.setRawMode(true);
  input.resume();
  input.setEncoding("utf8");
  return new Promise((resolve, reject) => {
    let value = "";
    const finish = (error?: Error) => {
      input.off("data", onData);
      input.setRawMode(false);
      input.pause();
      output.write("\n");
      if (error) reject(error);
      else resolve(value);
    };
    const onData = (chunk: string) => {
      for (const char of chunk) {
        if (char === "\r" || char === "\n") return finish();
        if (char === "\u0003") return finish(new Error("Cancelled"));
        if (char === "\u007f" || char === "\b") value = value.slice(0, -1);
        else if (char >= " ") value += char;
      }
    };
    input.on("data", onData);
  });
}

export interface CliIo {
  ask: (prompt: string) => Promise<string>;
  print: (line: string) => void;
}

/** The dialogue: two entries that must match, the rule explained on refusal. Returns an exit code. */
export async function runCli(db: Db, io: CliIo): Promise<number> {
  io.print("Nouveau mot de passe du Responsable (8 caractères minimum, une lettre et un chiffre).");
  const first = await io.ask("Mot de passe : ");
  const second = await io.ask("Confirmer : ");
  if (first !== second) {
    io.print("Les deux saisies sont différentes. Rien n'a été modifié.");
    return 1;
  }
  try {
    const result = await resetSupervisorPassword(db, first);
    io.print(
      result.firstPassword
        ? "Mot de passe du Responsable défini."
        : `Mot de passe du Responsable changé. Sessions fermées : ${result.endedSessions}.`,
    );
    return 0;
  } catch (error) {
    if (error instanceof PasswordRuleError) {
      io.print(
        "Mot de passe refusé : 8 à 128 caractères, avec au moins une lettre et un chiffre. " +
          "Rien n'a été modifié.",
      );
      return 1;
    }
    throw error;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const handle = createDb(requireDatabaseUrl());
  try {
    process.exitCode = await runCli(handle.db, {
      ask: readHidden,
      print: (line) => console.log(line),
    });
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  } finally {
    await handle.close();
  }
}
