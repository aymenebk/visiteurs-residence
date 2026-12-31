import { useCallback, useEffect, useMemo, useState } from "react";
import { View } from "react-native";
import { NavigationContainer } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { StatusBar } from "expo-status-bar";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { SessionInfo } from "@visiteurs/contract";
import { I18nProvider, IdleGuard, ThemeProvider, useTheme } from "@visiteurs/mobile-core";
import { translator } from "./app/i18n";
import { attemptLogin, type LoginOutcome } from "./app/login/attemptLogin";
import { createApiAdmin } from "./app/api/adminApi";
import { createApiExports } from "./app/api/exportsApi";
import { deleteExportedFiles } from "./app/exports/download";
import { ExportsSourceProvider } from "./app/fake/ExportsSourceContext";
import { createApiMonitoring } from "./app/api/monitoringApi";
import { createApiQuarantine } from "./app/api/quarantineApi";
import { QuarantineSourceProvider } from "./app/fake/QuarantineSourceContext";
import { MonitoringSourceProvider } from "./app/fake/MonitoringSourceContext";
import { AdminSourceProvider } from "./app/fake/AdminSourceContext";
import { LoginScreen } from "./app/login/LoginScreen";
import { useSupervisorLogin } from "./app/login/useSupervisorLogin";
import { SignedInStack } from "./app/navigation/SignedInStack";
import { createServices } from "./app/services";
import { endSession, type LogoutReason } from "./app/session/endSession";

export type RootStackParamList = {
  Login: undefined;
  Home: undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();

interface LoginRouteProps {
  login: (password: string) => Promise<LoginOutcome>;
  onSuccess: (outcome: Extract<LoginOutcome, { ok: true }>) => void;
  /** Error code explaining why the user is back here (SESSION_EXPIRED, SESSION_REVOKED…). */
  notice: string | null;
}

function LoginRoute({ login, onSuccess, notice }: LoginRouteProps) {
  const { errorMessage, disabled, submit } = useSupervisorLogin(login, onSuccess, notice);
  const { top, bottom } = useSafeAreaInsets();
  const { colors } = useTheme();
  // Shown at start and after every sign-out, idle one included.
  useEffect(() => deleteExportedFiles(), []);
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: colors.background,
        paddingTop: top,
        paddingBottom: bottom,
      }}
    >
      <LoginScreen errorMessage={errorMessage} disabled={disabled} onSubmit={submit} />
    </View>
  );
}

/**
 * Login (001:T037), manual logout and idle logout (001:T038). The signed-in session is kept in
 * state: its `idleTimeoutSeconds` drives the idle timer around the signed-in screens.
 */
export default function App() {
  const [services] = useState(createServices);
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<SessionInfo | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const { session: store } = services;
    // The app always opens on the login screen: a token left from a previous run is dropped.
    void store
      .load()
      .then(() => store.clear())
      .then(() => setReady(true));
    // Global 401 handler: a dead session sends the user back to the login screen.
    return store.onUnauthorized((code) => {
      setNotice(code);
      setSession(null);
    });
  }, [services]);

  const adminSource = useMemo(() => createApiAdmin(services.api, services.session), [services]);
  const monitoringSource = useMemo(
    () => createApiMonitoring(services.api, services.session, services.baseUrl),
    [services],
  );
  const quarantineSource = useMemo(
    () => createApiQuarantine(services.api, services.session, services.baseUrl),
    [services],
  );
  const exportsSource = useMemo(
    () => createApiExports(services.api, services.session, services.baseUrl),
    [services],
  );
  const login = useCallback(
    (password: string) => attemptLogin(services.api, services.session, password),
    [services],
  );
  const onSuccess = useCallback((outcome: Extract<LoginOutcome, { ok: true }>) => {
    setNotice(null);
    setSession(outcome.session);
  }, []);
  const logout = useCallback(
    (reason: LogoutReason) => {
      // Started first: it reads the token before the local session is cleared.
      void endSession(services.api, services.session, reason);
      setNotice(reason === "idle" ? "SESSION_EXPIRED" : null);
      setSession(null);
    },
    [services],
  );

  if (!ready) return null;
  return (
    <I18nProvider translator={translator}>
      <ThemeProvider>
        <NavigationContainer>
          <Stack.Navigator>
            {session === null ? (
              <Stack.Screen name="Login" options={{ headerShown: false }}>
                {() => <LoginRoute login={login} onSuccess={onSuccess} notice={notice} />}
              </Stack.Screen>
            ) : (
              <Stack.Screen name="Home" options={{ headerShown: false }}>
                {() => (
                  <IdleGuard
                    timeoutSeconds={session.idleTimeoutSeconds ?? undefined}
                    onIdle={() => logout("idle")}
                  >
                    <MonitoringSourceProvider source={monitoringSource}>
                      <AdminSourceProvider source={adminSource}>
                        <QuarantineSourceProvider source={quarantineSource}>
                          <ExportsSourceProvider source={exportsSource}>
                            <SignedInStack onLogout={() => logout("manual")} />
                          </ExportsSourceProvider>
                        </QuarantineSourceProvider>
                      </AdminSourceProvider>
                    </MonitoringSourceProvider>
                  </IdleGuard>
                )}
              </Stack.Screen>
            )}
          </Stack.Navigator>
          <StatusBar style="auto" />
        </NavigationContainer>
      </ThemeProvider>
    </I18nProvider>
  );
}
