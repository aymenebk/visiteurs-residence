import { fireEvent, renderRouter, screen } from "expo-router/testing-library";

import SignedInLayout from "../app/(home)/_layout";
import HomeRoute from "../app/(home)/home";
import RootLayout from "../app/_layout";
import Index from "../app/index";
import LoginRoute from "../app/login/index";

const routes = {
  _layout: RootLayout,
  index: Index,
  "login/index": LoginRoute,
  "(home)/_layout": SignedInLayout,
  "(home)/home": HomeRoute,
};

describe("guard navigation (T015, T016)", () => {
  it("opens on the login screen", async () => {
    await renderRouter(routes, { initialUrl: "/" });
    expect(screen).toHavePathname("/login");
    expect(screen.getByTestId("guard-login")).toBeOnTheScreen();
  });

  it("shows the API mode under the login form in development (mock by default)", async () => {
    delete process.env.EXPO_PUBLIC_API;
    await renderRouter(routes, { initialUrl: "/login" });
    expect(screen.getByTestId("login-footer")).toHaveTextContent("API : mock");
  });

  it("puts the header with logout on the home screen; logout returns to login", async () => {
    await renderRouter(routes, { initialUrl: "/home" });
    expect(screen.getByTestId("guard-header")).toBeOnTheScreen();
    expect(screen.getByTestId("guard-home")).toBeOnTheScreen();
    await fireEvent.press(screen.getByTestId("logout-button"));
    expect(screen).toHavePathname("/login");
  });
});
