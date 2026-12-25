import { describe, expect, it } from "vitest";
import { daysLeft, needsExpiryReminder, parseMyPackage } from "@/lib/packages";

const NOW = Date.parse("2026-12-24T12:00:00Z");
const pending = { plan: "basic", amount: 1000, transactionId: "T-1", createdAt: "2026-12-24T00:00:00Z" };
const base = { plan: "basic", ends_at: "2027-01-01T00:00:00Z", pending: null, last_rejected: null, logo: "", bank: null };

describe("package expiry reminder", () => {
  it("starts three days before the end", () => {
    expect(daysLeft("2026-12-27T12:00:00Z", NOW)).toBe(3);
    expect(needsExpiryReminder({ plan: "basic", endsAt: "2026-12-27T12:00:00Z", pending: null }, NOW)).toBe(true);
    expect(needsExpiryReminder({ plan: "basic", endsAt: "2026-12-27T12:00:01Z", pending: null }, NOW)).toBe(false);
  });

  it("stays quiet without a package or while a payment is pending", () => {
    expect(needsExpiryReminder({ plan: null, endsAt: null, pending: null }, NOW)).toBe(false);
    expect(needsExpiryReminder({ plan: "pro", endsAt: "2026-12-25T00:00:00Z", pending }, NOW)).toBe(false);
  });
});

describe("package limits", () => {
  it("reads the limits and usage", () => {
    const pkg = parseMyPackage({ ...base, quiz_limit: 4, student_limit: 40, quizzes_used: 2 });
    expect([pkg.quizLimit, pkg.studentLimit, pkg.quizzesUsed]).toEqual([4, 40, 2]);
  });

  it("treats missing or null limits as unlimited", () => {
    expect(parseMyPackage(base).quizLimit).toBeNull();
    expect(parseMyPackage({ ...base, quiz_limit: null, student_limit: null, quizzes_used: 9 }).studentLimit).toBeNull();
  });
});
