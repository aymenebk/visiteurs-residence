// What the phone knows about a plate while offline (005:T020, spec US5, FR-011): the snapshots, plus
// the effect of the items this phone has queued but the server has not applied yet. Always shown as
// possibly out of date.
import {
  normalizePlate,
  type Bloc,
  type GuardRef,
  type PresentVisits,
  type VehicleRecord,
  type Visit,
} from "@visiteurs/contract";

import type { OfflineQueue } from "../db/queue";
import { toVehicleRecord } from "./record";
import type { OfflineCache } from "./snapshots";

export interface PlateKnowledge {
  /** The phone has information about this plate; false → handled as a first visit (US5-3). */
  known: boolean;
  /** The phone believes the vehicle is inside → the « déjà présent » warning (spec 002 US4). */
  alreadyPresent: boolean;
  /** The open visit as last seen, if the phone believes the vehicle is inside because of it. */
  openVisit: Visit | null;
  lastDestination: { bloc: number; apartment: number } | null;
  /** Most recent first, as last fetched (may be missing recent visits). */
  history: Visit[];
  /** Oldest snapshot used, device clock ms: « données du HH:MM ». Null when nothing was used. */
  dataFrom: number | null;
  /** The answer also depends on items still waiting in the queue. */
  includesQueuedItems: boolean;
  /** The entry still in the queue that makes the phone believe the vehicle is inside, if any. */
  queuedEntry: {
    idempotencyKey: string;
    capturedAt: string;
    bloc: number;
    apartment: number;
  } | null;
}

export class OfflineKnowledge {
  constructor(
    private readonly cache: OfflineCache,
    private readonly queue: OfflineQueue,
  ) {}

  /** Keeps the answer of an online lookup; failing to write it never disturbs the guard. */
  remember(record: VehicleRecord): void {
    void this.cache.saveVehicle(record, Date.now()).catch(() => undefined);
  }

  /** Bloc contacts as last fetched, so a representative can still be phoned (research D-6). */
  async blocs(): Promise<Bloc[] | null> {
    return (await this.cache.blocs())?.data ?? null;
  }

  /** Vehicles inside as last fetched, corrected by the queue; null when never fetched. */
  async present(guard: GuardRef): Promise<{ data: PresentVisits; dataFrom: number } | null> {
    const snapshot = await this.cache.present();
    if (!snapshot) return null;
    const inside = new Map(snapshot.data.map((v) => [v.plate, v]));
    const queuedPlates = new Set(
      (await this.waiting()).flatMap(({ kind, payload }) =>
        kind !== "call" && "plate" in payload ? [normalizePlate(payload.plate)] : [],
      ),
    );
    for (const plate of queuedPlates) {
      const open = toVehicleRecord(plate, await this.lookup(plate), guard)?.openVisit;
      if (open) inside.set(plate, open);
      else inside.delete(plate);
    }
    const items = [...inside.values()].sort(
      (a, b) => Date.parse(a.entry.at) - Date.parse(b.entry.at),
    );
    return { data: { count: items.length, items }, dataFrom: snapshot.fetchedAt };
  }

  /** Items captured here and not yet applied by the server, in the order they will be sent. */
  private async waiting() {
    return [...(await this.queue.list("pending")), ...(await this.queue.list("sending"))].sort(
      (a, b) => a.seq - b.seq,
    );
  }

  async lookup(rawPlate: string): Promise<PlateKnowledge> {
    const plate = normalizePlate(rawPlate);
    const vehicle = await this.cache.vehicle(plate);
    const present = await this.cache.present();

    const inList = present?.data.find((v) => v.plate === plate) ?? null;
    const record = vehicle?.data ?? null;
    let alreadyPresent = inList !== null || record?.openVisit != null;
    let openVisit: Visit | null = inList ?? record?.openVisit ?? null;
    let lastDestination: PlateKnowledge["lastDestination"] =
      record?.lastDestination ??
      (inList ? { bloc: inList.bloc, apartment: inList.apartment } : null);
    let known = record !== null || inList !== null;
    const times = [vehicle?.fetchedAt, inList ? present?.fetchedAt : undefined].filter(
      (t): t is number => t !== undefined,
    );

    let includesQueuedItems = false;
    let queuedEntry: PlateKnowledge["queuedEntry"] = null;
    for (const item of await this.waiting()) {
      if (item.kind === "call" || !("plate" in item.payload)) continue;
      if (normalizePlate(item.payload.plate) !== plate) continue;
      includesQueuedItems = true;
      known = true;
      if (item.kind === "entry" && "bloc" in item.payload) {
        alreadyPresent = true;
        openVisit = null; // the visit exists only in the queue
        queuedEntry = {
          idempotencyKey: item.idempotencyKey,
          capturedAt: item.capturedAt,
          bloc: item.payload.bloc,
          apartment: item.payload.apartment,
        };
        lastDestination = { bloc: item.payload.bloc, apartment: item.payload.apartment };
      } else if (item.kind === "exit") {
        alreadyPresent = false;
        openVisit = null;
        queuedEntry = null;
      }
    }

    return {
      known,
      alreadyPresent,
      openVisit,
      lastDestination,
      history: record?.history ?? [],
      dataFrom: times.length > 0 ? Math.min(...times) : null,
      includesQueuedItems,
      queuedEntry,
    };
  }
}
