import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { Text } from "react-native";
import { IdleGuard, IdleTimer } from "../src/idle";

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe("IdleTimer", () => {
  it("fires once after the timeout", () => {
    const onIdle = jest.fn();
    const timer = new IdleTimer({ timeoutMs: 1000, onIdle });
    timer.start();
    jest.advanceTimersByTime(999);
    expect(onIdle).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(onIdle).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(5000);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it("is postponed by touches", () => {
    const onIdle = jest.fn();
    const timer = new IdleTimer({ timeoutMs: 1000, onIdle });
    timer.start();
    jest.advanceTimersByTime(900);
    timer.touch();
    jest.advanceTimersByTime(900);
    expect(onIdle).not.toHaveBeenCalled();
    jest.advanceTimersByTime(100);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it("ignores touches when stopped and never fires after stop", () => {
    const onIdle = jest.fn();
    const timer = new IdleTimer({ timeoutMs: 1000, onIdle });
    timer.touch();
    expect(timer.running).toBe(false);
    timer.start();
    timer.stop();
    jest.advanceTimersByTime(5000);
    expect(onIdle).not.toHaveBeenCalled();
  });

  it("applies a new timeout immediately", () => {
    const onIdle = jest.fn();
    const timer = new IdleTimer({ timeoutMs: 10_000, onIdle });
    timer.start();
    timer.setTimeoutMs(500);
    jest.advanceTimersByTime(500);
    expect(onIdle).toHaveBeenCalledTimes(1);
  });
});

describe("IdleGuard", () => {
  it("fires onIdle after the delay and resets on user touches", async () => {
    const onIdle = jest.fn();
    await render(
      <IdleGuard timeoutSeconds={60} onIdle={onIdle} testID="guard">
        <Text testID="content">contenu</Text>
      </IdleGuard>,
    );
    await act(() => {
      jest.advanceTimersByTime(50_000);
    });
    await fireEvent(screen.getByTestId("guard"), "touchStartCapture");
    await act(() => {
      jest.advanceTimersByTime(50_000);
    });
    expect(onIdle).not.toHaveBeenCalled();
    await act(() => {
      jest.advanceTimersByTime(10_000);
    });
    expect(onIdle).toHaveBeenCalledTimes(1);
  });

  it("stays off without a timeout", async () => {
    const onIdle = jest.fn();
    await render(
      <IdleGuard timeoutSeconds={undefined} onIdle={onIdle}>
        <Text>contenu</Text>
      </IdleGuard>,
    );
    await act(() => {
      jest.advanceTimersByTime(10 * 60_000);
    });
    expect(onIdle).not.toHaveBeenCalled();
  });
});
