import { describe, expect, it } from "vitest";
import { hasJustification, prepareQuizAnswers } from "@/lib/quiz-justification";

describe("student justification rules", () => {
  it("requires a written reason rather than whitespace", () => {
    expect(hasJustification(" \n\t ")).toBe(false);
    expect(hasJustification("Because the temperature is higher.")).toBe(true);
  });
  it("keeps simple quiz answers without requiring reasons", () => {
    expect(prepareQuizAnswers([1, 0], [], false, 2)).toEqual([1, 0]);
  });
  it("counts expired selections without reasons as unanswered", () => {
    expect(prepareQuizAnswers([1, 0, 2], ["Because of gravity", " ", ""], true, 3)).toEqual([1, -1, -1]);
  });
  it("preserves original question indices for shuffled answers", () => {
    expect(prepareQuizAnswers([-1, 2, 0], ["", "Second original question", "First displayed question"], true, 3)).toEqual([-1, 2, 0]);
  });
  it("bounds reason length", () => {
    expect(hasJustification("a".repeat(2000))).toBe(true);
    expect(hasJustification("a".repeat(2001))).toBe(false);
  });
});
describe("buildAttemptPayload", () => {
  it("sends plain answers, or answers with reasons when justification is required", async () => {
    const { buildAttemptPayload } = await import("@/lib/quiz-justification");
    expect(buildAttemptPayload([1, 0], ["", ""], false, 2)).toEqual([1, 0]);
    expect(buildAttemptPayload([1, 0], ["because", ""], true, 2)).toEqual({ answers: [1, -1], justifications: ["because", ""] });
  });
});
