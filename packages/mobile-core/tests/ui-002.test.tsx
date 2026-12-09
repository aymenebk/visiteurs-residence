import { fireEvent, render, screen } from "@testing-library/react-native";
import { useState } from "react";
import {
  ApartmentPicker,
  BIG_ACTION_MIN_HEIGHT,
  BigActionButton,
  BlocPicker,
  CallButton,
  FlagBadge,
  PlateField,
} from "../src";

describe("BigActionButton", () => {
  it("is at least 88 dp high and calls onPress unless disabled", async () => {
    const onPress = jest.fn();
    const { rerender } = await render(
      <BigActionButton label="Entrée" onPress={onPress} testID="in" />,
    );
    expect(screen.getByTestId("in")).toHaveStyle({ minHeight: BIG_ACTION_MIN_HEIGHT });
    await fireEvent.press(screen.getByTestId("in"));
    expect(onPress).toHaveBeenCalledTimes(1);

    await rerender(<BigActionButton label="Entrée" onPress={onPress} testID="in" disabled />);
    await fireEvent.press(screen.getByTestId("in"));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});

describe("FlagBadge", () => {
  it("shows the French label of each flag", async () => {
    await render(
      <>
        <FlagBadge kind="noPhoto" />
        <FlagBadge kind="nonStandardPlate" />
      </>,
    );
    expect(screen.getByText("Sans photo")).toBeOnTheScreen();
    expect(screen.getByText("Plaque non standard")).toBeOnTheScreen();
  });
});

describe("BlocPicker and ApartmentPicker", () => {
  it("offers exactly Blocs 01–11", async () => {
    await render(<BlocPicker value={null} onChange={() => undefined} />);
    expect(screen.getByText("01")).toBeOnTheScreen();
    expect(screen.getByText("11")).toBeOnTheScreen();
    expect(screen.queryByText("12")).toBeNull();
    expect(screen.queryByText("00")).toBeNull();
    expect(screen.getAllByRole("button")).toHaveLength(11);
  });

  it("offers exactly Apartments 01–42", async () => {
    await render(<ApartmentPicker value={null} onChange={() => undefined} />);
    expect(screen.getByText("01")).toBeOnTheScreen();
    expect(screen.getByText("42")).toBeOnTheScreen();
    expect(screen.queryByText("43")).toBeNull();
    expect(screen.getAllByRole("button")).toHaveLength(42);
  });

  it("reports the picked number and marks the selection", async () => {
    function Harness() {
      const [bloc, setBloc] = useState<number | null>(null);
      return <BlocPicker value={bloc} onChange={setBloc} />;
    }
    await render(<Harness />);
    await fireEvent.press(screen.getByTestId("bloc-picker-7"));
    expect(screen.getByTestId("bloc-picker-7").props.accessibilityState).toMatchObject({
      selected: true,
    });
    expect(screen.getByTestId("bloc-picker-3").props.accessibilityState).toMatchObject({
      selected: false,
    });
  });

  it("options are at least 56 dp (gloves, one hand)", async () => {
    await render(<ApartmentPicker value={null} onChange={() => undefined} />);
    expect(screen.getByTestId("apartment-picker-1")).toHaveStyle({ minHeight: 56, minWidth: 56 });
  });
});

describe("PlateField", () => {
  function Harness({ standard }: { standard: boolean }) {
    const [value, setValue] = useState("1234567.123.16");
    const [confirmed, setConfirmed] = useState(false);
    return (
      <PlateField
        value={value}
        onChangeText={setValue}
        standard={standard}
        confirmed={confirmed}
        onConfirmedChange={setConfirmed}
      />
    );
  }

  it("shows no warning for a standard plate", async () => {
    await render(<Harness standard />);
    expect(screen.queryByTestId("plate-field-warning")).toBeNull();
    expect(screen.queryByTestId("plate-field-confirm")).toBeNull();
  });

  it("asks for explicit confirmation of a non-standard plate", async () => {
    await render(<Harness standard={false} />);
    expect(screen.getByTestId("plate-field-warning")).toBeOnTheScreen();
    const box = screen.getByTestId("plate-field-confirm");
    expect(box.props.accessibilityState).toMatchObject({ checked: false });
    await fireEvent.press(box);
    expect(screen.getByTestId("plate-field-confirm").props.accessibilityState).toMatchObject({
      checked: true,
    });
  });

  it("clears the confirmation when the plate is edited", async () => {
    await render(<Harness standard={false} />);
    await fireEvent.press(screen.getByTestId("plate-field-confirm"));
    await fireEvent.changeText(screen.getByTestId("plate-field"), "ABC 123");
    expect(screen.getByTestId("plate-field-confirm").props.accessibilityState).toMatchObject({
      checked: false,
    });
    expect(screen.getByTestId("plate-field").props.value).toBe("ABC 123");
  });
});

describe("CallButton", () => {
  it("dials the representative number, spaces removed, then reports it", async () => {
    const openUrl = jest.fn(() => Promise.resolve(true));
    const onCallStarted = jest.fn();
    await render(
      <CallButton phone="0555 12 34 56" openUrl={openUrl} onCallStarted={onCallStarted} />,
    );
    await fireEvent.press(screen.getByTestId("call-button"));
    expect(openUrl).toHaveBeenCalledWith("tel:0555123456");
    await screen.findByTestId("call-button");
    await Promise.resolve();
    expect(onCallStarted).toHaveBeenCalledTimes(1);
  });

  it("does not report a call, nor throw, when the phone cannot dial", async () => {
    const openUrl = jest.fn(() => Promise.reject(new Error("no dialer")));
    const onCallStarted = jest.fn();
    await render(<CallButton phone="0555123456" openUrl={openUrl} onCallStarted={onCallStarted} />);
    await fireEvent.press(screen.getByTestId("call-button"));
    await Promise.resolve();
    await Promise.resolve();
    expect(openUrl).toHaveBeenCalledTimes(1);
    expect(onCallStarted).not.toHaveBeenCalled();
  });

  it.each([null, "", "   "])("explains that no number exists for %p", async (phone) => {
    const openUrl = jest.fn(() => Promise.resolve(true));
    await render(<CallButton phone={phone} openUrl={openUrl} />);
    expect(screen.getByText("Aucun numéro disponible pour ce bloc")).toBeOnTheScreen();
    expect(screen.queryByTestId("call-button")).toBeNull();
    expect(openUrl).not.toHaveBeenCalled();
  });
});
