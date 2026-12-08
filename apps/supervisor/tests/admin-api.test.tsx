// 004:T020–T022 — the admin data source and the own-password screen against the contract mock
// (same rules as the backend), reached through an in-process fetch.
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { createApiClient } from "@visiteurs/contract";
import { I18nProvider } from "@visiteurs/mobile-core";
import { createMockServer } from "../../../packages/contract/mock/server";
import { createApiAdmin } from "../app/api/adminApi";
import { AccountScreen } from "../app/admin/account/AccountScreen";
import { AdminSourceProvider } from "../app/fake/AdminSourceContext";
import { AdminError } from "../app/fake/admin";
import { translator } from "../app/i18n";

const BASE = "http://mock.test";

function setup() {
  const mock = createMockServer({ richSeed: true });
  const fetchViaMock: typeof fetch = async (input, init) => {
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
    );
    const response = await mock.app.inject({
      method: (init?.method ?? "GET") as "GET",
      url: url.pathname + url.search,
      headers: init?.headers as Record<string, string>,
      payload: init?.body as string | undefined,
    });
    return new Response(response.statusCode === 204 ? null : response.body, {
      status: response.statusCode,
      headers: response.headers as Record<string, string>,
    });
  };
  let token: string | null = null;
  const handleError = jest.fn(() => Promise.resolve(true));
  const api = createApiClient({ baseUrl: BASE, fetch: fetchViaMock, getToken: () => token });
  const source = createApiAdmin(api, { handleError } as never);
  const signIn = async () => {
    token = (
      await api.supervisorLogin({
        password: "Responsable01",
        deviceId: "11111111-1111-4111-8111-111111111111",
      })
    ).token;
  };
  return { mock, source, signIn, handleError, signOut: () => (token = null) };
}

const code = async (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: unknown) => (e instanceof AdminError ? e.code : "OTHER"),
  );

describe("createApiAdmin on the contract mock", () => {
  it("lists the guards with the limit and lock state, and the 11 Blocs", async () => {
    const { source, signIn } = setup();
    await signIn();
    const list = await source.listGuards();
    expect(list.activeLimit).toBe(10);
    expect(list.activeCount).toBe(9);
    expect(list.items.find((g) => g.identifier === "glocked")?.lock.locked).toBe(true);
    const blocs = await source.listBlocs();
    expect(blocs).toHaveLength(11);
    expect(blocs.find((b) => b.number === 7)?.representativePhone).toBeNull();
  });

  it("creates a guard, then refuses the next one at the limit and a taken identifier", async () => {
    const { source, signIn } = setup();
    await signIn();
    const created = await source.createGuard({ identifier: "g10", initialPassword: "Motdepasse1" });
    expect(created).toMatchObject({ identifier: "g10", mustChangePassword: true });
    expect(
      await code(source.createGuard({ identifier: "G10", initialPassword: "Motdepasse1" })),
    ).toBe("IDENTIFIER_TAKEN");
    expect(
      await code(source.createGuard({ identifier: "g11", initialPassword: "Motdepasse1" })),
    ).toBe("ACTIVE_GUARD_LIMIT");
  });

  it("deactivates, unlocks, resets and updates a Bloc contact", async () => {
    const { source, signIn } = setup();
    await signIn();
    const { items } = await source.listGuards();
    const g01 = items.find((g) => g.identifier === "g01")!;
    const locked = items.find((g) => g.identifier === "glocked")!;
    await source.deactivateGuard(g01.id);
    await source.unlockGuard(locked.id);
    await source.setGuardPassword(g01.id, "Nouveau0001");
    const after = (await source.listGuards()).items;
    expect(after.find((g) => g.identifier === "g01")).toMatchObject({
      active: false,
      mustChangePassword: true,
    });
    expect(after.find((g) => g.identifier === "glocked")?.lock.locked).toBe(false);
    const bloc = await source.updateBloc(7, {
      representativeName: "M. Test",
      representativePhone: "0555 12 34 56",
    });
    expect(bloc.representativePhone).toBe("0555123456");
    expect(await code(source.updateBloc(7, { representativePhone: "abc" }))).toBe("PHONE_INVALID");
  });

  it("hands a 401 to the session store so the Responsable returns to the login screen", async () => {
    const { source, signIn, signOut, handleError } = setup();
    await signIn();
    signOut();
    await code(source.listGuards());
    expect(handleError).toHaveBeenCalledWith("UNAUTHENTICATED");
  });
});

describe("AccountScreen on the contract mock", () => {
  async function renderAccount(source: ReturnType<typeof setup>["source"]) {
    await render(
      <I18nProvider translator={translator}>
        <AdminSourceProvider source={source}>
          <AccountScreen />
        </AdminSourceProvider>
      </I18nProvider>,
    );
  }
  const fill = async (current: string, next: string) => {
    await fireEvent.changeText(screen.getByTestId("account-password-current"), current);
    await fireEvent.changeText(screen.getByTestId("account-password-new"), next);
    await fireEvent.changeText(screen.getByTestId("account-password-confirm"), next);
    await fireEvent.press(screen.getByTestId("account-password-submit"));
  };

  it("shows a French message when the current password is wrong", async () => {
    const { source, signIn } = setup();
    await signIn();
    await renderAccount(source);
    await fill("mauvais", "Nouveau0001");
    expect(await screen.findByText("Mot de passe actuel incorrect.")).toBeTruthy();
  });

  it("changes the password and confirms", async () => {
    const { source, signIn, mock } = setup();
    await signIn();
    await renderAccount(source);
    await fill("Responsable01", "Nouveau0001");
    await waitFor(() => expect(screen.getByTestId("account-notice")).toBeTruthy());
    expect(mock.state.supervisorPassword).toBe("Nouveau0001");
  });
});
