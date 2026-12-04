import type { ReactElement } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react-native";
import { I18nProvider } from "@visiteurs/mobile-core";
import { BlocEditScreen } from "../app/admin/blocs/BlocEditScreen";
import { BlocsListScreen } from "../app/admin/blocs/BlocsListScreen";
import { CreateGuardScreen } from "../app/admin/guards/CreateGuardScreen";
import { GuardDetailScreen } from "../app/admin/guards/GuardDetailScreen";
import { GuardsListScreen } from "../app/admin/guards/GuardsListScreen";
import { AdminSourceProvider } from "../app/fake/AdminSourceContext";
import {
  AdminError,
  createFakeAdmin,
  normalizePhone,
  type AdminSource,
  type GuardAccount,
} from "../app/fake/admin";
import { translator } from "../app/i18n";

const NOW = Date.parse("2026-12-03T12:00:00Z");
const PASSWORD = "Motdepasse1";

function renderWith(source: AdminSource, ui: ReactElement) {
  return render(
    <I18nProvider translator={translator}>
      <AdminSourceProvider source={source}>{ui}</AdminSourceProvider>
    </I18nProvider>,
  );
}

async function guardByIdentifier(source: AdminSource, identifier: string): Promise<GuardAccount> {
  const { items } = await source.listGuards();
  return items.find((g) => g.identifier === identifier)!;
}

async function failureCode(promise: Promise<unknown>): Promise<string | null> {
  try {
    await promise;
    return null;
  } catch (e) {
    return e instanceof AdminError ? e.code : "OTHER";
  }
}

describe("fake admin source (rules of the draft contract)", () => {
  it("starts with the quickstart accounts: 3 active of 10, one locked, one deactivated", async () => {
    const list = await createFakeAdmin(() => NOW).listGuards();
    expect(list.activeCount).toBe(3);
    expect(list.activeLimit).toBe(10);
    expect(list.items.find((g) => g.identifier === "glocked")?.lock.locked).toBe(true);
    expect(list.items.find((g) => g.identifier === "g04")?.active).toBe(false);
  });

  it("refuses a taken identifier (any case), a weak password and a bad identifier", async () => {
    const source = createFakeAdmin(() => NOW);
    expect(
      await failureCode(source.createGuard({ identifier: "G01", initialPassword: PASSWORD })),
    ).toBe("IDENTIFIER_TAKEN");
    expect(
      await failureCode(source.createGuard({ identifier: "g10", initialPassword: "court1" })),
    ).toBe("PASSWORD_POLICY");
    expect(
      await failureCode(source.createGuard({ identifier: "a b", initialPassword: PASSWORD })),
    ).toBe("VALIDATION_FAILED");
  });

  it("creates a guard who must change the initial password, up to 10 active", async () => {
    const source = createFakeAdmin(() => NOW);
    const created = await source.createGuard({ identifier: "g10", initialPassword: PASSWORD });
    expect(created.mustChangePassword).toBe(true);
    for (let n = 11; n <= 16; n += 1) {
      await source.createGuard({ identifier: `g${n}`, initialPassword: PASSWORD });
    }
    expect((await source.listGuards()).activeCount).toBe(10);
    expect(
      await failureCode(source.createGuard({ identifier: "g17", initialPassword: PASSWORD })),
    ).toBe("ACTIVE_GUARD_LIMIT");
    // A deactivated account frees a place, but reactivating it is refused while 10 are active.
    const g04 = await guardByIdentifier(source, "g04");
    expect(await failureCode(source.reactivateGuard(g04.id))).toBe("ACTIVE_GUARD_LIMIT");
    await source.deactivateGuard((await guardByIdentifier(source, "g01")).id);
    await source.reactivateGuard(g04.id);
    expect((await source.listGuards()).activeCount).toBe(10);
  });

  it("a password reset forces a change at next login and clears the lockout", async () => {
    const source = createFakeAdmin(() => NOW);
    const locked = await guardByIdentifier(source, "glocked");
    await source.setGuardPassword(locked.id, PASSWORD);
    const after = await guardByIdentifier(source, "glocked");
    expect(after.mustChangePassword).toBe(true);
    expect(after.lock).toEqual({ locked: false, lockedUntil: null, failedCount: 0 });
    expect(await failureCode(source.setGuardPassword(locked.id, "abc"))).toBe("PASSWORD_POLICY");
    expect(await failureCode(source.setGuardPassword("nope", PASSWORD))).toBe("GUARD_NOT_FOUND");
  });

  it("normalizes phone numbers like the draft: separators removed, 8–15 digits, optional +", () => {
    expect(normalizePhone("0555 12 34 56")).toBe("0555123456");
    expect(normalizePhone("+213-555.12.34.56")).toBe("+213555123456");
    expect(normalizePhone("1234567")).toBeNull();
    expect(normalizePhone("abcdefghij")).toBeNull();
    expect(normalizePhone("")).toBeNull();
  });
});

