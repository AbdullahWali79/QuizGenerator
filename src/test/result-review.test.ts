import { describe, expect, it } from "vitest";
import { createReviewPdf, resultReviewSchema, reviewOutcome, reviewUnavailableText } from "@/lib/result-review";
import type { AvailableReview } from "@/lib/result-review";

const review: AvailableReview = {
  available: true,
  title: "Physics quiz",
  student_name: "Student One",
  roll_number: "R-42",
  score: 1,
  total: 3,
  submitted_at: "2026-12-14T10:00:00Z",
  items: [
    { question: "Why does ice float?", options: ["Lower density", "Higher density"], has_image: false, selected: 0, correct: 0 },
    { question: "Boiling point of water?", options: ["90 C", "100 C"], has_image: true, selected: 0, correct: 1 },
    { question: "Speed of light?", options: ["3e8 m/s", "3e5 m/s"], selected: -1, correct: 0 },
  ],
};

describe("student answer review", () => {
  it("marks each answer as correct, wrong or skipped", () => {
    expect(reviewOutcome(0, 0)).toBe("correct");
    expect(reviewOutcome(0, 1)).toBe("wrong");
    expect(reviewOutcome(-1, 0)).toBe("skipped");
  });

  it("parses an available review and every closed reason from the server", () => {
    expect(resultReviewSchema.parse(review).available).toBe(true);
    for (const reason of ["not_submitted", "file_deleted", "quiz_not_ended", "review_off"] as const) {
      const closed = resultReviewSchema.parse({ available: false, reason });
      expect(closed.available).toBe(false);
      expect(reviewUnavailableText({ available: false, reason }).length).toBeGreaterThan(0);
    }
  });

  it("rejects a review without the student's details", () => {
    expect(resultReviewSchema.safeParse({ available: true, items: [] }).success).toBe(false);
  });

  it("puts the student's answer next to the correct answer in the PDF", () => {
    const pdf = createReviewPdf(review).output();
    expect(pdf).toContain("Answer review: Physics quiz");
    expect(pdf).toContain("Student One");
    expect(pdf).toContain("R-42");
    expect(pdf).toContain("Boiling point of water?");
    expect(pdf).toContain("A. 90 C");
    expect(pdf).toContain("B. 100 C");
    expect(pdf).toContain("Wrong");
    expect(pdf).toContain("Not answered");
    expect(pdf).toContain("This question has an image.");
  });
});
