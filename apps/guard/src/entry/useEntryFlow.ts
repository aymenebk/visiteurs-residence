// Entry flow state (002:T020, US1, US3): photo or « sans photo » → plate checked and validated by
// the guard (FR-002, FR-003) → lookup → known vehicle prefilled / first visit with required
// Bloc and Apartment (FR-006, FR-007) → non-standard plate confirmed (FR-004) → send.
// « Déjà présent » (T021, US4, FR-010): a vehicle with an open visit gets a warning and the
// guard chooses to close that visit with the new entry, or leaves without recording anything.
// OCR (T019) will prefill the plate after the photo; until then the guard types it.
import {
  ApiError,
  isStandardPlate,
  normalizePlate,
  type EntryRequest,
  type PhotoUpload,
  type VehicleRecord,
  type Visit,
} from "@visiteurs/contract";
import * as Crypto from "expo-crypto";
import { useCallback, useRef, useState } from "react";

import { messageFor, useSession } from "../session/SessionContext";

export type EntryStep = "capture" | "plate" | "details" | "done";

export type EntryLookup =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "known"; record: VehicleRecord }
  | { status: "new" }
  | { status: "error"; message: string };

export interface EntryState {
  step: EntryStep;
  photo: PhotoUpload | null;
  withoutPhoto: boolean;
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
}

const INITIAL: EntryState = {
  step: "capture",
  photo: null,
  withoutPhoto: false,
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
};

export function useEntryFlow(newKey: () => string = () => Crypto.randomUUID()) {
  const { authenticated } = useSession();
  const [state, setState] = useState<EntryState>(INITIAL);
  /** Kept across retries of the same entry; cleared when the guard changes what is sent. */
  const key = useRef<string | null>(null);
  const update = useCallback((patch: Partial<EntryState>) => {
    setState((s) => ({ ...s, ...patch }));
  }, []);

  const normalized = normalizePlate(state.plateText);
  const standard = normalized !== "" && isStandardPlate(normalized);
  const canValidate = normalized !== "" && (standard || state.confirmed);
  const canSend =
    state.plate !== null &&
    state.bloc !== null &&
    state.apartment !== null &&
    (state.alreadyOpen === null || state.closePrevious) &&
    !state.sending;

  const lookup = useCallback(
    async (plate: string) => {
      update({ lookup: { status: "loading" } });
      try {
        const record = await authenticated((api) => api.lookupVehicle({ plate }));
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
        } else {
          update({ lookup: { status: "error", message: messageFor(error) } });
        }
      }
    },
    [authenticated, update],
  );

  const actions = {
    photoTaken: (photo: PhotoUpload) => update({ photo, withoutPhoto: false, step: "plate" }),
    /** No photo possible: typed plate, the passage is flagged « sans photo » (FR-012). */
    noPhoto: () => update({ photo: null, withoutPhoto: true, step: "plate" }),
    retakePhoto: () => update({ step: "capture" }),
    setPlateText: (plateText: string) => update({ plateText, confirmed: false }),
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
      try {
        const result = await authenticated((api) =>
          api.registerEntry({ data, ...(state.photo && { photo: state.photo }) }),
        );
        if (result.status === 202) throw new Error("unexpected quarantine for an online entry");
        key.current = null;
        update({ sending: false, visit: result.visit, step: "done" });
      } catch (error) {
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
