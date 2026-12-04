import { fireEvent, render, screen } from "@testing-library/react-native";
import { PasswordChangeForm, PasswordRulesHint, checkPasswordRules } from "../src";

describe("checkPasswordRules (temporary local copy of the policy)", () => {
  it.each([
    ["abc12345", true],
    ["Motdepasse1", true],
    ["abc1234", false], // 7 characters
    ["abcdefgh", false], // no digit
    ["12345678", false], // no letter
    ["", false],
  ])("%p → ok=%p", (password, ok) => {
    expect(checkPasswordRules(password).ok).toBe(ok);
  });

  it("counts accented letters as letters", () => {
    expect(checkPasswordRules("éééééé12").ok).toBe(true);
  });
});

describe("PasswordRulesHint", () => {
  it("marks each rule as met or not", async () => {
    await render(<PasswordRulesHint password="abcdefgh" />);
    expect(screen.getByText("✓ au moins 8 caractères")).toBeOnTheScreen();
    expect(screen.getByText("✓ au moins une lettre")).toBeOnTheScreen();
    expect(screen.getByText("✗ au moins un chiffre")).toBeOnTheScreen();
  });
});

describe("PasswordChangeForm", () => {
  async function fill(testID: string, text: string) {
    await fireEvent.changeText(screen.getByTestId(testID), text);
  }

  it("stays disabled until the password meets the rules and is confirmed", async () => {
    const onSubmit = jest.fn();
    await render(<PasswordChangeForm onSubmit={onSubmit} />);
    const submit = () => screen.getByTestId("password-change-submit");

    await fill("password-change-new", "court1");
    await fill("password-change-confirm", "court1");
    await fireEvent.press(submit());
    expect(onSubmit).not.toHaveBeenCalled();

    await fill("password-change-new", "Motdepasse1");
    await fireEvent.press(submit()); // confirmation no longer matches
    expect(onSubmit).not.toHaveBeenCalled();
    expect(screen.getByText("Les deux mots de passe ne correspondent pas.")).toBeOnTheScreen();

    await fill("password-change-confirm", "Motdepasse1");
    await fireEvent.press(submit());
    expect(onSubmit).toHaveBeenCalledWith({ newPassword: "Motdepasse1" });
  });

  it("asks for the current password when required and sends it", async () => {
    const onSubmit = jest.fn();
    await render(<PasswordChangeForm requireCurrent onSubmit={onSubmit} />);
    await fill("password-change-new", "Motdepasse1");
    await fill("password-change-confirm", "Motdepasse1");
    await fireEvent.press(screen.getByTestId("password-change-submit"));
    expect(onSubmit).not.toHaveBeenCalled(); // current password still empty

    await fill("password-change-current", "ancien1234");
    await fireEvent.press(screen.getByTestId("password-change-submit"));
    expect(onSubmit).toHaveBeenCalledWith({
      currentPassword: "ancien1234",
      newPassword: "Motdepasse1",
    });
  });

  it("shows the error message and is disabled while submitting", async () => {
    const onSubmit = jest.fn();
    await render(
      <PasswordChangeForm
        onSubmit={onSubmit}
        errorMessage="Mot de passe actuel incorrect."
        submitting
      />,
    );
    expect(screen.getByText("Mot de passe actuel incorrect.")).toBeOnTheScreen();
    await fill("password-change-new", "Motdepasse1");
    await fill("password-change-confirm", "Motdepasse1");
    await fireEvent.press(screen.getByTestId("password-change-submit"));
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("uses a custom button label", async () => {
    await render(<PasswordChangeForm onSubmit={jest.fn()} submitLabel="Créer le gardien" />);
    expect(screen.getByText("Créer le gardien")).toBeOnTheScreen();
    expect(screen.queryByText("Changer le mot de passe")).toBeNull();
  });
});
