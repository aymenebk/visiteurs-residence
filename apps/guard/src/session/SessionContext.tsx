// Guard session (001:T032, T033): login through the typed contract client, token in secure storage
// (mobile-core SessionStore), logout, and a global return to login when the server ends the
// session (SESSION_EXPIRED / SESSION_REVOKED / UNAUTHENTICATED).
import {
  ApiError,
  createApiClient,
  NetworkError,
  type ApiClient,
  type GuardRef,
} from "@visiteurs/contract";
import { errorMessage, NETWORK_UNREACHABLE } from "@visiteurs/mobile-core";
import type { SessionStore } from "@visiteurs/mobile-core/session";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { translator } from "../i18n";

export type SessionStatus = "loading" | "signedOut" | "signedIn";

export interface LoginResult {
  ok: boolean;
  /** French message to show when `ok` is false. */
  message?: string;
}

export interface GuardSession {
  status: SessionStatus;
  guard: GuardRef | null;
  /**
   * The guard must choose a new password before anything else (first login or after a reset,
   * spec 004 FR-006): `mustChangePassword` at login/session check, or a
   * `403 PASSWORD_CHANGE_REQUIRED` from any request.
   */
  mustChangePassword: boolean;
  /**
   * The password typed at login is still in memory, so first-login need not ask for the current
   * one. False after an app restart in a restricted session: the screen then asks for it.
   */
  currentPasswordKnown: boolean;
  /**
   * Chooses the new password in a restricted session (POST /auth/password, 004 FR-006). On success
   * the restriction ends and the guard stays signed in; on failure `message` is the French text.
   */
  changePassword: (values: {
    currentPassword?: string;
    newPassword: string;
  }) => Promise<LoginResult>;
  /** Why the previous session ended (expired, revoked…), shown on the login screen. */
  endedMessage: string | null;
  login: (identifier: string, password: string) => Promise<LoginResult>;
  /** Manual logout (user tap). Always ends the session on the phone, even offline. */
  logout: () => Promise<void>;
  /** Automatic session check (startup, app back to foreground). Never counts as user activity. */
  refresh: () => Promise<void>;
  /**
   * Runs an authenticated request. If the server says the session is over, the token is dropped,
   * the app returns to login and the error is rethrown so the caller records nothing (T033).
   */
  authenticated: <T>(request: (api: ApiClient) => Promise<T>) => Promise<T>;
}

const SessionContext = createContext<GuardSession | null>(null);

/** Message for any error thrown by the client; server text is never shown (research R-7). */
export function messageFor(error: unknown): string {
  if (error instanceof NetworkError) return errorMessage(NETWORK_UNREACHABLE, {}, translator);
  if (error instanceof ApiError) {
    const seconds = (error.problem as { retryAfterSeconds?: unknown }).retryAfterSeconds;
    return errorMessage(
      error.problem.code,
      typeof seconds === "number" ? { seconds } : {},
      translator,
    );
  }
  return errorMessage("unknown", {}, translator);
}

export interface SessionProviderProps {
  store: SessionStore;
  /** Base URL of the API (mobile-core `resolveApiConfig`), or a ready client (tests). */
  baseUrl?: string;
  api?: ApiClient;
  children: ReactNode;
}

