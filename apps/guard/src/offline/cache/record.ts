// A `VehicleRecord` made from what the phone knows (005:T016): the offline lookup of the entry and
// exit flows. Possibly out of date: it comes from the snapshots and from the items still queued.
import type { GuardRef, VehicleRecord, Visit } from "@visiteurs/contract";

import type { PlateKnowledge } from "./knowledge";

const NO_ID = "00000000-0000-4000-8000-000000000000";

/** The visit the phone believes is open because of an entry still in the queue. */
function queuedVisit(plate: string, k: PlateKnowledge, guard: GuardRef): Visit | null {
  if (!k.queuedEntry) return null;
  return {
    id: k.queuedEntry.idempotencyKey,
    vehicleId: k.history[0]?.vehicleId ?? NO_ID,
    plate,
    plateNonStandard: false,
    bloc: k.queuedEntry.bloc,
    apartment: k.queuedEntry.apartment,
    entry: {
      at: k.queuedEntry.capturedAt,
      guard,
      offline: true,
      withoutPhoto: false,
      hasPhoto: false,
    },
    exit: null,
    closedOnReentry: false,
  };
}

/** Null when the phone knows nothing about the plate (handled as a first visit, US5-3). */
export function toVehicleRecord(
  plate: string,
  k: PlateKnowledge,
  guard: GuardRef,
): VehicleRecord | null {
  if (!k.known || !k.lastDestination) return null;
  const openVisit = k.openVisit ?? (k.alreadyPresent ? queuedVisit(plate, k, guard) : null);
  return {
    vehicleId: openVisit?.vehicleId ?? k.history[0]?.vehicleId ?? NO_ID,
    plate,
    plateNonStandard: false,
    status: k.alreadyPresent ? "present" : "exited",
    lastDestination: k.lastDestination,
    openVisit,
    history: k.history,
  };
}
