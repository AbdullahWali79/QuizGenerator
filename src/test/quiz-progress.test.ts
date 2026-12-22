import { beforeEach, describe, expect, it } from "vitest";
import { clearQuizProgress, loadQuizProgress, progressKey, saveQuizProgress } from "@/lib/quiz-progress";
import type { QuizQuestion } from "@/lib/quiz-parse";

const questions: Array<QuizQuestion> = [
  { q: "Capital of France?", options: ["Paris", "Rome", "Madrid"] },
  { q: "2 + 2?", options: ["3", "4"] },
  { q: "Water formula?", options: ["H2O", "CO2", "O2", "NaCl"] },
];

const progress = {
  current: 1,
  answers: [0, 1, -1],
  justifications: ["Paris is the capital.", "Basic math.", ""],
  order: [2, 0, 1],
  optionOrders: [[1, 0, 2], [0, 1], [3, 2, 1, 0]],
};

describe("quiz progress auto-save", () => {
  const key = progressKey("quiz-1", "Student@Example.com");

  beforeEach(() => { localStorage.clear(); });

  it("restores answers, reasons, question position and shuffle order", () => {
    saveQuizProgress(key, questions, progress);
    expect(loadQuizProgress(key, questions)).toEqual(progress);
  });

  it("scopes progress by quiz and by student email", () => {
    expect(progressKey("quiz-1", "A@x.com")).toBe(progressKey("quiz-1", "a@x.com"));
    expect(progressKey("quiz-1", "a@x.com")).not.toBe(progressKey("quiz-2", "a@x.com"));
    expect(progressKey("quiz-1", "a@x.com")).not.toBe(progressKey("quiz-1", "b@x.com"));
  });

  it("returns null when nothing was saved", () => {
    expect(loadQuizProgress(key, questions)).toBeNull();
  });

  it("does not restore onto a different question set", () => {
    saveQuizProgress(key, questions, progress);
    const changed = questions.map((item, index) => (index === 1 ? { ...item, q: "3 + 3?" } : item));
    expect(loadQuizProgress(key, changed)).toBeNull();
    expect(loadQuizProgress(key, questions.slice(0, 2))).toBeNull();
  });

  it("ignores corrupt or tampered data instead of crashing", () => {
    localStorage.setItem(key, "not json");
    expect(loadQuizProgress(key, questions)).toBeNull();
    localStorage.setItem(key, JSON.stringify({ version: 1 }));
    expect(loadQuizProgress(key, questions)).toBeNull();
    saveQuizProgress(key, questions, { ...progress, order: [0, 0, 1] });
    expect(loadQuizProgress(key, questions)).toBeNull();
    saveQuizProgress(key, questions, { ...progress, current: 3 });
    expect(loadQuizProgress(key, questions)).toBeNull();
    saveQuizProgress(key, questions, { ...progress, answers: [5, 0, 0] });
    expect(loadQuizProgress(key, questions)).toBeNull();
    saveQuizProgress(key, questions, { ...progress, optionOrders: [[0, 1], [0, 1], [0, 1, 2, 3]] });
    expect(loadQuizProgress(key, questions)).toBeNull();
  });

  it("clears saved progress", () => {
    saveQuizProgress(key, questions, progress);
    clearQuizProgress(key);
    expect(loadQuizProgress(key, questions)).toBeNull();
  });
});
