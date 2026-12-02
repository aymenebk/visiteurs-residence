import { useTranslator, type CoreMessageKey } from "../i18n";
import { Button, type ButtonProps } from "./Button";

export type LogoutButtonProps = Omit<ButtonProps, "label" | "variant">;

/** Reachable from every screen (CDC §3.1). */
export function LogoutButton({ testID = "logout-button", ...props }: LogoutButtonProps) {
  const t = useTranslator<CoreMessageKey>();
  return <Button {...props} testID={testID} variant="secondary" label={t("auth.logout")} />;
}
