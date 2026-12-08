// 005:T009 — quarantined item detail screen on fake data.
import type { ReactElement } from "react";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { I18nProvider } from "@visiteurs/mobile-core";
import { MonitoringSourceProvider } from "../app/fake/MonitoringSourceContext";
import { createFakeSource } from "../app/fake/monitoring";
import { QuarantineSourceProvider } from "../app/fake/QuarantineSourceContext";
import { createFakeQuarantine, FAKE_QUARANTINE_IDS } from "../app/fake/quarantine";
import { translator } from "../app/i18n";
import { QuarantineDetailScreen } from "../app/review/quarantine/QuarantineDetailScreen";

const NOW = Date.parse("2026-12-03T12:00:00Z");

function renderWith(ui: ReactElement, monitoring = createFakeSource(() => NOW).source) {
  return render(
    <I18nProvider translator={translator}>
      <MonitoringSourceProvider source={monitoring}>
        <QuarantineSourceProvider source={createFakeQuarantine(() => NOW)}>
          {ui}
        </QuarantineSourceProvider>
      </MonitoringSourceProvider>
    </I18nProvider>,
  );
}

describe("QuarantineDetailScreen (fake data)", () => {
  it("shows the data, the refusal reason in French, the guards and the photo", async () => {
    await renderWith(<QuarantineDetailScreen quarantineId={FAKE_QUARANTINE_IDS.alreadyOpen} />);
    expect(await screen.findByTestId("quarantine-data")).toBeOnTheScreen();
    expect(screen.getByText("1234567.123.16")).toBeOnTheScreen();
    expect(screen.getByTestId("quarantine-reason")).toHaveTextContent(
      "Ce véhicule a déjà une visite en cours.",
    );
    expect(screen.getByTestId("quarantine-people")).toHaveTextContent(/Fait par : g01/);
    expect(screen.getByTestId("quarantine-people")).toHaveTextContent(/Envoyé par : g01/);
    expect(screen.getByTestId("quarantine-photo")).toBeOnTheScreen();
    expect(screen.getByTestId("quarantine-offset")).toHaveTextContent("à l'heure");
  });

  it("says when the author is unknown and when there is no photo", async () => {
    await renderWith(<QuarantineDetailScreen quarantineId={FAKE_QUARANTINE_IDS.unknownAuthor} />);
    expect(await screen.findByTestId("quarantine-people")).toHaveTextContent(/Fait par : Inconnu/);
    expect(screen.getByTestId("quarantine-people")).toHaveTextContent(/Envoyé par : g02/);
    expect(screen.getByTestId("quarantine-no-photo")).toBeOnTheScreen();
  });

  it("warns when the phone clock was far off", async () => {
    await renderWith(<QuarantineDetailScreen quarantineId={FAKE_QUARANTINE_IDS.clockOff} />);
    const offset = await screen.findByTestId("quarantine-offset");
    expect(offset).toHaveTextContent(/10 min d'avance/);
    expect(offset).toHaveTextContent(/écart important/);
  });

  it("resolves the item with a note through the review item", async () => {
    const monitoring = createFakeSource(() => NOW).source;
    const open = await monitoring.listReview("open");
    const target = open.find((r) => r.type === "sync_quarantined")!;
    const quarantine = createFakeQuarantine(() => NOW);
    const found = await quarantine.getItem(FAKE_QUARANTINE_IDS.alreadyOpen);
    // The fake lists use their own review ids: point the quarantine item at an existing one.
    const source = { getItem: () => Promise.resolve({ ...found, reviewItemId: target.id }) };
    const onResolved = jest.fn();
    await render(
      <I18nProvider translator={translator}>
        <MonitoringSourceProvider source={monitoring}>
          <QuarantineSourceProvider source={source}>
            <QuarantineDetailScreen
              quarantineId={FAKE_QUARANTINE_IDS.alreadyOpen}
              onResolved={onResolved}
            />
          </QuarantineSourceProvider>
        </MonitoringSourceProvider>
      </I18nProvider>,
    );
    await fireEvent.changeText(await screen.findByTestId("quarantine-note"), "Vu avec le gardien");
    await fireEvent.press(screen.getByTestId("quarantine-resolve"));
    expect(await screen.findByTestId("quarantine-resolved")).toBeOnTheScreen();
    expect(onResolved).toHaveBeenCalled();
    const resolved = await monitoring.listReview("resolved");
    expect(resolved.find((r) => r.id === target.id)?.note).toBe("Vu avec le gardien");
  });

  it("answers in French when the item does not exist", async () => {
    await renderWith(
      <QuarantineDetailScreen quarantineId="00000000-0000-4000-8000-000000000000" />,
    );
    await waitFor(() =>
      expect(screen.getByTestId("quarantine-error")).toHaveTextContent(
        "Élément en quarantaine introuvable.",
      ),
    );
  });
});
