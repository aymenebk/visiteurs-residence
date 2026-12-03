import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";

/** `GET /monitoring/summary` body (specs/003 monitoring.openapi.yaml). */
export interface MonitoringSummary {
  version: string;
  presentCount: number;
  /** In RESIDENCE_TIMEZONE. */
  entriesToday: number;
  reviewOpenCount: number;
}

/**
 * One poll. `etag` is sent as `If-None-Match`; resolve `{ status: 304 }` when the server says the
 * version is unchanged. The implementation MUST NOT send `X-User-Interaction`: background polling
 * is not user activity and must not keep the supervisor signed in (001 R-3, research 003 D-1).
 */
export type FetchSummary = (
  etag: string | null,
) => Promise<{ status: 200; summary: MonitoringSummary } | { status: 304 }>;

export interface UseMonitoringOptions {
  fetchSummary: FetchSummary;
  /** Poll only while true: the screen is visible and the app is in the foreground. */
  active: boolean;
  /** Delay between the end of a poll and the next one (default 1 s, research 003 D-1). */
  intervalMs?: number;
}

export interface MonitoringState {
  /** Last summary received, kept while a later poll fails. */
  summary: MonitoringSummary | null;
  /** True after a failed poll, until the next one succeeds. */
  error: boolean;
}

/**
 * Short polling of the versioned summary. Polls are sequential (never two in flight), start at
 * once when `active` becomes true, and stop when it becomes false or the screen unmounts.
 */
export function useMonitoring({
  fetchSummary,
  active,
  intervalMs = 1000,
}: UseMonitoringOptions): MonitoringState {
  const [state, setState] = useState<MonitoringState>({ summary: null, error: false });
  const fetchRef = useRef(fetchSummary);
  fetchRef.current = fetchSummary;
  const etagRef = useRef<string | null>(null);

  useEffect(() => {
    if (!active) return undefined;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const poll = async () => {
      try {
        const result = await fetchRef.current(etagRef.current);
        if (cancelled) return;
        if (result.status === 200) {
          etagRef.current = result.summary.version;
          setState({ summary: result.summary, error: false });
        } else {
          setState((s) => (s.error ? { ...s, error: false } : s));
        }
      } catch {
        if (cancelled) return;
        setState((s) => (s.error ? s : { ...s, error: true }));
      }
      if (!cancelled) timer = setTimeout(() => void poll(), intervalMs);
    };
    void poll();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [active, intervalMs]);

  return state;
}

/** True while the app is in the foreground (JS timers are unreliable in the background). */
export function useAppForeground(): boolean {
  const [foreground, setForeground] = useState(AppState.currentState !== "background");
  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => setForeground(s === "active"));
    return () => sub.remove();
  }, []);
  return foreground;
}
