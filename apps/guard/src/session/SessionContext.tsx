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
import type { OfflineAuth } from "../offline/auth/offlineAuth";
import { StorageFullError } from "../offline/capture/capture";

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
  /**
   * The guard signed in offline (005:T019): no server token yet. Requests fail as « network
   * unreachable » so the flows queue; `reauthenticate` gets a real session once the network is back.
   */
  offlineSession: boolean;
  /** Online sign-in with the password, to end an offline session (005:T019, FR-012). */
  reauthenticate: (password: string) => Promise<LoginResult>;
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
  if (error instanceof StorageFullError) return translator("guard.storage.full");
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
  /** Offline sign-in (005:T019). Without it the session behaves as before (online only). */
  offlineAuth?: OfflineAuth | null;
  children: ReactNode;
}

export function SessionProvider({
  store,
  baseUrl,
  api: givenApi,
  offlineAuth = null,
  children,
}: SessionProviderProps) {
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
  const [offlineSession, setOfflineSession] = useState(false);
  const offlineSessionRef = useRef(false);
  const guardRef = useRef<GuardRef | null>(null);
  guardRef.current = guard;
  const setOffline = useCallback((value: boolean) => {
    offlineSessionRef.current = value;
    setOfflineSession(value);
  }, []);
  /** The verifier is a convenience: failing to write it never blocks a sign-in. */
  const remember = useCallback(
    async (guardRef_: GuardRef, password: string) => {
      try {
        await offlineAuth?.rememberLogin({
          guardId: guardRef_.id,
          identifier: guardRef_.identifier,
          password,
        });
      } catch {
        /* no offline sign-in for this guard until the next online login */
      }
    },
    [offlineAuth],
  );

  // Global session-ended handler: any request that gets one of these codes lands here.
  useEffect(
    () =>
      store.onUnauthorized((code) => {
        // The server revoked the session (password changed, account deactivated): the phone must
        // not keep a way to sign in offline with the old password (005:T019).
        const who = guardRef.current;
        if (code === "SESSION_REVOKED" && who) void offlineAuth?.forget(who.identifier);
        setOffline(false);
        setGuard(null);
        setMustChangePassword(false);
        forgetLoginPassword();
        setStatus("signedOut");
        setEndedMessage(errorMessage(code, {}, translator));
      }),
    [store, forgetLoginPassword, offlineAuth, setOffline],
  );

  const authenticated = useCallback(
    async <T,>(request: (client: ApiClient) => Promise<T>): Promise<T> => {
      // Signed in offline: there is no token, so nothing is sent; the flows queue (005:T016).
      if (offlineSessionRef.current) throw new NetworkError(new Error("offline session"));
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

  /** No network: the verifier kept after the last online sign-in decides (FR-012). */
  const offlineLogin = useCallback(
    async (identifier: string, password: string): Promise<LoginResult> => {
      const unreachable = messageFor(new NetworkError(new Error("offline")));
      if (!offlineAuth) return { ok: false, message: unreachable };
      const result = await offlineAuth.signIn(identifier, password);
      switch (result.status) {
        case "ok":
          setOffline(true);
          setGuard({ id: result.guardId, identifier: result.identifier });
          setMustChangePassword(false);
          setEndedMessage(null);
          setStatus("signedIn");
          return { ok: true };
        case "unavailable":
          return { ok: false, message: unreachable };
        case "expired":
          return { ok: false, message: translator("guard.offline.expired") };
        case "invalid":
          return {
            ok: false,
            message: translator("guard.offline.invalid", { left: result.attemptsLeft }),
          };
        case "locked":
          return {
            ok: false,
            message: translator("guard.offline.locked", {
              at: new Date(result.until).toLocaleTimeString("fr-FR", {
                hour: "2-digit",
                minute: "2-digit",
              }),
            }),
          };
      }
    },
    [offlineAuth, setOffline],
  );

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
        setOffline(false);
        setGuard(result.guard);
        setMustChangePassword(result.mustChangePassword);
        loginPassword.current = result.mustChangePassword ? password : null;
        setCurrentPasswordKnown(result.mustChangePassword);
        setEndedMessage(null);
        setStatus("signedIn");
        // A password that must be changed is not kept: the new one is (see changePassword).
        if (!result.mustChangePassword) await remember(result.guard, password);
        return { ok: true };
      } catch (error) {
        if (error instanceof NetworkError && offlineAuth) return offlineLogin(identifier, password);
        // The server refused this identifier/password: the password changed or the account is
        // gone, so the old verifier must not let the guard in offline any more.
        if (error instanceof ApiError && error.problem.code === "INVALID_CREDENTIALS") {
          await offlineAuth?.forget(identifier).catch(() => undefined);
        }
        return { ok: false, message: messageFor(error) };
      }
    },
    [api, store, offlineAuth, remember, setOffline, offlineLogin],
  );

  const reauthenticate = useCallback(
    async (password: string): Promise<LoginResult> => {
      const who = guardRef.current;
      if (!who || !offlineSessionRef.current) return { ok: false, message: messageFor(null) };
      try {
        const result = await api.guardLogin(
          { identifier: who.identifier, password, deviceId: store.getDeviceId() },
          { userInteraction: true },
        );
        if (result.role !== "guard" || !result.guard) {
          return { ok: false, message: errorMessage("unknown", {}, translator) };
        }
        await store.setToken(result.token);
        setOffline(false);
        setGuard(result.guard);
        setMustChangePassword(result.mustChangePassword);
        loginPassword.current = result.mustChangePassword ? password : null;
        setCurrentPasswordKnown(result.mustChangePassword);
        if (!result.mustChangePassword) await remember(result.guard, password);
        return { ok: true };
      } catch (error) {
        if (error instanceof ApiError && error.problem.code === "INVALID_CREDENTIALS") {
          // Wrong now, or changed meanwhile: the offline access is closed; the queued items stay on
          // the phone and are sent after the next online sign-in.
          await offlineAuth?.forget(who.identifier).catch(() => undefined);
          setOffline(false);
          setGuard(null);
          setStatus("signedOut");
          setEndedMessage(messageFor(error));
        }
        return { ok: false, message: messageFor(error) };
      }
    },
    [api, store, offlineAuth, remember, setOffline],
  );

  const logout = useCallback(async () => {
    try {
      if (store.getToken() !== null) await api.logout({ userInteraction: true });
    } catch {
      // Offline or session already over: the token is still deleted below, so this phone can no
      // longer use it; the server session ends at its expiry.
    }
    await store.clear();
    setOffline(false);
    setGuard(null);
    setMustChangePassword(false);
    forgetLoginPassword();
    setEndedMessage(null);
    setStatus("signedOut");
  }, [api, store, forgetLoginPassword, setOffline]);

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
        // The password changed: the verifier follows it, otherwise offline sign-in would still
        // accept the old one.
        if (guardRef.current) await remember(guardRef.current, values.newPassword);
        return { ok: true };
      } catch (error) {
        return { ok: false, message: messageFor(error) };
      }
    },
    [authenticated, forgetLoginPassword, remember],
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
      offlineSession,
      reauthenticate,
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
      offlineSession,
      reauthenticate,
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