describe("GuardsListScreen", () => {
  it("shows the active count against the limit, the lock end and the deactivated account", async () => {
    await renderWith(
      createFakeAdmin(() => NOW),
      <GuardsListScreen />,
    );
    expect(await screen.findByText("3 / 10 gardiens actifs")).toBeOnTheScreen();
    expect(
      within(screen.getByTestId("guard-glocked")).getByText(/Bloqué jusqu'à \d{2}:\d{2}/),
    ).toBeOnTheScreen();
    expect(within(screen.getByTestId("guard-g04")).getByText("État : Désactivé")).toBeOnTheScreen();
    expect(within(screen.getByTestId("guard-g01")).getByText("État : Actif")).toBeOnTheScreen();
  });

  it("opens a guard and the creation form", async () => {
    const onOpenGuard = jest.fn();
    const onCreate = jest.fn();
    const source = createFakeAdmin(() => NOW);
    await renderWith(source, <GuardsListScreen onOpenGuard={onOpenGuard} onCreate={onCreate} />);
    await screen.findByTestId("guard-g01");
    await fireEvent.press(screen.getByTestId("guard-g01"));
    expect(onOpenGuard).toHaveBeenCalledWith((await guardByIdentifier(source, "g01")).id);
    await fireEvent.press(screen.getByTestId("guard-create"));
    expect(onCreate).toHaveBeenCalledTimes(1);
  });
});

describe("GuardDetailScreen", () => {
  it("unlocks a locked account", async () => {
    const source = createFakeAdmin(() => NOW);
    const locked = await guardByIdentifier(source, "glocked");
    await renderWith(source, <GuardDetailScreen guardId={locked.id} />);
    await fireEvent.press(await screen.findByTestId("guard-unlock"));
    expect(await screen.findByText("Compte débloqué.")).toBeOnTheScreen();
    expect(screen.queryByTestId("guard-unlock")).toBeNull();
    expect((await guardByIdentifier(source, "glocked")).lock.locked).toBe(false);
  });

  it("asks for confirmation before deactivating, and only then deactivates", async () => {
    const source = createFakeAdmin(() => NOW);
    const g01 = await guardByIdentifier(source, "g01");
    await renderWith(source, <GuardDetailScreen guardId={g01.id} />);
    await fireEvent.press(await screen.findByTestId("guard-deactivate"));
    expect(screen.getByText("Désactiver ce gardien ?")).toBeOnTheScreen();
    expect(screen.queryByText(/dernier gardien actif/)).toBeNull();

    await fireEvent.press(screen.getByTestId("confirm-dialog-cancel"));
    expect((await guardByIdentifier(source, "g01")).active).toBe(true);

    await fireEvent.press(screen.getByTestId("guard-deactivate"));
    await fireEvent.press(screen.getByTestId("confirm-dialog-confirm"));
    expect(await screen.findByText("Compte désactivé.")).toBeOnTheScreen();
    expect((await guardByIdentifier(source, "g01")).active).toBe(false);
    expect(screen.getByTestId("guard-reactivate")).toBeOnTheScreen();
  });

  it("warns when deactivating the last active guard", async () => {
    const source = createFakeAdmin(() => NOW);
    await source.deactivateGuard((await guardByIdentifier(source, "g02")).id);
    await source.deactivateGuard((await guardByIdentifier(source, "glocked")).id);
    const g01 = await guardByIdentifier(source, "g01");
    await renderWith(source, <GuardDetailScreen guardId={g01.id} />);
    await fireEvent.press(await screen.findByTestId("guard-deactivate"));
    expect(screen.getByText(/dernier gardien actif/)).toBeOnTheScreen();
  });

  it("shows the limit message when reactivation is refused", async () => {
    const source = createFakeAdmin(() => NOW);
    for (let n = 10; n <= 16; n += 1) {
      await source.createGuard({ identifier: `g${n}`, initialPassword: PASSWORD });
    }
    const g04 = await guardByIdentifier(source, "g04");
    await renderWith(source, <GuardDetailScreen guardId={g04.id} />);
    await fireEvent.press(await screen.findByTestId("guard-reactivate"));
    expect(
      await screen.findByText("Limite atteinte : 10 gardiens actifs au maximum."),
    ).toBeOnTheScreen();
    expect((await guardByIdentifier(source, "g04")).active).toBe(false);
  });

  it("resets the password: the guard must change it at next login", async () => {
    const source = createFakeAdmin(() => NOW);
    const g01 = await guardByIdentifier(source, "g01");
    await renderWith(source, <GuardDetailScreen guardId={g01.id} />);
    await fireEvent.press(await screen.findByTestId("guard-reset-toggle"));
    await fireEvent.changeText(screen.getByTestId("guard-reset-new"), PASSWORD);
    await fireEvent.changeText(screen.getByTestId("guard-reset-confirm"), PASSWORD);
    await fireEvent.press(screen.getByTestId("guard-reset-submit"));
    expect(
      await screen.findByText(
        "Mot de passe défini. Le gardien devra le changer à sa prochaine connexion.",
      ),
    ).toBeOnTheScreen();
    expect((await guardByIdentifier(source, "g01")).mustChangePassword).toBe(true);
    await waitFor(() => expect(screen.queryByTestId("guard-reset-submit")).toBeNull());
  });

  it("says so for an unknown guard", async () => {
    await renderWith(
      createFakeAdmin(() => NOW),
      <GuardDetailScreen guardId="nope" />,
    );
    expect(await screen.findByTestId("guard-not-found")).toBeOnTheScreen();
  });
});

describe("CreateGuardScreen", () => {
  async function fill(identifier: string, password: string) {
    await fireEvent.changeText(screen.getByTestId("create-identifier"), identifier);
    await fireEvent.changeText(screen.getByTestId("create-password-new"), password);
    await fireEvent.changeText(screen.getByTestId("create-password-confirm"), password);
    await fireEvent.press(screen.getByTestId("create-password-submit"));
  }

  it("creates a guard and confirms it", async () => {
    const source = createFakeAdmin(() => NOW);
    const onCreated = jest.fn();
    await renderWith(source, <CreateGuardScreen onCreated={onCreated} />);
    await fill("g10", PASSWORD);
    expect(
      await screen.findByText(
        "Gardien g10 créé. Il devra changer son mot de passe à sa première connexion.",
      ),
    ).toBeOnTheScreen();
    expect(onCreated).toHaveBeenCalledTimes(1);
    expect((await guardByIdentifier(source, "g10")).mustChangePassword).toBe(true);
  });

  it("shows « identifiant déjà utilisé » for a duplicate", async () => {
    await renderWith(
      createFakeAdmin(() => NOW),
      <CreateGuardScreen />,
    );
    await fill("g01", PASSWORD);
    expect(await screen.findByText("Cet identifiant est déjà utilisé.")).toBeOnTheScreen();
  });

  it("does not submit an invalid identifier", async () => {
    const source = createFakeAdmin(() => NOW);
    await renderWith(source, <CreateGuardScreen />);
    await fill("a b", PASSWORD);
    expect(screen.getByTestId("create-identifier-error")).toBeOnTheScreen();
    expect((await source.listGuards()).items).toHaveLength(4);
  });
});

describe("BlocsListScreen and BlocEditScreen", () => {
  it("lists Blocs 01–11 and shows missing representatives and numbers", async () => {
    const onOpenBloc = jest.fn();
    await renderWith(
      createFakeAdmin(() => NOW),
      <BlocsListScreen onOpenBloc={onOpenBloc} />,
    );
    expect(await screen.findByTestId("bloc-1")).toBeOnTheScreen();
    expect(screen.getByTestId("bloc-11")).toBeOnTheScreen();
    expect(
      within(screen.getByTestId("bloc-7")).getByText("Nom du représentant : Aucun représentant"),
    ).toBeOnTheScreen();
    expect(
      within(screen.getByTestId("bloc-7")).getByText("Numéro de téléphone : Aucun numéro"),
    ).toBeOnTheScreen();
    expect(
      within(screen.getByTestId("bloc-9")).getByText("Nom du représentant : Mme Benali"),
    ).toBeOnTheScreen();
    expect(
      within(screen.getByTestId("bloc-9")).getByText("Numéro de téléphone : Aucun numéro"),
    ).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId("bloc-5"));
    expect(onOpenBloc).toHaveBeenCalledWith(5);
  });

  it("saves a new number (separators removed) so the next call uses it", async () => {
    const source = createFakeAdmin(() => NOW);
    await renderWith(source, <BlocEditScreen number={5} />);
    await waitFor(() => expect(screen.getByTestId("bloc-phone").props.value).not.toBe(""));
    await fireEvent.changeText(screen.getByTestId("bloc-phone"), "0661 22 33 44");
    await fireEvent.press(screen.getByTestId("bloc-save"));
    expect(await screen.findByText("Contact enregistré.")).toBeOnTheScreen();
    expect((await source.listBlocs()).find((b) => b.number === 5)?.representativePhone).toBe(
      "0661223344",
    );
  });

  it("refuses a number that is not callable, without calling the server", async () => {
    const source = createFakeAdmin(() => NOW);
    const spy = jest.spyOn(source, "updateBloc");
    await renderWith(source, <BlocEditScreen number={5} />);
    await waitFor(() => expect(screen.getByTestId("bloc-phone").props.value).not.toBe(""));
    await fireEvent.changeText(screen.getByTestId("bloc-phone"), "12345");
    expect(
      screen.getByText("Numéro invalide. Exemple : 0555 12 34 56 ou +213555123456."),
    ).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId("bloc-save"));
    expect(spy).not.toHaveBeenCalled();
  });

  it("clears the number when the field is emptied", async () => {
    const source = createFakeAdmin(() => NOW);
    await renderWith(source, <BlocEditScreen number={5} />);
    await waitFor(() => expect(screen.getByTestId("bloc-phone").props.value).not.toBe(""));
    await fireEvent.changeText(screen.getByTestId("bloc-phone"), "");
    await fireEvent.press(screen.getByTestId("bloc-save"));
    expect(await screen.findByText("Contact enregistré.")).toBeOnTheScreen();
    expect((await source.listBlocs()).find((b) => b.number === 5)?.representativePhone).toBeNull();
  });
});
