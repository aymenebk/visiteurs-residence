// 005:T025 — quarantine detail and resolution against the contract mock (in-process fetch).
import { fireEvent, render, screen } from "@testing-library/react-native";
import { createApiClient } from "@visiteurs/contract";
import { I18nProvider } from "@visiteurs/mobile-core";
import { createMockServer } from "../../../packages/contract/mock/server";
import { createApiMonitoring } from "../app/api/monitoringApi";
import { createApiQuarantine } from "../app/api/quarantineApi";
import { MonitoringSourceProvider } from "../app/fake/MonitoringSourceContext";
import { QuarantineSourceProvider } from "../app/fake/QuarantineSourceContext";
import { translator } from "../app/i18n";
import { QuarantineDetailScreen } from "../app/review/quarantine/QuarantineDetailScreen";

const DEVICE = "11111111-1111-4111-8111-111111111111";

async function setup() {
  const mock = createMockServer({ richSeed: true });
  const fetchViaMock: typeof fetch = async (input, init) => {
    const url = new URL(
      typeof input === "string" ? input : input instanceof URL ? input.href : input.url,
    );
    const response = await mock.app.inject({
      method: (init?.method ?? "GET") as "GET",
      url: url.pathname + url.search,
      headers: { ...(init?.headers as Record<string, string>), host: "mock.test" },
      payload: init?.body as string | undefined,
    });
    return new Response([204, 304].includes(response.statusCode) ? null : response.body, {
      status: response.statusCode,
      headers: response.headers as Record<string, string>,
    });
  };
  let token: string | null = null;
  const session = { handleError: jest.fn(() => Promise.resolve(true)) } as never;
  const api = createApiClient({
    baseUrl: "http://mock.test",
    fetch: fetchViaMock,
    getToken: () => token,
  });
  token = (await api.supervisorLogin({ password: "Responsable01", deviceId: DEVICE })).token;
  return {
    monitoring: createApiMonitoring(api, session, "http://mock.test"),
    quarantine: createApiQuarantine(api, session, "http://mock.test"),
  };
}

async function firstQuarantineItem(monitoring: Awaited<ReturnType<typeof setup>>["monitoring"]) {
  const open = await monitoring.listReview("open");
  const review = open.find((r) => r.type === "sync_quarantined")!;
  return { review, quarantineId: review.ref.quarantineId! };
}

describe("quarantine detail on the contract mock", () => {
  it("opens the item a « À vérifier » entry points to, with its reason and guards", async () => {
    const { monitoring, quarantine } = await setup();
    const { review, quarantineId } = await firstQuarantineItem(monitoring);
    const item = await quarantine.getItem(quarantineId);
    expect(item.reviewItemId).toBe(review.id);

    await render(
      <I18nProvider translator={translator}>
        <MonitoringSourceProvider source={monitoring}>
          <QuarantineSourceProvider source={quarantine}>
            <QuarantineDetailScreen quarantineId={quarantineId} />
          </QuarantineSourceProvider>
        </MonitoringSourceProvider>
      </I18nProvider>,
    );
    expect(await screen.findByTestId("quarantine-data")).toBeOnTheScreen();
    expect(screen.getByTestId("quarantine-reason")).toBeOnTheScreen();
    expect(screen.getByTestId("quarantine-people")).toHaveTextContent(/Envoyé par : g0\d/);
  });

  it("resolves the item with a note and moves it to the resolved list", async () => {
    const { monitoring, quarantine } = await setup();
    const { review, quarantineId } = await firstQuarantineItem(monitoring);
    const before = (await monitoring.listReview("open")).length;
    await render(
      <I18nProvider translator={translator}>
        <MonitoringSourceProvider source={monitoring}>
          <QuarantineSourceProvider source={quarantine}>
            <QuarantineDetailScreen quarantineId={quarantineId} />
          </QuarantineSourceProvider>
        </MonitoringSourceProvider>
      </I18nProvider>,
    );
    await fireEvent.changeText(await screen.findByTestId("quarantine-note"), "Doublon, ignoré");
    await fireEvent.press(screen.getByTestId("quarantine-resolve"));
    expect(await screen.findByTestId("quarantine-resolved")).toBeOnTheScreen();
    expect((await monitoring.listReview("open")).length).toBe(before - 1);
    const resolved = await monitoring.listReview("resolved");
    expect(resolved.find((r) => r.id === review.id)?.note).toBe("Doublon, ignoré");
  });

  it("answers in French for an unknown item", async () => {
    const { monitoring, quarantine } = await setup();
    await render(
      <I18nProvider translator={translator}>
        <MonitoringSourceProvider source={monitoring}>
          <QuarantineSourceProvider source={quarantine}>
            <QuarantineDetailScreen quarantineId="00000000-0000-4000-8000-000000000000" />
          </QuarantineSourceProvider>
        </MonitoringSourceProvider>
      </I18nProvider>,
    );
    expect(await screen.findByTestId("quarantine-error")).toHaveTextContent(
      "Élément en quarantaine introuvable.",
    );
  });
});
