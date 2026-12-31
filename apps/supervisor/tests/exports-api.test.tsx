// 006:T013, T014 — export from the search screen against the contract mock (in-process fetch).
// The mock's jobs move with its own clock, which the tests advance.
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { createApiClient } from "@visiteurs/contract";
import { I18nProvider } from "@visiteurs/mobile-core";
import { createMockServer } from "../../../packages/contract/mock/server";
import { createApiExports } from "../app/api/exportsApi";
import { createApiMonitoring } from "../app/api/monitoringApi";
import type { DownloadDeps } from "../app/exports/download";
import { ExportsScreen } from "../app/exports/ExportsScreen";
import { ExportsSourceProvider } from "../app/fake/ExportsSourceContext";
import { MonitoringSourceProvider } from "../app/fake/MonitoringSourceContext";
import { translator } from "../app/i18n";
import { SearchScreen } from "../app/search/SearchScreen";

const BASE = "http://mock.test";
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
  const api = createApiClient({ baseUrl: BASE, fetch: fetchViaMock, getToken: () => token });
  token = (await api.supervisorLogin({ password: "Responsable01", deviceId: DEVICE })).token;
  return {
    mock,
    exportsSource: createApiExports(api, session, BASE),
    monitoring: createApiMonitoring(api, session, "http://mock.test"),
  };
}

const deps = (): DownloadDeps => ({
  save: jest.fn(() => Promise.resolve("file:///cache/passages.csv")),
  canShare: jest.fn(() => Promise.resolve(true)),
  share: jest.fn(() => Promise.resolve()),
});

describe("createApiExports on the contract mock", () => {
  it("creates a job, lists it, makes the download link absolute, and cancels or deletes it", async () => {
    const { mock, exportsSource } = await setup();
    const job = await exportsSource.create("csv", { status: "exited" });
    expect(job.status).toBe("queued");
    mock.state.advanceClock(4);
    const [done] = await exportsSource.list();
    expect(done).toMatchObject({ id: job.id, status: "done" });
    expect(done!.download!.url).toMatch(/^http:\/\/mock\.test\/v1\/export-files\/.+\?exp=\d+&sig=/);

    await exportsSource.remove(job.id);
    expect(await exportsSource.list()).toEqual([]);
  });

  it("refuses a 4th job with the French message of EXPORT_QUEUE_FULL", async () => {
    const { exportsSource } = await setup();
    for (let i = 0; i < 3; i += 1) await exportsSource.create("csv", {});
    await expect(exportsSource.create("pdf", {})).rejects.toMatchObject({
      status: 409,
      problem: { code: "EXPORT_QUEUE_FULL" },
    });
  });
});

describe("ExportsScreen on the contract mock", () => {
  it("creates an export of the given search, shows progress, then downloads and shares it", async () => {
    const { mock, exportsSource } = await setup();
    const d = deps();
    await render(
      <I18nProvider translator={translator}>
        <ExportsSourceProvider source={exportsSource}>
          <ExportsScreen
            downloadDeps={d}
            pollMs={20}
            search={{ plateContains: "1234567" }}
            searchSummary="3 passage(s)"
          />
        </ExportsSourceProvider>
      </I18nProvider>,
    );
    await fireEvent.press(screen.getByTestId("export-create"));
    expect(await screen.findByTestId(/^export-status-/)).toHaveTextContent("En attente");
    mock.state.advanceClock(1.5);
    await waitFor(() =>
      expect(screen.getByTestId(/^export-status-/)).toHaveTextContent(
        /En cours · \d+ \/ \d+ lignes/,
      ),
    );
    mock.state.advanceClock(4);
    await fireEvent.press(await screen.findByTestId(/^export-download-/));
    await waitFor(() => expect(d.share).toHaveBeenCalled());
    expect(d.save).toHaveBeenCalledWith(
      expect.objectContaining({
        fileName: expect.stringMatching(/^passages_.*\.csv$/) as string,
        url: expect.stringContaining("http://mock.test/v1/export-files/") as string,
      }),
    );
  });

  it("shows the French message of EXPORT_QUEUE_FULL when 3 jobs are already running", async () => {
    const { exportsSource } = await setup();
    await render(
      <I18nProvider translator={translator}>
        <ExportsSourceProvider source={exportsSource}>
          <ExportsScreen downloadDeps={deps()} pollMs={20} />
        </ExportsSourceProvider>
      </I18nProvider>,
    );
    // Created after the (slow) render: the mock's jobs end 3 s after they start, on the real clock.
    for (let i = 0; i < 3; i += 1) await exportsSource.create("csv", {});
    await fireEvent.press(screen.getByTestId("export-create"));
    expect(await screen.findByText(/Trop d'exports en cours/)).toBeOnTheScreen();
  });
});

describe("SearchScreen export button", () => {
  it("hands the applied filters, without paging, and a summary to the export screen", async () => {
    const { monitoring } = await setup();
    const onExport = jest.fn();
    await render(
      <I18nProvider translator={translator}>
        <MonitoringSourceProvider source={monitoring}>
          <SearchScreen onExport={onExport} />
        </MonitoringSourceProvider>
      </I18nProvider>,
    );
    await fireEvent.changeText(await screen.findByTestId("search-plate"), "1234567");
    await fireEvent.press(screen.getByTestId("search-run"));
    await waitFor(() => expect(screen.getByTestId("search-total")).toHaveTextContent(/passage/));
    await fireEvent.press(await screen.findByTestId("search-export"));
    expect(onExport).toHaveBeenCalledTimes(1);
    const [search, summary] = onExport.mock.calls[0] as [Record<string, unknown>, string];
    expect(search).toEqual({ plateContains: "1234567" });
    expect(summary).toMatch(/passage\(s\)/);
  });
});
