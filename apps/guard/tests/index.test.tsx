import { render, screen } from "@testing-library/react-native";

import Index from "../app/index";

describe("placeholder screen", () => {
  it("shows the app name and the API mode (mock by default)", async () => {
    delete process.env.EXPO_PUBLIC_API;
    await render(<Index />);
    expect(screen.getByText("Suivi Visiteurs")).toBeTruthy();
    expect(screen.getByTestId("api-mode")).toHaveTextContent("API : mock");
  });
});
