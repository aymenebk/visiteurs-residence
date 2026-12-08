import { fireEvent, render, screen } from "@testing-library/react-native";
import { I18nProvider } from "@visiteurs/mobile-core";
import type { ReactElement } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { translator } from "../src/i18n";
import { FirstLoginScreen } from "../src/screens/FirstLoginScreen";

const metrics = {
  frame: { x: 0, y: 0, width: 360, height: 640 },
  insets: { top: 24, left: 0, right: 0, bottom: 0 },
};

function renderWithI18n(ui: ReactElement) {
  return render(
    <SafeAreaProvider initialMetrics={metrics}>
      <I18nProvider translator={translator}>{ui}</I18nProvider>
    </SafeAreaProvider>,
  );
}

describe("FirstLoginScreen (guard, 004:T006)", () => {
  it("explains the mandatory change, in French", async () => {
    await renderWithI18n(<FirstLoginScreen />);
    expect(screen.getByText("Choisissez votre mot de passe")).toBeOnTheScreen();
    expect(screen.getByText("Nouveau mot de passe")).toBeOnTheScreen();
    expect(screen.getByText("Confirmer le nouveau mot de passe")).toBeOnTheScreen();
    expect(screen.queryByText("Mot de passe actuel")).toBeNull();
  });

  it("keeps the button disabled until the rules are met and both entries match", async () => {
    const onSubmit = jest.fn();
    await renderWithI18n(<FirstLoginScreen onSubmit={onSubmit} />);
    await fireEvent.changeText(screen.getByTestId("first-login-form-new"), "court1");
    await fireEvent.changeText(screen.getByTestId("first-login-form-confirm"), "court1");
    await fireEvent.press(screen.getByTestId("first-login-form-submit"));
    await fireEvent.changeText(screen.getByTestId("first-login-form-new"), "Gardien2026");
    await fireEvent.press(screen.getByTestId("first-login-form-submit"));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("submits the new password only", async () => {
    const onSubmit = jest.fn();
    await renderWithI18n(<FirstLoginScreen onSubmit={onSubmit} />);
    await fireEvent.changeText(screen.getByTestId("first-login-form-new"), "Gardien2026");
    await fireEvent.changeText(screen.getByTestId("first-login-form-confirm"), "Gardien2026");
    await fireEvent.press(screen.getByTestId("first-login-form-submit"));
    expect(onSubmit).toHaveBeenCalledWith({ newPassword: "Gardien2026" });
  });

  it("shows a server error and keeps logout reachable", async () => {
    const onLogout = jest.fn();
    await renderWithI18n(
      <FirstLoginScreen errorMessage="Mot de passe refusé." onLogout={onLogout} />,
    );
    expect(screen.getByText("Mot de passe refusé.")).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId("first-login-logout"));
    expect(onLogout).toHaveBeenCalledTimes(1);
  });

  it("asks for the current password too after an app restart (004:T018)", async () => {
    const onSubmit = jest.fn();
    await renderWithI18n(<FirstLoginScreen requireCurrent onSubmit={onSubmit} />);
    expect(screen.getByText("Mot de passe actuel")).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByTestId("first-login-form-current"), "Initial01");
    await fireEvent.changeText(screen.getByTestId("first-login-form-new"), "Gardien2026");
    await fireEvent.changeText(screen.getByTestId("first-login-form-confirm"), "Gardien2026");
    await fireEvent.press(screen.getByTestId("first-login-form-submit"));
    expect(onSubmit).toHaveBeenCalledWith({
      currentPassword: "Initial01",
      newPassword: "Gardien2026",
    });
  });
});
