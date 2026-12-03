import { fireEvent, render, screen } from "@testing-library/react-native";
import { Text } from "react-native";
import {
  ConfirmDialog,
  DataTableRow,
  DateRangePicker,
  FilterSheet,
  PhotoViewer,
  parseDate,
  type DateRange,
} from "../src";

describe("DataTableRow", () => {
  it("shows the title, badges and label : value details", async () => {
    await render(
      <DataTableRow
        title="1234567.123.16"
        details={[
          { label: "Bloc", value: "03" },
          { label: "Appartement", value: "12" },
        ]}
        badges={<Text>Sans photo</Text>}
      />,
    );
    expect(screen.getByText("1234567.123.16")).toBeOnTheScreen();
    expect(screen.getByText("Bloc : 03")).toBeOnTheScreen();
    expect(screen.getByText("Appartement : 12")).toBeOnTheScreen();
    expect(screen.getByText("Sans photo")).toBeOnTheScreen();
  });

  it("is a button only when onPress is given, at least 48 dp high", async () => {
    const onPress = jest.fn();
    const { rerender } = await render(<DataTableRow title="A" testID="row" />);
    expect(screen.queryByRole("button")).toBeNull();
    await rerender(<DataTableRow title="A" testID="row" onPress={onPress} />);
    expect(screen.getByTestId("row")).toHaveStyle({ minHeight: 48 });
    await fireEvent.press(screen.getByTestId("row"));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe("ConfirmDialog", () => {
  it("renders nothing when hidden", async () => {
    await render(
      <ConfirmDialog
        visible={false}
        title="T"
        message="M"
        onConfirm={jest.fn()}
        onCancel={jest.fn()}
      />,
    );
    expect(screen.queryByText("T")).toBeNull();
  });

  it("confirms or cancels, with a custom confirm label", async () => {
    const onConfirm = jest.fn();
    const onCancel = jest.fn();
    await render(
      <ConfirmDialog
        visible
        destructive
        title="Supprimer la photo ?"
        message="Cette action est définitive."
        confirmLabel="Supprimer"
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    );
    expect(screen.getByText("Cette action est définitive.")).toBeOnTheScreen();
    await fireEvent.press(screen.getByText("Supprimer"));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByText("Annuler"));
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});

describe("FilterSheet", () => {
  it("shows its fields and calls apply, reset and close", async () => {
    const handlers = { onApply: jest.fn(), onReset: jest.fn(), onClose: jest.fn() };
    await render(
      <FilterSheet visible title="Filtres" {...handlers}>
        <Text>Champ</Text>
      </FilterSheet>,
    );
    expect(screen.getByText("Filtres")).toBeOnTheScreen();
    expect(screen.getByText("Champ")).toBeOnTheScreen();
    await fireEvent.press(screen.getByText("Appliquer"));
    await fireEvent.press(screen.getByText("Réinitialiser"));
    await fireEvent.press(screen.getByText("Fermer"));
    expect(handlers.onApply).toHaveBeenCalledTimes(1);
    expect(handlers.onReset).toHaveBeenCalledTimes(1);
    expect(handlers.onClose).toHaveBeenCalledTimes(1);
  });
});

describe("parseDate", () => {
  it.each([
    ["05/03/2026", new Date(2026, 2, 5)],
    ["5-3-2026", new Date(2026, 2, 5)],
    ["29/02/2028", new Date(2028, 1, 29)],
  ])("parses %s", (text, expected) => {
    expect(parseDate(text)).toEqual(expected);
  });

  it.each(["", "31/02/2026", "29/02/2027", "2026-03-05", "1/1/26", "abc", "32/01/2026"])(
    "rejects %p",
    (text) => {
      expect(parseDate(text)).toBeNull();
    },
  );
});

describe("DateRangePicker", () => {
  it("reports the range, the end date covering its whole day", async () => {
    const onChange = jest.fn<void, [DateRange]>();
    await render(<DateRangePicker onChange={onChange} />);
    await fireEvent.changeText(screen.getByTestId("date-range-from"), "01/03/2026");
    await fireEvent.changeText(screen.getByTestId("date-range-to"), "02/03/2026");
    const last = onChange.mock.calls.at(-1)![0];
    expect(last.from).toEqual(new Date(2026, 2, 1));
    expect(last.to).toEqual(new Date(2026, 2, 2, 23, 59, 59, 999));
  });

  it("flags a malformed date and gives null for it", async () => {
    const onChange = jest.fn<void, [DateRange]>();
    await render(<DateRangePicker onChange={onChange} />);
    await fireEvent.changeText(screen.getByTestId("date-range-from"), "31/02/2026");
    expect(screen.getByText("Date invalide. Format attendu : JJ/MM/AAAA.")).toBeOnTheScreen();
    expect(onChange.mock.calls.at(-1)![0]).toEqual({ from: null, to: null });
  });

  it("flags an end date before the start and reports no range", async () => {
    const onChange = jest.fn<void, [DateRange]>();
    await render(<DateRangePicker onChange={onChange} />);
    await fireEvent.changeText(screen.getByTestId("date-range-from"), "10/03/2026");
    await fireEvent.changeText(screen.getByTestId("date-range-to"), "01/03/2026");
    expect(screen.getByText("La date de fin précède la date de début.")).toBeOnTheScreen();
    expect(onChange.mock.calls.at(-1)![0]).toEqual({ from: null, to: null });
  });
});

describe("PhotoViewer", () => {
  it("shows the image and closes", async () => {
    const onClose = jest.fn();
    await render(<PhotoViewer visible uri="https://x.test/p.jpg" onClose={onClose} />);
    expect(screen.getByTestId("photo-viewer-image")).toBeOnTheScreen();
    await fireEvent.press(screen.getByText("Fermer"));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("says why there is no photo", async () => {
    const { rerender } = await render(
      <PhotoViewer visible uri={null} missing="deleted" onClose={jest.fn()} />,
    );
    expect(screen.getByText("Photo supprimée")).toBeOnTheScreen();
    await rerender(<PhotoViewer visible uri={null} onClose={jest.fn()} />);
    expect(screen.getByText("Sans photo")).toBeOnTheScreen();
    expect(screen.queryByTestId("photo-viewer-image")).toBeNull();
  });
});
