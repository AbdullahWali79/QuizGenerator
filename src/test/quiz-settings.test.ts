import { describe, expect, it } from "vitest";
import { clampQuestionsPerStudent, parseQuestionSeconds, parseQuestionsPerStudent } from "@/lib/quiz-settings";

describe("questions per student", () => {
  it("treats a blank value as all questions", () => {
    expect(parseQuestionsPerStudent("", 50)).toEqual({ value: null, error: null });
    expect(parseQuestionsPerStudent("  ", 50)).toEqual({ value: null, error: null });
  });

  it("accepts 1 up to the size of the question bank", () => {
    expect(parseQuestionsPerStudent("20", 50)).toEqual({ value: 20, error: null });
    expect(parseQuestionsPerStudent("1", 50).value).toBe(1);
    expect(parseQuestionsPerStudent("50", 50).value).toBe(50);
  });

  it("rejects values above the bank, zero, negatives and decimals", () => {
    expect(parseQuestionsPerStudent("51", 50).error).toContain("cannot exceed the 50 questions");
    expect(parseQuestionsPerStudent("0", 50).error).not.toBeNull();
    expect(parseQuestionsPerStudent("-3", 50).error).not.toBeNull();
    expect(parseQuestionsPerStudent("2.5", 50).error).not.toBeNull();
    expect(parseQuestionsPerStudent("abc", 50).error).not.toBeNull();
  });

  it("clamps the limit when questions are removed", () => {
    expect(clampQuestionsPerStudent(20, 15)).toBe(15);
    expect(clampQuestionsPerStudent(20, 30)).toBe(20);
    expect(clampQuestionsPerStudent(null, 30)).toBeNull();
    expect(clampQuestionsPerStudent(5, 0)).toBeNull();
  });
});

describe("seconds per question", () => {
  it("allows 0 to disable the per-question timer", () => {
    expect(parseQuestionSeconds("0")).toEqual({ value: 0, error: null });
  });

  it("accepts 5 to 3600 seconds and defaults a blank value to 60", () => {
    expect(parseQuestionSeconds("5").value).toBe(5);
    expect(parseQuestionSeconds("3600").value).toBe(3600);
    expect(parseQuestionSeconds("").value).toBe(60);
  });

  it("rejects 1-4, negatives, values above 3600 and decimals", () => {
    for (const bad of ["1", "4", "-1", "3601", "7.5", "x"]) {
      expect(parseQuestionSeconds(bad).error).not.toBeNull();
    }
  });
});
