// Clock warning (005:T021, research D-3): while online, the phone's clock is compared with the
// `Date` header of each answer. More than 5 minutes off → the header tells the guard, because the
// time of an offline entry is the phone's (FR-007) and the server would flag it.
import { useSyncExternalStore } from "react";

export const CLOCK_DRIFT_LIMIT_MS = 5 * 60_000;

let wrong = false;
const listeners = new Set<() => void>();

/** `fetch` that also checks the clock against the server's `Date` header. */
export function withClockCheck(doFetch: typeof fetch, now: () => number = Date.now): typeof fetch {
  return async (input, init) => {
    const response = await doFetch(input, init);
    const server = Date.parse(response.headers.get("date") ?? "");
    if (!Number.isNaN(server)) {
      const next = Math.abs(now() - server) > CLOCK_DRIFT_LIMIT_MS;
      if (next !== wrong) {
        wrong = next;
        for (const listener of listeners) listener();
      }
    }
    return response;
  };
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export const useClockWrong = (): boolean => useSyncExternalStore(subscribe, () => wrong);
