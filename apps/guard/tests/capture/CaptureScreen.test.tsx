import { fireEvent, render, screen } from "@testing-library/react-native";

import { CaptureScreen } from "../../src/capture/CaptureScreen";

let mockPermission: { granted: boolean; canAskAgain: boolean } | null = null;
const mockRequestPermission = jest.fn();

jest.mock("expo-camera", () => ({
  CameraView: () => null,
  useCameraPermissions: () => [mockPermission, mockRequestPermission],
}));
jest.mock("expo-image-manipulator", () => ({ ImageManipulator: {}, SaveFormat: { JPEG: "jpeg" } }));

describe("CaptureScreen permission paths", () => {
  beforeEach(() => mockRequestPermission.mockClear());

  it("asks for the camera when it can still ask", async () => {
    mockPermission = { granted: false, canAskAgain: true };
    await render(<CaptureScreen onCaptured={jest.fn()} onManualEntry={jest.fn()} />);
    await fireEvent.press(screen.getByText("Autoriser l'appareil photo"));
    expect(mockRequestPermission).toHaveBeenCalled();
  });

  it("when refused for good, offers the settings and the « sans photo » path", async () => {
    mockPermission = { granted: false, canAskAgain: false };
    const onManualEntry = jest.fn();
    await render(<CaptureScreen onCaptured={jest.fn()} onManualEntry={onManualEntry} />);
    expect(screen.getByText("Ouvrir les paramètres")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("capture-manual"));
    expect(onManualEntry).toHaveBeenCalled();
  });

  it("shows the camera with the framing guide and torch once granted", async () => {
    mockPermission = { granted: true, canAskAgain: true };
    await render(<CaptureScreen onCaptured={jest.fn()} onManualEntry={jest.fn()} />);
    expect(screen.getByTestId("capture-guide")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("capture-torch"));
    expect(screen.getByLabelText("Éteindre la lampe")).toBeTruthy();
  });
});
