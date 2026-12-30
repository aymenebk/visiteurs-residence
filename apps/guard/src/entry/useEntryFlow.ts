// Entry flow state (002:T020, US1, US3): photo or « sans photo » → plate checked and validated by
// the guard (FR-002, FR-003) → lookup → known vehicle prefilled / first visit with required
// Bloc and Apartment (FR-006, FR-007) → non-standard plate confirmed (FR-004) → send.
// « Déjà présent » (T021, US4, FR-010): a vehicle with an open visit gets a warning and the
// guard chooses to close that visit with the new entry, or leaves without recording anything.
// OCR (T019, T020): the plate read on the photo prefills the field; the guard checks it (FR-003).
import {
  ApiError,
  isStandardPlate,
  NetworkError,
  type EntryRequest,
  type PhotoUpload,
  type VehicleRecord,
  type Visit,
} from "@visiteurs/contract";
import * as Crypto from "expo-crypto";
import { useCallback, useRef, useState } from "react";

import { toVehicleRecord } from "../offline/cache/record";
import { useOfflineMode } from "../offline/OfflineContext";
import type { PlateReading } from "../ocr/readPlate";
import { messageFor, useSession } from "../session/SessionContext";
import { checkPlate } from "./plate";

export type EntryStep = "capture" | "plate" | "details" | "done";

/**
 * OCR on the photo (T019): `none` without photo or OCR; `reading` until ML Kit answers; then how the
 * plate was found (`read`, `suggested`, `partial`) or `unread` (nothing read, or the guard typed first).
 */
export type EntryOcr = "none" | "reading" | PlateReading["source"] | "unread";

export type EntryLookup =
  | { status: "idle" }
  | { status: "loading" }
  /** `dataFrom`: offline, when the phone last fetched this (null: only from its own queue). */
  | { status: "known"; record: VehicleRecord; dataFrom?: number | null }
  | { status: "new" }
  | { status: "error"; message: string };

export interface EntryState {
  step: EntryStep;
  photo: PhotoUpload | null;
  withoutPhoto: boolean;
  ocr: EntryOcr;
  plateText: string;
  confirmed: boolean;
  /** Normalized plate once the guard validated it. */
  plate: string | null;
  /** When the guard validated the plate: the item's capture time (ItemTiming). */
  capturedAt: string | null;
  lookup: EntryLookup;
  bloc: number | null;
  apartment: number | null;
  /** The vehicle's open visit, from the lookup or from a 409 at send time (US4-1). */
  alreadyOpen: Visit | null;
  /** The guard accepted to close `alreadyOpen` with this entry (US4-2). */
  closePrevious: boolean;
  sending: boolean;
  sendMessage: string | null;
  visit: Visit | null;
  /** The entry was written to the queue on this phone (005:T016): sent when the network returns. */
  queued: boolean;
}

const INITIAL: EntryState = {
  step: "capture",
  photo: null,
  withoutPhoto: false,
  ocr: "none",
  plateText: "",
  confirmed: false,
  plate: null,
  capturedAt: null,
  lookup: { status: "idle" },
  bloc: null,
  apartment: null,
  alreadyOpen: null,
  closePrevious: false,
  sending: false,
  sendMessage: null,
  visit: null,
  queued: false,
};

