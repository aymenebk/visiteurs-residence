// Data for the vehicle record and the present list (002:T023), through the session's
// `authenticated()` so an expired or revoked session sends the guard back to login (001:T033).
import { ApiError, type PresentVisits, type VehicleRecord } from "@visiteurs/contract";
import { useCallback, useEffect, useRef, useState } from "react";

import { useOfflineMode } from "../offline/OfflineContext";
import { messageFor, useSession } from "../session/SessionContext";

export type RecordState =
  | { status: "loading" }
  | { status: "loaded"; record: VehicleRecord }
  /** The plate has no visit yet (US5-2; decision 1 of 2026-12-03). */
  | { status: "notFound" }
  | { status: "error"; message: string };

/** Looks up a validated plate (FR-003: only called after the guard validated it). */
export function useVehicleRecord(plate: string): { state: RecordState; reload: () => void } {
  const { authenticated } = useSession();
  const { knowledge } = useOfflineMode();
  const [state, setState] = useState<RecordState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setState({ status: "loading" });
    authenticated((api) => api.lookupVehicle({ plate })).then(
      (record) => {
        knowledge?.remember(record);
        if (active) setState({ status: "loaded", record });
      },
      (error: unknown) => {
        if (!active) return;
        if (error instanceof ApiError && error.problem.code === "VEHICLE_NOT_FOUND") {
          setState({ status: "notFound" });
        } else {
          setState({ status: "error", message: messageFor(error) });
        }
      },
    );
    return () => {
      active = false;
    };
  }, [authenticated, knowledge, plate, attempt]);

  return { state, reload: useCallback(() => setAttempt((n) => n + 1), []) };
}

export interface PresentState {
  data: PresentVisits | null;
  loading: boolean;
  message: string | null;
}

/** Vehicles inside now (FR-017). `reload` keeps the last list on screen while it refreshes. */
export function usePresentVisits(): PresentState & { reload: () => Promise<void> } {
  const { authenticated } = useSession();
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
    try {
      const data = await authenticated((api) => api.listPresentVisits());
      if (mounted.current) setState({ data, loading: false, message: null });
    } catch (error) {
      if (mounted.current) setState((s) => ({ ...s, loading: false, message: messageFor(error) }));
    }
  }, [authenticated]);

  return { ...state, reload };
}
