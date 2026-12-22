import { describe, expect, it } from "vitest";
import { countWords, hasJustification, prepareQuizAnswers } from "@/lib/quiz-justification";
import { isReviewMode, parseMinJustificationWords } from "@/lib/quiz-settings";
import { createAnswerKeyPdf, questionStats } from "@/lib/answer-key-pdf";

describe("minimum justification words", () => {
  it("counts runs of non-space characters", () => {
    expect(countWords("")).toBe(0);
    expect(countWords("  because   it\nis right ")).toBe(4);
  });

  it("needs the minimum number of words when one is set", () => {
    expect(hasJustification("too short", 3)).toBe(false);
    expect(hasJustification("long enough now", 3)).toBe(true);
    expect(hasJustification("anything", 0)).toBe(true);
  });

  it("turns answers with too few words into unanswered", () => {
    expect(prepareQuizAnswers([1, 2], ["one", "one two three"], true, 2, 3)).toEqual([-1, 2]);
  });

  it("parses the minimum words setting", () => {
    expect(parseMinJustificationWords("")).toEqual({ value: 0, error: null });
    expect(parseMinJustificationWords("20")).toEqual({ value: 20, error: null });
    expect(parseMinJustificationWords("501").error).not.toBeNull();
    expect(parseMinJustificationWords("2.5").error).not.toBeNull();
  });

  it("accepts only known review modes", () => {
    expect(isReviewMode("after_submit")).toBe(true);
    expect(isReviewMode("always")).toBe(false);
  });
});

describe("answer key", () => {
  it("maps each student's own question set back to bank questions", () => {
    const stats = questionStats(
      [0, 1, 2],
      [
        { user_id: "a", answers: [2, 1] },
        { user_id: "b", answers: [0, -1, 2] },
      ],
      new Map([["a", [2, 1]]]),
    );
    expect(stats).toEqual([
      { asked: 1, answered: 1, correct: 1 },
      { asked: 2, answered: 1, correct: 1 },
      { asked: 2, answered: 2, correct: 2 },
    ]);
  });

  it("creates a PDF with every question", () => {
    const doc = createAnswerKeyPdf("Test", [{ q: "2 + 2?", options: ["3", "4"] }], [1], [{ asked: 0, answered: 0, correct: 0 }], 0);
    expect(doc.getNumberOfPages()).toBe(1);
  });
});
