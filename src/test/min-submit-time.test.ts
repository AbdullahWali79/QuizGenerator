import { describe, expect, it } from "vitest";
import { formatCountdown, submitLockMs } from "@/lib/quiz-deadline";
import { parseMinSubmitMinutes } from "@/lib/quiz-settings";

const start = "2026-12-16T10:00:00Z";
const startMs = Date.parse(start);

describe("minimum time before submit", () => {
  it("locks submit until the minimum time after the shared quiz start", () => {
    const timing = { startedAt: start, durationMinutes: 120 };
    expect(submitLockMs(timing, 30, startMs + 10 * 60_000, false)).toBe(20 * 60_000);
    expect(submitLockMs(timing, 30, startMs + 30 * 60_000, false)).toBe(0);
  });

  it("never locks past the deadline, after the quiz ends, or when off", () => {
    expect(submitLockMs({ startedAt: start, durationMinutes: 20 }, 30, startMs + 5 * 60_000, false)).toBe(15 * 60_000);
    expect(submitLockMs({ startedAt: start, durationMinutes: 120 }, 30, startMs, true)).toBe(0);
    expect(submitLockMs({ startedAt: start, durationMinutes: 120 }, 0, startMs, false)).toBe(0);
    expect(submitLockMs({ startedAt: null, durationMinutes: 120 }, 30, startMs, false)).toBe(0);
  });

  it("validates the setting against the quiz duration", () => {
    expect(parseMinSubmitMinutes("", 120)).toEqual({ value: 0, error: null });
    expect(parseMinSubmitMinutes("30", 120)).toEqual({ value: 30, error: null });
    expect(parseMinSubmitMinutes("120", 120).error).not.toBeNull();
    expect(parseMinSubmitMinutes("-1", 120).error).not.toBeNull();
  });

  it("formats the countdown", () => {
    expect(formatCountdown(65_000)).toBe("1:05");
    expect(formatCountdown(3_909_000)).toBe("1:05:09");
  });
});
