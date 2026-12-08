// Fake quarantined items for the detail screen of feature 005 (task 005:T009), shaped like
// `QuarantinedItemDetail` of the contract (GET /v1/quarantined-items/{id}). The screen reads items
// through `QuarantineSource`, so the contract mock (005:T011) or the backend replaces the fake
// without touching it (005:T025).
import type { QuarantinedItemDetail } from "@visiteurs/contract";
import { fakeProblem } from "./monitoring";

export interface QuarantineSource {
  /** `QUARANTINED_ITEM_NOT_FOUND` (404, `ApiError`) when the id is unknown. */
  getItem: (id: string) => Promise<QuarantinedItemDetail>;
}

/** Phone clock gap above which the server flags the item (research 005 D-3: 5 minutes). */
export const CLOCK_DRIFT_THRESHOLD_SECONDS = 300;

const item = (n: number) => `00000000-0000-4000-8000-00000000f${String(n).padStart(3, "0")}`;
const g01 = { id: "00000000-0000-4000-8000-0000000000a1", identifier: "g01" };
const g02 = { id: "00000000-0000-4000-8000-0000000000a2", identifier: "g02" };

/** The ids of the fake items, for tests and for the « À vérifier » fake list. */
export const FAKE_QUARANTINE_IDS = {
  alreadyOpen: item(1),
  unknownAuthor: item(2),
  clockOff: item(3),
} as const;

/** Three items: a plain refusal with a photo, an unknown author, and a phone clock 10 min off. */
export function createFakeQuarantine(now: () => number = Date.now): QuarantineSource {
  const received = new Date(now() - 2 * 3_600_000).toISOString();
  const captured = new Date(now() - 2 * 3_600_000 - 90_000).toISOString();
  const photo = {
    thumbUrl: "fake://photos/quarantine-1/thumb",
    fullUrl: "fake://photos/quarantine-1/full",
    expiresAt: new Date(now() + 10 * 60_000).toISOString(),
  };
  const items: QuarantinedItemDetail[] = [
    {
      id: FAKE_QUARANTINE_IDS.alreadyOpen,
      kind: "entry",
      reason: "VISIT_ALREADY_OPEN",
      payload: { plate: "1234567.123.16", bloc: 3, apartment: 8, capturedOffline: true },
      madeBy: g01,
      submittedBy: g01,
      capturedAt: captured,
      receivedAt: received,
      clockOffsetSeconds: 12,
      photo,
      reviewItemId: item(101),
    },
    {
      id: FAKE_QUARANTINE_IDS.unknownAuthor,
      kind: "exit",
      reason: "ATTRIBUTION_REJECTED",
      payload: { plate: "7654321.456.16", capturedOffline: true },
      madeBy: null,
      submittedBy: g02,
      capturedAt: captured,
      receivedAt: received,
      clockOffsetSeconds: 4,
      photo: null,
      reviewItemId: item(102),
    },
    {
      id: FAKE_QUARANTINE_IDS.clockOff,
      kind: "entry",
      reason: "EXIT_BEFORE_ENTRY",
      payload: { plate: "0012345.115.31", bloc: 9, apartment: 41, capturedOffline: true },
      madeBy: g02,
      submittedBy: g02,
      capturedAt: captured,
      receivedAt: received,
      clockOffsetSeconds: -600,
      photo: null,
      reviewItemId: item(103),
    },
  ];
  return {
    getItem: (id) => {
      const found = items.find((i) => i.id === id);
      return found
        ? Promise.resolve(structuredClone(found))
        : Promise.reject(fakeProblem(404, "QUARANTINED_ITEM_NOT_FOUND"));
    },
  };
}
