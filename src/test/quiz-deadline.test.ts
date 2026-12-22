import { describe, expect, it } from "vitest";
import { extendedDuration, formatClock, quizCountdown, remainingQuizMs, studentDeadlineMs } from "@/lib/quiz-deadline";
import { clockOffsetMs } from "@/lib/server-clock";

const joinedAt = "2026-12-11T10:00:00.000Z";
const joinedMs = new Date(joinedAt).getTime();

describe("per-student quiz deadline", () => {
  it("starts the countdown when the student first joins", () => {
    expect(studentDeadlineMs({ startedAt: joinedAt, durationMinutes: 40 })).toBe(joinedMs + 40 * 60_000);
  });

  it("has no deadline before the student starts", () => {
    expect(studentDeadlineMs({ startedAt: null, durationMinutes: 40 })).toBeNull();
    expect(studentDeadlineMs({ startedAt: undefined, durationMinutes: 40 })).toBeNull();
  });

  it("gives a late joiner the full duration from their own start", () => {
    const late = "2026-12-11T10:30:00.000Z";
    expect(studentDeadlineMs({ startedAt: late, durationMinutes: 40 })).toBe(
      new Date(late).getTime() + 40 * 60_000,
    );
  });

  it("does not give extra time after an approved retake", () => {
    // Student joined at 10:00 for a 40-minute quiz, pressed a restricted key at 10:12 and the admin
    // approved the retake at 10:32. The session keeps its first start, so the quiz still ends at 10:40.
    const deadline = studentDeadlineMs({ startedAt: joinedAt, durationMinutes: 40 });
    const approvedAt = new Date("2026-12-11T10:32:00.000Z").getTime();
    expect(deadline).toBe(new Date("2026-12-11T10:40:00.000Z").getTime());
    expect(remainingQuizMs(deadline, approvedAt, false)).toBe(8 * 60_000);
    expect(remainingQuizMs(deadline, new Date("2026-12-11T10:50:00.000Z").getTime(), false)).toBe(0);
  });

  it("has no time left for a retake approved after the deadline", () => {
    const deadline = studentDeadlineMs({ startedAt: joinedAt, durationMinutes: 40 });
    expect(remainingQuizMs(deadline, joinedMs + 45 * 60_000, false)).toBe(0);
  });

  it("moves every student's deadline when the admin adds time", () => {
    const before = studentDeadlineMs({ startedAt: joinedAt, durationMinutes: 40 });
    const after = studentDeadlineMs({ startedAt: joinedAt, durationMinutes: 50 });
    expect(before).not.toBeNull();
    expect(after).toBe((before ?? 0) + 10 * 60_000);
  });

  it("ends everyone's time at once when the admin ends the quiz", () => {
    expect(remainingQuizMs(joinedMs + 60_000, joinedMs, true)).toBe(0);
    expect(remainingQuizMs(null, joinedMs, true)).toBe(0);
  });

  it("counts down and stops at zero", () => {
    expect(remainingQuizMs(joinedMs + 60_000, joinedMs, false)).toBe(60_000);
    expect(remainingQuizMs(joinedMs + 60_000, joinedMs + 90_000, false)).toBe(0);
    expect(remainingQuizMs(null, joinedMs, false)).toBeNull();
  });
});

describe("admin Add time", () => {
  it("adds whole minutes to a live quiz", () => {
    expect(extendedDuration(40, 10)).toEqual({ ok: true, minutes: 50 });
  });

  it("rejects shortening, zero and fractional minutes", () => {
    expect(extendedDuration(40, -5).ok).toBe(false);
    expect(extendedDuration(40, 0).ok).toBe(false);
    expect(extendedDuration(40, 2.5).ok).toBe(false);
  });

  it("caps a quiz at 24 hours", () => {
    expect(extendedDuration(1430, 20).ok).toBe(false);
    expect(extendedDuration(1430, 10)).toEqual({ ok: true, minutes: 1440 });
  });
});

describe("admin quiz countdown", () => {
  const startedMs = new Date(joinedAt).getTime();

  it("shows the full time when the quiz has just started", () => {
    expect(quizCountdown(joinedAt, 20, startedMs)).toEqual({ remainingMs: 20 * 60_000, fraction: 1 });
  });

  it("shrinks as time passes", () => {
    expect(quizCountdown(joinedAt, 20, startedMs + 5 * 60_000)).toEqual({ remainingMs: 15 * 60_000, fraction: 0.75 });
  });

  it("grows back when the admin adds time", () => {
    expect(quizCountdown(joinedAt, 30, startedMs + 10 * 60_000)).toEqual({ remainingMs: 20 * 60_000, fraction: 2 / 3 });
  });

  it("stops at zero when the time is up", () => {
    expect(quizCountdown(joinedAt, 20, startedMs + 25 * 60_000)).toEqual({ remainingMs: 0, fraction: 0 });
  });

  it("has no countdown without a start time", () => {
    expect(quizCountdown(null, 20, startedMs)).toBeNull();
  });

  it("formats minutes and hours", () => {
    expect(formatClock(75_000)).toBe("1:15");
    expect(formatClock(3_725_000)).toBe("1:02:05");
    expect(formatClock(0)).toBe("0:00");
    expect(formatClock(59_001)).toBe("1:00");
  });
});

describe("server clock offset", () => {
  it("measures how far the server clock is ahead of the device", () => {
    // Device clock is 10 minutes behind: the request left at device 10:00:00.000 and returned 200 ms later.
    const sent = new Date("2026-12-11T10:00:00.000Z").getTime();
    expect(clockOffsetMs("2026-12-11T10:10:00.100Z", sent, sent + 200)).toBe(10 * 60_000);
  });

  it("measures a device clock that runs ahead", () => {
    const sent = new Date("2026-12-11T12:00:00.000Z").getTime();
    expect(clockOffsetMs("2026-12-11T10:00:00.050Z", sent, sent + 100)).toBe(-2 * 60 * 60_000);
  });

  it("ignores missing, invalid or slow answers", () => {
    expect(clockOffsetMs(undefined, 0, 100)).toBeNull();
    expect(clockOffsetMs(null, 0, 100)).toBeNull();
    expect(clockOffsetMs("not a date", 0, 100)).toBeNull();
    expect(clockOffsetMs("2026-12-11T10:00:00.000Z", 0, 6000)).toBeNull();
  });

  it("keeps a student whose phone clock is 2 hours ahead on the admin's time", () => {
    // Quiz started at 10:00 for 40 minutes; the student joins at server 10:05 with a phone showing 12:05.
    const deadline = studentDeadlineMs({ startedAt: joinedAt, durationMinutes: 40 });
    const phoneNow = new Date("2026-12-11T12:05:00.000Z").getTime();
    expect(remainingQuizMs(deadline, phoneNow, false)).toBe(0);
    const offset = clockOffsetMs("2026-12-11T10:05:00.000Z", phoneNow, phoneNow);
    expect(offset).not.toBeNull();
    expect(remainingQuizMs(deadline, phoneNow + (offset ?? 0), false)).toBe(35 * 60_000);
  });
});
