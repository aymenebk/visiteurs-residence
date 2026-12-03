import { useCallback, useEffect, useState } from "react";
import { errorMessage } from "@visiteurs/mobile-core";
import { useT } from "../i18n";
import type { LoginOutcome } from "./attemptLogin";

export interface SupervisorLogin {
  /** Already-translated error, including the live LOGIN_THROTTLED countdown. */
  errorMessage: string | null;
  /** True while a request is in flight or the throttle delay is running. */
  disabled: boolean;
  submit: (password: string) => void;
}

/**
 * State behind the Responsable login screen: French error messages, and the countdown after
 * `LOGIN_THROTTLED` (the button stays disabled until the delay is over, FR-010).
 */
export function useSupervisorLogin(
  login: (password: string) => Promise<LoginOutcome>,
  onSuccess: (outcome: Extract<LoginOutcome, { ok: true }>) => void,
  /** Error code shown until the user tries again, e.g. SESSION_EXPIRED after an idle logout. */
  notice: string | null = null,
): SupervisorLogin {
  const t = useT();
  const [code, setCode] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [pending, setPending] = useState(false);
  const [attempted, setAttempted] = useState(false);

  useEffect(() => {
    if (secondsLeft <= 0) return;
    const timer = setTimeout(() => setSecondsLeft((s) => s - 1), 1000);
    return () => clearTimeout(timer);
  }, [secondsLeft]);

  const submit = useCallback(
    (password: string) => {
      if (pending || secondsLeft > 0) return;
      setPending(true);
      setAttempted(true);
      setCode(null);
      void login(password)
        .then((outcome) => {
          if (outcome.ok) return onSuccess(outcome);
          setCode(outcome.code);
          setSecondsLeft(outcome.code === "LOGIN_THROTTLED" ? (outcome.retryAfterSeconds ?? 0) : 0);
        })
        .finally(() => setPending(false));
    },
    [login, onSuccess, pending, secondsLeft],
  );

  const throttled = code === "LOGIN_THROTTLED";
  // Once the countdown reaches zero the throttle message is no longer true: clear it.
  const ownCode = throttled && secondsLeft === 0 ? null : code;
  const visibleCode = ownCode ?? (attempted ? null : notice);
  return {
    errorMessage: visibleCode ? errorMessage(visibleCode, { seconds: secondsLeft }, t) : null,
    disabled: pending || secondsLeft > 0,
    submit,
  };
}
