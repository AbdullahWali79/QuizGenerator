import { describe, expect, it } from "vitest";
import { createJustificationsPdf } from "@/lib/results-pdf";
import type { ResultRow } from "@/lib/results-pdf";

function student(name: string, roll: string, justifications: NonNullable<ResultRow["justifications"]>): ResultRow {
  return { student_name: name, roll_number: roll, email: `${roll.toLowerCase()}@example.com`, score: 1, total: 2, answers: [0, 1], submitted_at: "2026-12-07T11:00:00Z", justifications };
}

describe("student-wise justifications PDF", () => {
  it("lists each student's details with question, selected option and reason", () => {
    const doc = createJustificationsPdf("Reason quiz", "admin@example.com", [
      student("Student One", "R-42", [{ question_index: 1, question: "Why is ice floating?", selected_option: "Lower density", justification: "Ice is less dense than water." }]),
    ]);
    const pdf = doc.output();
    expect(pdf).toContain("Student justifications: Reason quiz");
    expect(pdf).toContain("Student One");
    expect(pdf).toContain("R-42");
    expect(pdf).toContain("r-42@example.com");
    expect(pdf).toContain("1 / 2");
    expect(pdf).toContain("Why is ice floating?");
    expect(pdf).toContain("Lower density");
    expect(pdf).toContain("Ice is less dense than water.");
    expect(doc.getNumberOfPages()).toBe(1);
  });

  it("starts every student on a new page and skips students without reasons", () => {
    const doc = createJustificationsPdf("Quiz", "admin@example.com", [
      student("Alpha", "R-2", [{ question_index: 0, question: "Q A", selected_option: "A", justification: "reason a" }]),
      student("Silent", "R-3", []),
      student("Beta", "R-1", [{ question_index: 0, question: "Q B", selected_option: "B", justification: "reason b" }]),
    ]);
    const pdf = doc.output();
    expect(pdf).not.toContain("Silent");
    expect(pdf).toContain("Students with justifications: 2");
    expect(pdf.indexOf("Beta")).toBeLessThan(pdf.indexOf("Alpha"));
    expect(doc.getNumberOfPages()).toBe(2);
  });

  it("wraps long reasons across pages", () => {
    const long = "This is a very long justification sentence. ".repeat(60);
    const responses = Array.from({ length: 8 }, (_, i) => ({ question_index: i, question: `Question ${i + 1}`, selected_option: "Option", justification: long }));
    const doc = createJustificationsPdf("Long quiz", "admin@example.com", [student("Writer", "R-9", responses)]);
    expect(doc.getNumberOfPages()).toBeGreaterThan(1);
    expect(doc.output()).toContain("Page 2 of");
  });
});
