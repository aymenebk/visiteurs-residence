// Exit flow state (002:T022, US2): photo or « sans photo » → plate validated by the guard (FR-003)
// → lookup → open visit shown with Bloc, Apartment, entry time and history (FR-013) → « Sortie du
// véhicule » closes it with the server's time, the guard and the exit photo (FR-014). Without an
// open visit the guard is warned, and may record a « sortie sans entrée » (FR-015): flagged for
// the Responsable, no visit opened or closed.
import {
  ApiError,
  isStandardPlate,
  NetworkError,
  type ExitRequest,
  type ExitWithoutEntryEvent,
  type PhotoUpload,
  type VehicleRecord,
  type Visit,
} from "@visiteurs/contract";
import * as Crypto from "expo-crypto";
import { useCallback, useRef, useState } from "react";

import { checkPlate } from "../entry/plate";
import { toVehicleRecord } from "../offline/cache/record";
import { useOfflineMode } from "../offline/OfflineContext";
import { messageFor, useSession } from "../session/SessionContext";

export type ExitStep = "capture" | "plate" | "details" | "done";

export type ExitLookup =
  | { status: "idle" }
  | { status: "loading" }
  /** The vehicle is inside: its open visit is the one to close (US2-1). */
  | { status: "open"; record: VehicleRecord; visit: Visit; dataFrom?: number | null }
  /** No open visit (US2-4): a known vehicle that left, or a plate never seen (record null). */
  | { status: "noOpen"; record: VehicleRecord | null; dataFrom?: number | null }
  | { status: "error"; message: string };

export type ExitResult =
  | { kind: "closed"; visit: Visit }
  | { kind: "withoutEntry"; event: ExitWithoutEntryEvent }
  /** Written to the queue on this phone (005:T016): sent when the network returns. */
  | { kind: "queued"; plate: string; withoutEntry: boolean };

export interface ExitState {
  step: ExitStep;
  photo: PhotoUpload | null;
  withoutPhoto: boolean;
  plateText: string;
  confirmed: boolean;
  plate: string | null;
  capturedAt: string | null;
  lookup: ExitLookup;
  sending: boolean;
  sendMessage: string | null;
  result: ExitResult | null;
}

const INITIAL: ExitState = {
  step: "capture",
  photo: null,
  withoutPhoto: false,
  plateText: "",
  confirmed: false,
  plate: null,
  capturedAt: null,
  lookup: { status: "idle" },
  sending: false,
  sendMessage: null,
  result: null,
};

