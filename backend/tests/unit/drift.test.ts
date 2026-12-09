import { describe, expect, it } from "vitest";

import { clockOffsetSeconds, hasClockDrift } from "../../src/offline/drift.js";

// 005:T006 — research D-3: |receivedAt − sentAt| > 5 min, or capturedAt more than 5 min ahead.
const receivedAt = new Date("2026-12-09T10:00:00.000Z");
const at = (minutes: number) => new Date(receivedAt.getTime() + minutes * 60_000).toISOString();
const THRESHOLD = 5 * 60;
const item = (over: Partial<{ capturedOffline: boolean; capturedAt: string; sentAt: string }>) => ({
  capturedOffline: true,
  capturedAt: at(-10),
  sentAt: at(0),
  ...over,
});

describe("clockOffsetSeconds", () => {
  it("is the server clock minus the phone clock at send time", () => {
    expect(clockOffsetSeconds(at(-10), receivedAt)).toBe(600);
    expect(clockOffsetSeconds(at(3), receivedAt)).toBe(-180);
    expect(clockOffsetSeconds(at(0), receivedAt)).toBe(0);
  });
});

describe("hasClockDrift", () => {
  it("does not flag a right clock, even after a long outage", () => {
    expect(hasClockDrift(item({ capturedAt: at(-180) }), receivedAt, THRESHOLD)).toBe(false);
  });

  it("flags a phone clock more than 5 minutes behind or ahead at send time", () => {
    expect(hasClockDrift(item({ sentAt: at(-6) }), receivedAt, THRESHOLD)).toBe(true);
    expect(hasClockDrift(item({ sentAt: at(6), capturedAt: at(0) }), receivedAt, THRESHOLD)).toBe(
      true,
    );
  });

  it("does not flag exactly 5 minutes (strictly more than the threshold)", () => {
    expect(hasClockDrift(item({ sentAt: at(-5) }), receivedAt, THRESHOLD)).toBe(false);
  });

  it("flags a capture time more than 5 minutes in the future", () => {
    expect(hasClockDrift(item({ capturedAt: at(6) }), receivedAt, THRESHOLD)).toBe(true);
    expect(hasClockDrift(item({ capturedAt: at(4) }), receivedAt, THRESHOLD)).toBe(false);
  });

  it("never flags an online item (server time is official)", () => {
    expect(
      hasClockDrift(item({ capturedOffline: false, sentAt: at(-60) }), receivedAt, THRESHOLD),
    ).toBe(false);
  });
});
