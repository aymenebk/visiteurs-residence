// Data for the vehicle record and the present list (002:T023), through the session's
// `authenticated()` so an expired or revoked session sends the guard back to login (001:T033).
import {
  ApiError,
  NetworkError,
  type PresentVisits,
  type VehicleRecord,
} from "@visiteurs/contract";
import { useCallback, useEffect, useRef, useState } from "react";

import { toVehicleRecord } from "../offline/cache/record";
import { useOfflineMode } from "../offline/OfflineContext";
import { messageFor, useSession } from "../session/SessionContext";

export type RecordState =
  | { status: "loading" }
  /** `dataFrom`: without the server, when the phone last fetched this (null: only its own queue). */
  | { status: "loaded"; record: VehicleRecord; dataFrom?: number | null }
  /** The plate has no visit yet (US5-2; decision 1 of 2026-12-03). */
  | { status: "notFound" }
  | { status: "error"; message: string };

/** Looks up a validated plate (FR-003: only called after the guard validated it). */
export function useVehicleRecord(plate: string): { state: RecordState; reload: () => void } {
  const { authenticated, guard } = useSession();
  const { offline, knowledge } = useOfflineMode();
  const [state, setState] = useState<RecordState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    /** What the phone knows (005 FR-011); a plate it never saw is not « not found » on the server. */
    const lookupHere = async (): Promise<RecordState | null> => {
      if (!knowledge || !guard) return null;
      const known = await knowledge.lookup(plate);
      const record = toVehicleRecord(plate, known, guard);
      return record && { status: "loaded", record, dataFrom: known.dataFrom };
    };
    const load = async (): Promise<RecordState> => {
      const here = offline ? await lookupHere() : null;
      if (here) return here;
      try {
        const record = await authenticated((api) => api.lookupVehicle({ plate }));
        knowledge?.remember(record);
        return { status: "loaded", record };
      } catch (error) {
        if (error instanceof ApiError && error.problem.code === "VEHICLE_NOT_FOUND") {
          return { status: "notFound" };
        }
        const fallback = error instanceof NetworkError ? await lookupHere() : null;
        return fallback ?? { status: "error", message: messageFor(error) };
      }
    };
    load().then(
      (next) => active && setState(next),
      (error: unknown) => active && setState({ status: "error", message: messageFor(error) }),
    );
    return () => {
      active = false;
    };
  }, [authenticated, guard, knowledge, offline, plate, attempt]);

  return { state, reload: useCallback(() => setAttempt((n) => n + 1), []) };
}

export interface PresentState {
  data: PresentVisits | null;
  /** Set when the list comes from the phone, not the server: when it was fetched. */
  dataFrom?: number;
  loading: boolean;
  message: string | null;
}

/** Vehicles inside now (FR-017). `reload` keeps the last list on screen while it refreshes. */
export function usePresentVisits(): PresentState & { reload: () => Promise<void> } {
  const { authenticated, guard } = useSession();
  const { offline, knowledge } = useOfflineMode();
  const [state, setState] = useState<PresentState>({ data: null, loading: true, message: null });
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const reload = useCallback(async () => {
    setState((s) => ({ ...s, loading: true }));
    const showHere = async (): Promise<boolean> => {
      const here = guard && (await knowledge?.present(guard));
      if (here && mounted.current) setState({ ...here, loading: false, message: null });
      return Boolean(here);
    };
    try {
      if (offline && (await showHere())) return;
      const data = await authenticated((api) => api.listPresentVisits());
      if (mounted.current) setState({ data, loading: false, message: null });
    } catch (error) {
      if (error instanceof NetworkError && (await showHere().catch(() => false))) return;
      if (mounted.current) setState((s) => ({ ...s, loading: false, message: messageFor(error) }));
    }
  }, [authenticated, guard, knowledge, offline]);

  return { ...state, reload };
}
