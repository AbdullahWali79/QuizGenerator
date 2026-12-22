import { describe, expect, it } from "vitest";
import { buildBreakdown, formatScore, savedAnswers } from "@/lib/quiz-results";

describe("result breakdown", () => {
  it("counts attempted, correct, wrong and skipped questions", () => {
    const result = buildBreakdown([0, 2, -1, 1, -1, 3], 3, 6);
    expect(result).toEqual({ total: 6, attempted: 4, correct: 3, wrong: 1, unattempted: 2, score: 3 });
    expect(result.correct + result.wrong + result.unattempted).toBe(result.total);
    expect(formatScore(result)).toBe("3 / 6");
  });

  it("treats missing trailing answers as skipped", () => {
    expect(buildBreakdown([1], 1, 5)).toEqual({ total: 5, attempted: 1, correct: 1, wrong: 0, unattempted: 4, score: 1 });
  });

  it("ignores answers beyond the assigned question count", () => {
    expect(buildBreakdown([0, 0, 0, 0], 2, 2)).toEqual({ total: 2, attempted: 2, correct: 2, wrong: 0, unattempted: 0, score: 2 });
  });

  it("never reports more correct answers than attempted ones", () => {
    const result = buildBreakdown([-1, -1], 2, 2);
    expect(result).toEqual({ total: 2, attempted: 0, correct: 0, wrong: 0, unattempted: 2, score: 0 });
  });

  it("parses saved answers and falls back to none for invalid data", () => {
    expect(savedAnswers([0, -1, 2])).toEqual([0, -1, 2]);
    expect(savedAnswers(null)).toEqual([]);
    expect(savedAnswers("bad")).toEqual([]);
    expect(savedAnswers([0, "x"])).toEqual([]);
    expect(buildBreakdown(savedAnswers(null), 0, 3)).toEqual({ total: 3, attempted: 0, correct: 0, wrong: 0, unattempted: 3, score: 0 });
  });
});