export function useEntryFlow(newKey: () => string = () => Crypto.randomUUID()) {
  const { authenticated, guard } = useSession();
  const { offline, capture, knowledge } = useOfflineMode();
  const [state, setState] = useState<EntryState>(INITIAL);
  /** Kept across retries of the same entry; cleared when the guard changes what is sent. */
  const key = useRef<string | null>(null);
  /** The photo whose OCR answer may still fill the plate field. */
  const ocrFor = useRef<object | null>(null);
  const update = useCallback((patch: Partial<EntryState>) => {
    setState((s) => ({ ...s, ...patch }));
  }, []);

  const { normalized, standard, canValidate } = checkPlate(state.plateText, state.confirmed);
  const canSend =
    state.plate !== null &&
    state.bloc !== null &&
    state.apartment !== null &&
    (state.alreadyOpen === null || state.closePrevious) &&
    !state.sending;

  const lookup = useCallback(
    async (plate: string) => {
      update({ lookup: { status: "loading" } });
      /** What the phone knows from its snapshots and its queue (US5), possibly out of date. */
      const lookupHere = async (): Promise<boolean> => {
        if (!knowledge || !guard) return false;
        const known = await knowledge.lookup(plate);
        const record = toVehicleRecord(plate, known, guard);
        setState((s) => ({
          ...s,
          lookup: record
            ? { status: "known", record, dataFrom: known.dataFrom }
            : { status: "new" },
          alreadyOpen: record?.openVisit ?? null,
          bloc: s.bloc ?? record?.lastDestination.bloc ?? null,
          apartment: s.apartment ?? record?.lastDestination.apartment ?? null,
        }));
        return true;
      };
      if (offline && (await lookupHere())) return;
      try {
        const record = await authenticated((api) => api.lookupVehicle({ plate }));
        knowledge?.remember(record);
        // Known vehicle: last Bloc/Apartment offered for confirmation or change (US3-1).
        setState((s) => ({
          ...s,
          lookup: { status: "known", record },
          alreadyOpen: record.openVisit,
          bloc: s.bloc ?? record.lastDestination.bloc,
          apartment: s.apartment ?? record.lastDestination.apartment,
        }));
      } catch (error) {
        if (error instanceof ApiError && error.problem.code === "VEHICLE_NOT_FOUND") {
          update({ lookup: { status: "new" } });
        } else if (!(error instanceof NetworkError && (await lookupHere()))) {
          // A network without the server behind it must not stop the gate: same as offline.
          update({ lookup: { status: "error", message: messageFor(error) } });
        }
      }
    },
    [authenticated, guard, knowledge, offline, update],
  );

  const actions = {
    /**
     * The plate step opens at once; `reading`, when given, fills the field when ML Kit answers,
     * unless the guard has typed meanwhile or taken another photo.
     */
    photoTaken: (photo: PhotoUpload, reading?: Promise<PlateReading | null>) => {
      const token = {};
      ocrFor.current = reading ? token : null;
      update({
        photo,
        withoutPhoto: false,
        step: "plate",
        plateText: "",
        confirmed: false,
        ocr: reading ? "reading" : "none",
      });
      void reading
        ?.catch(() => null)
        .then((r) => {
          if (ocrFor.current !== token) return;
          ocrFor.current = null;
          update(r ? { plateText: r.plate, ocr: r.source } : { ocr: "unread" });
        });
    },
    /** No photo possible: typed plate, the passage is flagged « sans photo » (FR-012). */
    noPhoto: () => {
      ocrFor.current = null;
      update({ photo: null, withoutPhoto: true, step: "plate", ocr: "none" });
    },
    retakePhoto: () => {
      ocrFor.current = null;
      update({ step: "capture" });
    },
    setPlateText: (plateText: string) => {
      if (ocrFor.current) {
        // The guard types before ML Kit answers: their text wins.
        ocrFor.current = null;
        update({ plateText, confirmed: false, ocr: "unread" });
      } else {
        update({ plateText, confirmed: false });
      }
    },
    setConfirmed: (confirmed: boolean) => update({ confirmed }),
    /** FR-003: nothing is looked up or recorded before this. */
    validatePlate: () => {
      if (!canValidate) return;
      key.current = null;
      update({
        plate: normalized,
        capturedAt: new Date().toISOString(),
        step: "details",
        bloc: null,
        apartment: null,
        alreadyOpen: null,
        closePrevious: false,
        sendMessage: null,
      });
      void lookup(normalized);
    },
    retryLookup: () => {
      if (state.plate) void lookup(state.plate);
    },
    editPlate: () => {
      key.current = null;
      update({
        step: "plate",
        plate: null,
        lookup: { status: "idle" },
        alreadyOpen: null,
        closePrevious: false,
        sendMessage: null,
      });
    },
    setBloc: (bloc: number) => {
      key.current = null;
      update({ bloc });
    },
    setApartment: (apartment: number) => {
      key.current = null;
      update({ apartment });
    },
    /** US4-2: the old visit is closed by the server with this entry's time and guard. */
    acceptClosePrevious: () => {
      key.current = null;
      update({ closePrevious: true, sendMessage: null });
    },
    send: async () => {
      if (!canSend || state.plate === null || state.bloc === null || state.apartment === null) {
        return;
      }
      key.current ??= newKey();
      const data: EntryRequest = {
        idempotencyKey: key.current,
        capturedAt: state.capturedAt ?? new Date().toISOString(),
        capturedOffline: false,
        sentAt: new Date().toISOString(),
        plate: state.plate,
        plateNonStandardConfirmed: !isStandardPlate(state.plate) && state.confirmed,
        bloc: state.bloc,
        apartment: state.apartment,
        withoutPhoto: state.withoutPhoto,
        closePreviousOpenVisit: state.closePrevious,
      };
      update({ sending: true, sendMessage: null });
      /** Writes the entry to the queue (005:T016); false when this phone cannot (no queue/guard). */
      const queueIt = async (): Promise<boolean> => {
        if (!capture || !guard) return false;
        try {
          await capture.entry(data, { guardId: guard.id, photo: state.photo });
          key.current = null;
          update({ sending: false, queued: true, step: "done" });
        } catch (error) {
          update({ sending: false, sendMessage: messageFor(error) });
        }
        return true;
      };
      if (offline && (await queueIt())) return;
      try {
        const result = await authenticated((api) =>
          api.registerEntry({ data, ...(state.photo && { photo: state.photo }) }),
        );
        if (result.status === 202) throw new Error("unexpected quarantine for an online entry");
        key.current = null;
        update({ sending: false, visit: result.visit, step: "done" });
      } catch (error) {
        // The network dropped during the send: the same entry (same key) goes to the queue.
        if (error instanceof NetworkError && (await queueIt())) return;
        const open = openVisitOf(error);
        if (open) {
          // Another guard recorded an entry since the lookup: same warning, same choice (US4-1).
          key.current = null;
          update({ sending: false, alreadyOpen: open, closePrevious: false, sendMessage: null });
        } else {
          update({ sending: false, sendMessage: messageFor(error) });
        }
      }
    },
    restart: () => {
      key.current = null;
      ocrFor.current = null;
      setState(INITIAL);
    },
  };

  return { state, normalized, standard, canValidate, canSend, ...actions };
}

export type EntryFlow = ReturnType<typeof useEntryFlow>;

/** The open visit carried by a 409 VISIT_ALREADY_OPEN answer (rules-and-errors.md). */
function openVisitOf(error: unknown): Visit | null {
  if (!(error instanceof ApiError) || error.problem.code !== "VISIT_ALREADY_OPEN") return null;
  const open = (error.problem as { openVisit?: Visit }).openVisit;
  return open ?? null;
}
