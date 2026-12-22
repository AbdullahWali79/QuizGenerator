import { describe, expect, it } from "vitest";
import { resolveAnswer, rowsToQuiz, rowsToTrueFalseQuiz, scoreBuckets } from "@/lib/quiz-parse";

describe("rowsToQuiz", () => {
  it("skips header and reads letter answers", () => {
    const r = rowsToQuiz([
      ["Question", "Option A", "Option B", "Option C", "Option D", "Answer"],
      ["2+2?", "3", "4", "5", "6", "B"],
    ]);
    expect(r.questions).toEqual([{ q: "2+2?", options: ["3", "4", "5", "6"] }]);
    expect(r.answerKey).toEqual([1]);
  });
  it("reports a row whose answer matches no option", () => {
    const r = rowsToQuiz([["Q", "a", "b", "Z"]]);
    expect(r.questions).toHaveLength(0);
    expect(r.errors).toHaveLength(1);
  });
});

describe("resolveAnswer", () => {
  it("accepts number and option text", () => {
    expect(resolveAnswer("3", ["x", "y", "z"])).toBe(2);
    expect(resolveAnswer("Lahore", ["Karachi", "Lahore"])).toBe(1);
  });
});

describe("scoreBuckets", () => {
  it("puts full marks in the top bucket", () => {
    expect(scoreBuckets([{ score: 10, total: 10 }])[4]?.students).toBe(1);
  });
});

describe("rowsToTrueFalseQuiz", () => {
  it("reads True/False answers and skips the header", () => {
    const r = rowsToTrueFalseQuiz([["Question", "Answer"], ["Sky is blue", "True"], ["2+2=5", "f"], ["Bad", "maybe"]]);
    expect(r.answerKey).toStrictEqual([0, 1]);
    expect(r.questions[0]?.options).toStrictEqual(["True", "False"]);
    expect(r.errors).toHaveLength(1);
  });
});
