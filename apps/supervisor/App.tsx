import { NavigationContainer } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { StatusBar } from "expo-status-bar";
import { I18nProvider, ThemeProvider } from "@visiteurs/mobile-core";
import { DashboardScreen } from "./app/(home)/DashboardScreen";
import { translator } from "./app/i18n";
import { LoginScreen } from "./app/login/LoginScreen";

export type RootStackParamList = {
  Login: undefined;
  Dashboard: undefined;
};

const Stack = createNativeStackNavigator<RootStackParamList>();

/**
 * Navigation skeleton. Login does not call the API yet and nothing navigates to the dashboard:
 * authentication, logout and idle logout are wired in 001:T037 and 001:T038.
 */
export default function App() {
  return (
    <I18nProvider translator={translator}>
      <ThemeProvider>
        <NavigationContainer>
          <Stack.Navigator initialRouteName="Login">
            <Stack.Screen name="Login" options={{ headerShown: false }}>
              {() => <LoginScreen />}
            </Stack.Screen>
            <Stack.Screen name="Dashboard" options={{ headerShown: false }}>
              {() => <DashboardScreen />}
            </Stack.Screen>
          </Stack.Navigator>
          <StatusBar style="auto" />
        </NavigationContainer>
      </ThemeProvider>
    </I18nProvider>
  );
}
