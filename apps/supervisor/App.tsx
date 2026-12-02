import { useCallback, useEffect, useState } from "react";
import { NavigationContainer } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { StatusBar } from "expo-status-bar";
import type { SessionInfo } from "@visiteurs/contract";
import { I18nProvider, ThemeProvider } from "@visiteurs/mobile-core";
import { DashboardScreen } from "./app/(home)/DashboardScreen";
import { translator } from "./app/i18n";
import { attemptLogin, type LoginOutcome } from "./app/login/attemptLogin";
import { LoginScreen } from "./app/login/LoginScreen";
import { useSupervisorLogin } from "./app/login/useSupervisorLogin";
import { createServices } from "./app/services";

export type RootStackParamList = {
  Login: undefined;
  Dashboard: undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();

interface LoginRouteProps {
  login: (password: string) => Promise<LoginOutcome>;
  onSuccess: (outcome: Extract<LoginOutcome, { ok: true }>) => void;
}

function LoginRoute({ login, onSuccess }: LoginRouteProps) {
  const { errorMessage, disabled, submit } = useSupervisorLogin(login, onSuccess);
  return <LoginScreen errorMessage={errorMessage} disabled={disabled} onSubmit={submit} />;
}

/**
 * Login is wired to the API (001:T037). The signed-in session is kept in state so the dashboard
 * can read `idleTimeoutSeconds`; manual logout and idle logout are 001:T038.
 */
export default function App() {
  const [services] = useState(createServices);
  const [ready, setReady] = useState(false);
  const [session, setSession] = useState<SessionInfo | null>(null);

  useEffect(() => {
    const { session: store } = services;
    // The app always opens on the login screen: a token left from a previous run is dropped.
    void store
      .load()
      .then(() => store.clear())
      .then(() => setReady(true));
    // Global 401 handler: a dead session sends the user back to the login screen.
    return store.onUnauthorized(() => setSession(null));
  }, [services]);

  const login = useCallback(
    (password: string) => attemptLogin(services.api, services.session, password),
    [services],
  );
  const onSuccess = useCallback(
    (outcome: Extract<LoginOutcome, { ok: true }>) => setSession(outcome.session),
    [],
  );

  if (!ready) return null;
  return (
    <I18nProvider translator={translator}>
      <ThemeProvider>
        <NavigationContainer>
          <Stack.Navigator>
            {session === null ? (
              <Stack.Screen name="Login" options={{ headerShown: false }}>
                {() => <LoginRoute login={login} onSuccess={onSuccess} />}
              </Stack.Screen>
            ) : (
              <Stack.Screen name="Dashboard" options={{ headerShown: false }}>
                {() => <DashboardScreen />}
              </Stack.Screen>
            )}
          </Stack.Navigator>
          <StatusBar style="auto" />
        </NavigationContainer>
      </ThemeProvider>
    </I18nProvider>
  );
}
