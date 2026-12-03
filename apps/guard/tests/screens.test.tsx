import { fireEvent, render, screen } from "@testing-library/react-native";
import { I18nProvider } from "@visiteurs/mobile-core";
import type { ReactElement } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { translator } from "../src/i18n";
import { GuardHeader } from "../src/screens/GuardHeader";
import { HomeScreen } from "../src/screens/HomeScreen";
import { LoginScreen } from "../src/screens/LoginScreen";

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

describe("LoginScreen (guard, T015)", () => {
  it("asks for an identifier and a password, in French", async () => {
    await renderWithI18n(<LoginScreen />);
    expect(screen.getByText("Suivi Visiteurs")).toBeOnTheScreen();
    expect(screen.getByText("Identifiant")).toBeOnTheScreen();
    expect(screen.getByText("Mot de passe")).toBeOnTheScreen();
    expect(screen.getByText("Se connecter")).toBeOnTheScreen();
  });

  it("hides the password and keeps the button disabled until both fields are filled", async () => {
    const onSubmit = jest.fn();
    await renderWithI18n(<LoginScreen onSubmit={onSubmit} />);
    expect(screen.getByTestId("password-input").props.secureTextEntry).toBe(true);
    await fireEvent.changeText(screen.getByTestId("identifier-input"), "g01");
    await fireEvent.press(screen.getByTestId("login-button"));
    await fireEvent.changeText(screen.getByTestId("identifier-input"), "");
    await fireEvent.changeText(screen.getByTestId("password-input"), "Gardien01");
    await fireEvent.press(screen.getByTestId("login-button"));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("submits the trimmed identifier and the password as typed", async () => {
    const onSubmit = jest.fn();
    await renderWithI18n(<LoginScreen onSubmit={onSubmit} />);
    await fireEvent.changeText(screen.getByTestId("identifier-input"), "  g01 ");
    await fireEvent.changeText(screen.getByTestId("password-input"), " Gardien01");
    await fireEvent.press(screen.getByTestId("login-button"));
    expect(onSubmit).toHaveBeenCalledWith({ identifier: "g01", password: " Gardien01" });
  });

  it("submits from the keyboard on the password field", async () => {
    const onSubmit = jest.fn();
    await renderWithI18n(<LoginScreen onSubmit={onSubmit} />);
    await fireEvent.changeText(screen.getByTestId("identifier-input"), "g01");
    await fireEvent.changeText(screen.getByTestId("password-input"), "Gardien01");
    await fireEvent(screen.getByTestId("password-input"), "submitEditing");
    expect(onSubmit).toHaveBeenCalledTimes(1);
  });

  it("does not submit while disabled (request in flight)", async () => {
    const onSubmit = jest.fn();
    await renderWithI18n(<LoginScreen onSubmit={onSubmit} disabled />);
    await fireEvent.changeText(screen.getByTestId("identifier-input"), "g01");
    await fireEvent.changeText(screen.getByTestId("password-input"), "Gardien01");
    await fireEvent.press(screen.getByTestId("login-button"));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("shows a provided error message and the footer", async () => {
    await renderWithI18n(
      <LoginScreen errorMessage="Identifiant ou mot de passe incorrect." footer="API : mock" />,
    );
    expect(screen.getByText("Identifiant ou mot de passe incorrect.")).toBeOnTheScreen();
    expect(screen.getByTestId("login-footer")).toHaveTextContent("API : mock");
  });
});

describe("HomeScreen (guard, T016)", () => {
  it("shows the large Entrée and Sortie actions", async () => {
    const onEntry = jest.fn();
    const onExit = jest.fn();
    await renderWithI18n(<HomeScreen onEntry={onEntry} onExit={onExit} />);
    await fireEvent.press(screen.getByText("Entrée"));
    await fireEvent.press(screen.getByText("Sortie"));
    expect(onEntry).toHaveBeenCalledTimes(1);
    expect(onExit).toHaveBeenCalledTimes(1);
  });
});

describe("GuardHeader (T016, FR-004)", () => {
  it("shows the signed-in guard and a logout button", async () => {
    const onLogout = jest.fn();
    await renderWithI18n(<GuardHeader identifier="g01" onLogout={onLogout} />);
    expect(screen.getByTestId("header-identifier")).toHaveTextContent("Connecté : g01");
    await fireEvent.press(screen.getByTestId("logout-button"));
    expect(onLogout).toHaveBeenCalledTimes(1);
  });

  it("hides the identifier line when unknown", async () => {
    await renderWithI18n(<GuardHeader />);
    expect(screen.queryByTestId("header-identifier")).toBeNull();
  });
});