export function SessionProvider({ store, baseUrl, api: givenApi, children }: SessionProviderProps) {
  const api = useMemo(
    () => givenApi ?? createApiClient({ baseUrl: baseUrl ?? "", getToken: () => store.getToken() }),
    [givenApi, baseUrl, store],
  );
  const [status, setStatus] = useState<SessionStatus>("loading");
  const [guard, setGuard] = useState<GuardRef | null>(null);
  const [endedMessage, setEndedMessage] = useState<string | null>(null);
  const [mustChangePassword, setMustChangePassword] = useState(false);
  // Kept only in memory, only while the session is restricted, and never written anywhere.
  const loginPassword = useRef<string | null>(null);
  const [currentPasswordKnown, setCurrentPasswordKnown] = useState(false);
  const forgetLoginPassword = useCallback(() => {
    loginPassword.current = null;
    setCurrentPasswordKnown(false);
  }, []);
  const loaded = useRef(false);

  // Global session-ended handler: any request that gets one of these codes lands here.
  useEffect(
    () =>
      store.onUnauthorized((code) => {
        setGuard(null);
        setMustChangePassword(false);
        forgetLoginPassword();
        setStatus("signedOut");
        setEndedMessage(errorMessage(code, {}, translator));
      }),
    [store, forgetLoginPassword],
  );

  const authenticated = useCallback(
    async <T,>(request: (client: ApiClient) => Promise<T>): Promise<T> => {
      try {
        return await request(api);
      } catch (error) {
        if (error instanceof ApiError) {
          if (error.problem.code === "PASSWORD_CHANGE_REQUIRED") setMustChangePassword(true);
          await store.handleError(error.problem.code);
        }
        throw error;
      }
    },
    [api, store],
  );

  const refresh = useCallback(async () => {
    if (store.getToken() === null) {
      setGuard(null);
      setMustChangePassword(false);
      setStatus("signedOut");
      return;
    }
    try {
      const info = await authenticated((client) => client.getSession());
      if (info.role !== "guard" || !info.guard) {
        await store.clear();
        setGuard(null);
        setStatus("signedOut");
        return;
      }
      setGuard(info.guard);
      setMustChangePassword(info.mustChangePassword);
      setStatus("signedIn");
    } catch (error) {
      // Session ended: already handled by onUnauthorized. Network down: keep the token (offline
      // mode is feature 005) but stay on the login screen with the reason.
      if (!(error instanceof ApiError)) {
        setStatus((s) => (s === "loading" ? "signedOut" : s));
        if (store.getToken() !== null && error instanceof NetworkError) {
          setEndedMessage((m) => m ?? messageFor(error));
        }
      }
    }
  }, [authenticated, store]);

  useEffect(() => {
    if (loaded.current) return;
    loaded.current = true;
    void store.load().then(refresh);
  }, [store, refresh]);

  const login = useCallback(
    async (identifier: string, password: string): Promise<LoginResult> => {
      try {
        const result = await api.guardLogin(
          { identifier, password, deviceId: store.getDeviceId() },
          { userInteraction: true },
        );
        if (result.role !== "guard" || !result.guard) {
          return { ok: false, message: errorMessage("unknown", {}, translator) };
        }
        await store.setToken(result.token);
        setGuard(result.guard);
        setMustChangePassword(result.mustChangePassword);
        loginPassword.current = result.mustChangePassword ? password : null;
        setCurrentPasswordKnown(result.mustChangePassword);
        setEndedMessage(null);
        setStatus("signedIn");
        return { ok: true };
      } catch (error) {
        return { ok: false, message: messageFor(error) };
      }
    },
    [api, store],
  );

  const logout = useCallback(async () => {
    try {
      if (store.getToken() !== null) await api.logout({ userInteraction: true });
    } catch {
      // Offline or session already over: the token is still deleted below, so this phone can no
      // longer use it; the server session ends at its expiry.
    }
    await store.clear();
    setGuard(null);
    setMustChangePassword(false);
    forgetLoginPassword();
    setEndedMessage(null);
    setStatus("signedOut");
  }, [api, store, forgetLoginPassword]);

  const changePassword = useCallback(
    async (values: { currentPassword?: string; newPassword: string }): Promise<LoginResult> => {
      const currentPassword = values.currentPassword ?? loginPassword.current;
      if (currentPassword === null)
        return { ok: false, message: errorMessage("unknown", {}, translator) };
      try {
        await authenticated((client) =>
          client.changeOwnPassword(
            { currentPassword, newPassword: values.newPassword },
            { userInteraction: true },
          ),
        );
        forgetLoginPassword();
        setMustChangePassword(false);
        return { ok: true };
      } catch (error) {
        return { ok: false, message: messageFor(error) };
      }
    },
    [authenticated, forgetLoginPassword],
  );

  const value = useMemo<GuardSession>(
    () => ({
      status,
      guard,
      mustChangePassword,
      currentPasswordKnown,
      changePassword,
      endedMessage,
      login,
      logout,
      refresh,
      authenticated,
    }),
    [
      status,
      guard,
      mustChangePassword,
      currentPasswordKnown,
      changePassword,
      endedMessage,
      login,
      logout,
      refresh,
      authenticated,
    ],
  );

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): GuardSession {
  const session = useContext(SessionContext);
  if (!session) throw new Error("useSession must be used inside SessionProvider");
  return session;
}
