import { act, renderHook } from "@testing-library/react-native";
import {
  useMonitoring,
  type FetchSummary,
  type MonitoringSummary,
} from "../app/hooks/useMonitoring";

const summary = (version: string, presentCount = 3): MonitoringSummary => ({
  version,
  presentCount,
  entriesToday: 7,
  reviewOpenCount: 1,
});

/** Lets the pending promise callbacks of one poll run. */
async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe("useMonitoring", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("polls at once, then every second, sending the last version as If-None-Match", async () => {
    const fetchSummary = jest
      .fn<ReturnType<FetchSummary>, Parameters<FetchSummary>>()
      .mockResolvedValueOnce({ status: 200, summary: summary("1") })
      .mockResolvedValueOnce({ status: 304 })
      .mockResolvedValueOnce({ status: 200, summary: summary("2", 4) });
    const { result } = await renderHook(() => useMonitoring({ fetchSummary, active: true }));
    await flush();
    expect(fetchSummary).toHaveBeenNthCalledWith(1, null);
    expect(result.current.summary?.presentCount).toBe(3);

    await act(() => {
      jest.advanceTimersByTime(1000);
    });
    await flush();
    expect(fetchSummary).toHaveBeenNthCalledWith(2, "1");
    expect(result.current.summary?.version).toBe("1"); // 304: unchanged

    await act(() => {
      jest.advanceTimersByTime(1000);
    });
    await flush();
    expect(fetchSummary).toHaveBeenNthCalledWith(3, "1");
    expect(result.current.summary).toEqual(summary("2", 4));
  });

  it("does not poll while inactive and resumes when it becomes active", async () => {
    const fetchSummary = jest.fn<ReturnType<FetchSummary>, Parameters<FetchSummary>>(() =>
      Promise.resolve({ status: 200, summary: summary("1") }),
    );
    const { rerender } = await renderHook(
      (props: { active: boolean }) => useMonitoring({ fetchSummary, active: props.active }),
      { initialProps: { active: false } },
    );
    await act(() => {
      jest.advanceTimersByTime(5000);
    });
    expect(fetchSummary).not.toHaveBeenCalled();

    await rerender({ active: true });
    await flush();
    expect(fetchSummary).toHaveBeenCalledTimes(1);

    await rerender({ active: false });
    await act(() => {
      jest.advanceTimersByTime(5000);
    });
    await flush();
    expect(fetchSummary).toHaveBeenCalledTimes(1);
  });

  it("never has two polls in flight", async () => {
    let release: (() => void) | undefined;
    const fetchSummary = jest.fn<ReturnType<FetchSummary>, Parameters<FetchSummary>>(
      () =>
        new Promise((resolve) => {
          release = () => resolve({ status: 200, summary: summary("1") });
        }),
    );
    await renderHook(() => useMonitoring({ fetchSummary, active: true }));
    await act(() => {
      jest.advanceTimersByTime(10_000);
    });
    expect(fetchSummary).toHaveBeenCalledTimes(1); // the slow first poll blocks the others

    await act(() => {
      release?.();
    });
    await flush();
    await act(() => {
      jest.advanceTimersByTime(1000);
    });
    expect(fetchSummary).toHaveBeenCalledTimes(2);
  });

  it("keeps the last figures on failure, flags the error, and recovers", async () => {
    const fetchSummary = jest
      .fn<ReturnType<FetchSummary>, Parameters<FetchSummary>>()
      .mockResolvedValueOnce({ status: 200, summary: summary("1") })
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValueOnce({ status: 304 });
    const { result } = await renderHook(() => useMonitoring({ fetchSummary, active: true }));
    await flush();

    await act(() => {
      jest.advanceTimersByTime(1000);
    });
    await flush();
    expect(result.current.error).toBe(true);
    expect(result.current.summary?.presentCount).toBe(3);

    await act(() => {
      jest.advanceTimersByTime(1000);
    });
    await flush();
    expect(result.current.error).toBe(false);
  });

  it("stops polling on unmount", async () => {
    const fetchSummary = jest.fn<ReturnType<FetchSummary>, Parameters<FetchSummary>>(() =>
      Promise.resolve({ status: 304 }),
    );
    const { unmount } = await renderHook(() => useMonitoring({ fetchSummary, active: true }));
    await flush();
    await unmount();
    await act(() => {
      jest.advanceTimersByTime(5000);
    });
    expect(fetchSummary).toHaveBeenCalledTimes(1);
  });
});
