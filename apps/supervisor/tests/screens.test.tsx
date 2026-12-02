import type { ReactElement } from "react";
import { fireEvent, render, screen } from "@testing-library/react-native";
import { I18nProvider } from "@visiteurs/mobile-core";
import { translator } from "../app/i18n";
import { DashboardScreen } from "../app/(home)/DashboardScreen";
import { LoginScreen } from "../app/login/LoginScreen";

function renderWithI18n(ui: ReactElement) {
  return render(<I18nProvider translator={translator}>{ui}</I18nProvider>);
}

describe("LoginScreen (Responsable)", () => {
  it("asks for a password only, with no identifier field", async () => {
    await renderWithI18n(<LoginScreen />);
    expect(screen.getByText("Mot de passe")).toBeOnTheScreen();
    expect(screen.queryByText("Identifiant")).toBeNull();
  });

  it("keeps the password hidden and the button disabled while empty", async () => {
    const onSubmit = jest.fn();
    await renderWithI18n(<LoginScreen onSubmit={onSubmit} />);
    expect(screen.getByTestId("password-input").props.secureTextEntry).toBe(true);
    await fireEvent.press(screen.getByTestId("login-button"));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("submits the typed password", async () => {
    const onSubmit = jest.fn();
    await renderWithI18n(<LoginScreen onSubmit={onSubmit} />);
    await fireEvent.changeText(screen.getByTestId("password-input"), "s3cret");
    await fireEvent.press(screen.getByTestId("login-button"));
    expect(onSubmit).toHaveBeenCalledWith("s3cret");
  });

  it("shows a provided error message", async () => {
    await renderWithI18n(<LoginScreen errorMessage="Mot de passe incorrect." />);
    expect(screen.getByText("Mot de passe incorrect.")).toBeOnTheScreen();
  });
});

describe("DashboardScreen placeholder", () => {
  it("shows the placeholder and a logout button", async () => {
    const onLogout = jest.fn();
    await renderWithI18n(<DashboardScreen onLogout={onLogout} />);
    expect(screen.getByText("Tableau de bord")).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId("logout-button"));
    expect(onLogout).toHaveBeenCalledTimes(1);
  });
});
