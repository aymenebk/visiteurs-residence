import { fireEvent, render, screen } from "@testing-library/react-native";
import { useState } from "react";
import { Button, ErrorBanner, LogoutButton, PasswordField, TextField, ThemeProvider } from "../src";

describe("UI primitives", () => {
  it("Button calls onPress unless disabled", async () => {
    const onPress = jest.fn();
    const { rerender } = await render(<Button label="Valider" onPress={onPress} testID="b" />);
    await fireEvent.press(screen.getByTestId("b"));
    expect(onPress).toHaveBeenCalledTimes(1);

    await rerender(<Button label="Valider" onPress={onPress} testID="b" disabled />);
    await fireEvent.press(screen.getByTestId("b"));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("Button is at least 48 dp high", async () => {
    await render(<Button label="Valider" onPress={() => undefined} testID="b" />);
    expect(screen.getByTestId("b")).toHaveStyle({ minHeight: 48 });
  });

  it("ErrorBanner renders the message as an alert, or nothing", async () => {
    const { rerender } = await render(<ErrorBanner message="Oups" testID="e" />);
    expect(screen.getByRole("alert")).toBeOnTheScreen();
    expect(screen.getByText("Oups")).toBeOnTheScreen();
    await rerender(<ErrorBanner message={null} testID="e" />);
    expect(screen.queryByTestId("e")).toBeNull();
  });

  it("LogoutButton shows the French label and calls onPress", async () => {
    const onPress = jest.fn();
    await render(<LogoutButton onPress={onPress} />);
    await fireEvent.press(screen.getByText("Se déconnecter"));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it("TextField is controlled and labelled", async () => {
    function Harness() {
      const [value, setValue] = useState("");
      return <TextField label="Identifiant" value={value} onChangeText={setValue} testID="id" />;
    }
    await render(<Harness />);
    await fireEvent.changeText(screen.getByTestId("id"), "g01");
    expect(screen.getByTestId("id").props.value).toBe("g01");
    expect(screen.getByText("Identifiant")).toBeOnTheScreen();
  });

  it("PasswordField hides the text until toggled", async () => {
    await render(
      <PasswordField
        label="Mot de passe"
        value="secret"
        onChangeText={() => undefined}
        testID="pw"
      />,
    );
    expect(screen.getByTestId("pw").props.secureTextEntry).toBe(true);
    await fireEvent.press(screen.getByTestId("pw-toggle"));
    expect(screen.getByTestId("pw").props.secureTextEntry).toBe(false);
  });

  it("works inside a forced dark theme", async () => {
    await render(
      <ThemeProvider scheme="dark">
        <Button label="Valider" onPress={() => undefined} testID="b" />
      </ThemeProvider>,
    );
    expect(screen.getByTestId("b")).toBeOnTheScreen();
  });
});