export function useExitFlow(newKey: () => string = () => Crypto.randomUUID()) {
  const { authenticated, guard } = useSession();
  const { offline, capture, knowledge } = useOfflineMode();
  const [state, setState] = useState<ExitState>(INITIAL);
  /** Kept across retries of the same exit; a new key for a different request. */
  const key = useRef<string | null>(null);
  const update = useCallback((patch: Partial<ExitState>) => {
    setState((s) => ({ ...s, ...patch }));
  }, []);

  const { normalized, standard, canValidate } = checkPlate(state.plateText, state.confirmed);

  const lookup = useCallback(
    async (plate: string) => {
      update({ lookup: { status: "loading" } });
      /** What the phone knows from its snapshots and its queue, possibly out of date. */
      const lookupHere = async (): Promise<boolean> => {
        if (!knowledge || !guard) return false;
        const known = await knowledge.lookup(plate);
        const record = toVehicleRecord(plate, known, guard);
        const { dataFrom } = known;
        update({
          lookup: record?.openVisit
            ? { status: "open", record, visit: record.openVisit, dataFrom }
            : { status: "noOpen", record, dataFrom },
        });
        return true;
      };
      if (offline && (await lookupHere())) return;
      try {
        const record = await authenticated((api) => api.lookupVehicle({ plate }));
        knowledge?.remember(record);
        update({
          lookup: record.openVisit
            ? { status: "open", record, visit: record.openVisit }
            : { status: "noOpen", record },
        });
      } catch (error) {
        if (error instanceof ApiError && error.problem.code === "VEHICLE_NOT_FOUND") {
          update({ lookup: { status: "noOpen", record: null } });
        } else if (!(error instanceof NetworkError && (await lookupHere()))) {
          // A network without the server behind it must not stop the gate: same as offline.
          update({ lookup: { status: "error", message: messageFor(error) } });
        }
      }
    },
    [authenticated, guard, knowledge, offline, update],
  );

  const send = async (recordWithoutEntry: boolean) => {
    if (state.plate === null || state.sending) return;
    key.current ??= newKey();
    const data: ExitRequest = {
      idempotencyKey: key.current,
      capturedAt: state.capturedAt ?? new Date().toISOString(),
      capturedOffline: false,
      sentAt: new Date().toISOString(),
      plate: state.plate,
      plateNonStandardConfirmed: !isStandardPlate(state.plate) && state.confirmed,
      withoutPhoto: state.withoutPhoto,
      recordWithoutEntry,
    };
    update({ sending: true, sendMessage: null });
    /** Writes the exit to the queue (005:T016); false when this phone cannot (no queue/guard). */
    const queueIt = async (): Promise<boolean> => {
      if (!capture || !guard || state.plate === null) return false;
      try {
        await capture.exit(data, { guardId: guard.id, photo: state.photo });
        key.current = null;
        update({
          sending: false,
          step: "done",
          result: { kind: "queued", plate: data.plate, withoutEntry: recordWithoutEntry },
        });
      } catch (error) {
        update({ sending: false, sendMessage: messageFor(error) });
      }
      return true;
    };
    if (offline && (await queueIt())) return;
    try {
      const sent = await authenticated((api) =>
        api.registerExit({ data, ...(state.photo && { photo: state.photo }) }),
      );
      if (sent.status === 202) throw new Error("unexpected quarantine for an online exit");
      key.current = null;
      update({
        sending: false,
        step: "done",
        result:
          sent.status === 200
            ? { kind: "closed", visit: sent.visit }
            : { kind: "withoutEntry", event: sent.exitWithoutEntry },
      });
    } catch (error) {
      // The network dropped during the send: the same exit (same key) goes to the queue.
      if (error instanceof NetworkError && (await queueIt())) return;
      if (error instanceof ApiError && error.problem.code === "NO_OPEN_VISIT") {
        // The visit was closed meanwhile (another guard): warn as for a vehicle not inside.
        key.current = null;
        const record = state.lookup.status === "open" ? state.lookup.record : null;
        update({ sending: false, lookup: { status: "noOpen", record } });
      } else {
        update({ sending: false, sendMessage: messageFor(error) });
      }
    }
  };

  return {
    state,
    normalized,
    standard,
    canValidate,
    photoTaken: (photo: PhotoUpload) => update({ photo, withoutPhoto: false, step: "plate" }),
    noPhoto: () => update({ photo: null, withoutPhoto: true, step: "plate" }),
    retakePhoto: () => update({ step: "capture" }),
    setPlateText: (plateText: string) => update({ plateText, confirmed: false }),
    setConfirmed: (confirmed: boolean) => update({ confirmed }),
    validatePlate: () => {
      if (!canValidate) return;
      key.current = null;
      update({
        plate: normalized,
        capturedAt: new Date().toISOString(),
        step: "details",
        sendMessage: null,
      });
      void lookup(normalized);
    },
    retryLookup: () => {
      if (state.plate) void lookup(state.plate);
    },
    editPlate: () => {
      key.current = null;
      update({ step: "plate", plate: null, lookup: { status: "idle" }, sendMessage: null });
    },
    /** « Sortie du véhicule » (US2-2). */
    confirmExit: () => send(false),
    /** « Sortie sans entrée » after the warning (US2-5). */
    recordWithoutEntry: () => send(true),
    restart: () => {
      key.current = null;
      setState(INITIAL);
    },
  };
}

export type ExitFlow = ReturnType<typeof useExitFlow>;
