// Data for the call screen (002:T024): Blocs fetched each time the screen opens (FR-018, the
// server sends Cache-Control: no-store), and the call recorded through POST /calls (FR-019, FR-021).
import type { Bloc } from "@visiteurs/contract";
import * as Crypto from "expo-crypto";
import { useCallback, useEffect, useRef, useState } from "react";

import { messageFor, useSession } from "../session/SessionContext";

export interface BlocsState {
  blocs: Bloc[] | null;
  loading: boolean;
  message: string | null;
}

/** Current Blocs and representatives; call `reload` when the screen is shown. */
export function useBlocs(): BlocsState & { reload: () => Promise<void> } {
  const { authenticated } = useSession();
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
      if (mounted.current) setState((s) => ({ ...s, loading: false, message: messageFor(error) }));
    }
  }, [authenticated]);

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
  const { authenticated } = useSession();
  const [status, setStatus] = useState<CallStatus>("idle");
  const [message, setMessage] = useState<string | null>(null);
  const pending = useRef<{ key: string; capturedAt: string; call: CallToRecord } | null>(null);

  const send = useCallback(async () => {
    const item = pending.current;
    if (!item) return;
    setStatus("saving");
    setMessage(null);
    const reason = item.call.reason?.trim();
    try {
      await authenticated((api) =>
        api.recordCall({
          idempotencyKey: item.key,
          capturedAt: item.capturedAt,
          capturedOffline: false,
          sentAt: new Date().toISOString(),
          bloc: item.call.bloc,
          ...(item.call.vehicleId && { vehicleId: item.call.vehicleId }),
          ...(reason && { reason }),
        }),
      );
      pending.current = null;
      setStatus("saved");
    } catch (error) {
      setStatus("error");
      setMessage(messageFor(error));
    }
  }, [authenticated]);

  const record = useCallback(
    (call: CallToRecord) => {
      pending.current = { key: newKey(), capturedAt: new Date().toISOString(), call };
      return send();
    },
    [newKey, send],
  );

  return { status, message, record, retry: send };
}
