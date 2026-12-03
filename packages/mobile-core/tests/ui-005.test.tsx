import { render, screen } from "@testing-library/react-native";
import { OfflineBanner, StatusPill, type PillStatus } from "../src";

describe("OfflineBanner", () => {
  it("renders nothing when online with nothing pending", async () => {
    await render(<OfflineBanner offline={false} pendingCount={0} />);
    expect(screen.queryByTestId("offline-banner")).toBeNull();
  });

  it("says offline with the pending count and the age of the oldest item", async () => {
    await render(<OfflineBanner offline pendingCount={3} oldestAgeMinutes={45} />);
    expect(screen.getByText("Hors connexion")).toBeOnTheScreen();
    expect(screen.getByText("3 éléments en attente · Plus ancien : 45 min")).toBeOnTheScreen();
  });

  it("uses the singular for one item and shows offline with nothing pending", async () => {
    const { rerender } = await render(<OfflineBanner offline pendingCount={1} />);
    expect(screen.getByText("1 élément en attente")).toBeOnTheScreen();
    await rerender(<OfflineBanner offline pendingCount={0} />);
    expect(screen.getByText("Hors connexion")).toBeOnTheScreen();
    expect(screen.queryByText(/en attente/)).toBeNull();
  });

  it("shows synchronisation while online with items still pending", async () => {
    await render(<OfflineBanner offline={false} pendingCount={2} />);
    expect(screen.getByText("Synchronisation en cours")).toBeOnTheScreen();
    expect(screen.queryByText("Hors connexion")).toBeNull();
  });

  it.each([
    [59, "59 min"],
    [60, "1 h"],
    [150, "2 h"],
    [3000, "2 j"],
  ])("formats an oldest age of %i minutes as %s", async (minutes, text) => {
    await render(<OfflineBanner offline pendingCount={2} oldestAgeMinutes={minutes} />);
    expect(screen.getByText(`2 éléments en attente · Plus ancien : ${text}`)).toBeOnTheScreen();
  });
});

describe("StatusPill", () => {
  it.each<[PillStatus, string]>([
    ["pending", "En attente"],
    ["sending", "Envoi…"],
    ["synced", "Synchronisé"],
    ["quarantined", "À vérifier"],
  ])("shows the French label of %s", async (status, label) => {
    await render(<StatusPill status={status} />);
    expect(screen.getByText(label)).toBeOnTheScreen();
  });
});
