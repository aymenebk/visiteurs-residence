import { LoginScreen } from "../../src/screens/LoginScreen";
import { readApiEnv, resolveApiConfig } from "../../src/config";
import { useT } from "../../src/i18n";

// Login route (001:T015). Layout only: the API call and error messages come with T032.
export default function LoginRoute() {
  const t = useT();
  const { mode } = resolveApiConfig(readApiEnv());
  return <LoginScreen footer={__DEV__ ? t("guard.login.apiMode", { mode }) : undefined} />;
}
