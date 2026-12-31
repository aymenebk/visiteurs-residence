// 005:T018 — the background task is defined by the app entry itself: a wake-up without a screen
// never loads app/_layout.tsx.
import * as TaskManager from "expo-task-manager";

import packageJson from "../../package.json";

jest.mock("expo-router/entry", () => ({}));
jest.mock("expo-task-manager", () => ({ defineTask: jest.fn() }));
jest.mock("expo-background-task", () => ({ BackgroundTaskResult: {} }));

it("defines the sync task from the entry point", () => {
  expect(packageJson.main).toBe("index.ts");
  jest.requireActual("../../index");
  expect(TaskManager.defineTask).toHaveBeenCalledWith("offline-sync", expect.any(Function));
});
