// Data for the call screen (002:T024): Blocs fetched each time the screen opens (FR-018, the
// server sends Cache-Control: no-store), and the call recorded through POST /calls (FR-019, FR-021).
import { NetworkError, type Bloc, type CallRequest } from "@visiteurs/contract";
import * as Crypto from "expo-crypto";
import { useCallback, useEffect, useRef, useState } from "react";

import { useOfflineMode } from "../offline/OfflineContext";
import { messageFor, useSession } from "../session/SessionContext";

export interface BlocsState {
  blocs: Bloc[] | null;
  loading: boolean;
  message: string | null;
}

/** Current Blocs and representatives; call `reload` when the screen is shown. */
export function useBlocs(): BlocsState & { reload: () => Promise<void> } {
  const { authenticated } = useSession();
  const { knowledge } = useOfflineMode();
  const [state, setState] = useState<BlocsState>({ blocs: null, loading: true, message: null });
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
      const blocs = await authenticated((api) => api.listBlocs());
      if (mounted.current) setState({ blocs, loading: false, message: null });
    } catch (error) {
      // No network: the contacts as last fetched, so the guard can still call; the message stays.
      const cached = error instanceof NetworkError ? await knowledge?.blocs() : null;
      if (mounted.current) {
        setState((s) => ({
          blocs: cached ?? s.blocs,
          loading: false,
          message: messageFor(error),
        }));
      }
    }
  }, [authenticated, knowledge]);

  return { ...state, reload };
}

export type CallStatus = "idle" | "saving" | "saved" | "error";

export interface CallToRecord {
  bloc: number;
  vehicleId?: string;
  /** Optional reason (FR-019), at most 200 characters; blank means none. */
  reason?: string;
}

/**
 * Records a call once the dialer has opened. The idempotency key is kept until the call is saved,
 * so « Réessayer » after a network error never records the same call twice (research 002 D-6).
 */
export function useRecordCall(newKey: () => string = () => Crypto.randomUUID()) {
  const { authenticated, guard } = useSession();
  const { offline, capture } = useOfflineMode();
  const [status, setStatus] = useState<CallStatus>("idle");
  /** The call was written to the queue on this phone (005:T016): sent when the network returns. */
  const [queued, setQueued] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const pending = useRef<{ key: string; capturedAt: string; call: CallToRecord } | null>(null);

  const send = useCallback(async () => {
    const item = pending.current;
    if (!item) return;
    setStatus("saving");
    setMessage(null);
    const reason = item.call.reason?.trim();
    const request: CallRequest = {
      idempotencyKey: item.key,
      capturedAt: item.capturedAt,
      capturedOffline: false,
      sentAt: new Date().toISOString(),
      bloc: item.call.bloc,
      ...(item.call.vehicleId && { vehicleId: item.call.vehicleId }),
      ...(reason && { reason }),
    };
    /** Writes the call to the queue (005:T016); false when this phone cannot (no queue/guard). */
    const queueIt = async (): Promise<boolean> => {
      if (!capture || !guard) return false;
      try {
        await capture.call(request, { guardId: guard.id });
        pending.current = null;
        setQueued(true);
        setStatus("saved");
      } catch (error) {
        setStatus("error");
        setMessage(messageFor(error));
      }
      return true;
    };
    if (offline && (await queueIt())) return;
    try {
      await authenticated((api) => api.recordCall(request));
      pending.current = null;
      setQueued(false);
      setStatus("saved");
    } catch (error) {
      // The network dropped during the send: the same call (same key) goes to the queue.
      if (error instanceof NetworkError && (await queueIt())) return;
      setStatus("error");
      setMessage(messageFor(error));
    }
  }, [authenticated, capture, guard, offline]);

  const record = useCallback(
    (call: CallToRecord) => {
      pending.current = { key: newKey(), capturedAt: new Date().toISOString(), call };
      return send();
    },
    [newKey, send],
  );

  return { status, message, queued, record, retry: send };
}
