// 005:T014 — soak-test support (plan: « server counts per idempotency key »). The guard app's soak
// test sends 100 items through kills, a reboot and interrupted syncs, then asks how often each key
// reached the server and how often it was recorded: received ≥ 1 means not lost, applied = 1 means
// no duplicate. Registered only when TEST_SUPPORT=true, which loadConfig refuses in production.
// Under /v1/__test: outside the contract and its permission table, like the mock's /v1/__mock.
import { BASE_PATH } from "@visiteurs/contract";
import type { FastifyInstance } from "fastify";
import { z } from "zod";

import { sendProblem } from "../http/problem.js";

export interface KeyCount {
  /** Requests that reached the item handler with this key (first send and every retry). */
  received: number;
  /** Times the key was recorded (applied or quarantined); a replay does not count. */
  applied: number;
}

/** In memory, per process: a restart of the server starts the counts again. */
export class SyncCounters {
  private readonly counts = new Map<string, KeyCount>();

  private entry(key: string): KeyCount {
    let count = this.counts.get(key);
    if (!count) {
      count = { received: 0, applied: 0 };
      this.counts.set(key, count);
    }
    return count;
  }

  received(key: string): void {
    this.entry(key).received += 1;
  }

  applied(key: string): void {
    this.entry(key).applied += 1;
  }

  keys(): string[] {
    return [...this.counts.keys()];
  }

  get(key: string): KeyCount {
    return this.counts.get(key) ?? { received: 0, applied: 0 };
  }

  reset(): void {
    this.counts.clear();
  }
}

const Query = z.strictObject({
  /** Comma-separated idempotency keys; none → every key seen since the last reset. */
  keys: z.string().optional(),
});

export function registerTestSupportRoutes(app: FastifyInstance, counters: SyncCounters): void {
  app.get(`${BASE_PATH}/__test/sync-counters`, async (request, reply) => {
    const query = Query.safeParse(request.query);
    if (!query.success) {
      return sendProblem(reply, 400, "VALIDATION_FAILED", {
        fields: query.error.issues.map((i) => ({ path: i.path.join("."), message: i.message })),
      });
    }
    const keys = query.data.keys?.split(",").filter(Boolean);
    const items = (keys ?? counters.keys()).map((key) => ({ key, ...counters.get(key) }));
    return reply.send({
      items,
      duplicates: items.filter((i) => i.applied > 1).map((i) => i.key),
      missing: items.filter((i) => i.applied === 0).map((i) => i.key),
    });
  });

  app.post(`${BASE_PATH}/__test/sync-counters/reset`, async (_request, reply) => {
    counters.reset();
    return reply.code(204).send();
  });
}
