import { describe, expect, it } from "vitest";
import { createResultsPdf } from "@/lib/results-pdf";

describe("complete quiz PDF", () => {
  it("keeps student reasons and question snapshots in the complete report", async () => {
    const doc = await createResultsPdf("Reason quiz", "admin@example.com", [{ student_name: "Student One", roll_number: "R-42", email: "one@example.com", score: 1, total: 1, answers: [0], submitted_at: "2026-12-07T11:00:00Z", justifications: [{ question_index: 0, question: "Why is ice floating?", selected_option: "Lower density", justification: "Ice is less dense than water." }] }]);
    expect(doc.output()).toContain("Student justifications");
    expect(doc.output()).toContain("Why is ice floating?");
    expect(doc.output()).toContain("Ice is less dense than water.");
    expect(doc.getNumberOfPages()).toBe(3);
  });
  it("includes focus violations with quiz title even without submitted results", async () => {
    const doc = await createResultsPdf("Science quiz", "admin@example.com", [], [{ student_name: "Abdullah", roll_number: "1232", email: "student@example.com", event_type: "keyboard_shortcut", occurred_at: "2026-12-03T11:31:17Z" }]);
    const pdf = doc.output();
    expect(pdf).toContain("Quiz Result: Science quiz");
    expect(pdf).toContain("Abdullah");
    expect(pdf).toContain("1232");
    expect(pdf).toContain("Restricted keyboard shortcut");
    expect(doc.getNumberOfPages()).toBe(2);
  });
  it("includes all student scores alongside the detailed focus report", async () => {
    const doc = await createResultsPdf("Math quiz", "admin@example.com", [{ student_name: "Student One", roll_number: "R-42", email: "one@example.com", score: 8, total: 10, answers: [0, 1, 2, 0, 1, 2, 0, 1, 3, 1], submitted_at: "2026-12-03T11:00:00Z", focus_violations: 2 }]);
    expect(doc.output()).toContain("Student One");
    expect(doc.output()).toContain("8 / 10");
    expect(doc.output()).toContain("R-42");
  });
  it("shows the attempted, correct, wrong and skipped breakdown for early submissions", async () => {
    const doc = await createResultsPdf("Early quiz", "admin@example.com", [{ student_name: "Early Student", roll_number: "R-7", email: "early@example.com", score: 3, total: 10, answers: [0, 1, 2, 0, 1, 2, -1, -1, -1, -1], submitted_at: "2026-12-03T11:00:00Z" }]);
    const pdf = doc.output();
    expect(pdf).toContain("Total questions: 10");
    expect(pdf).toContain("Attempted");
    expect(pdf).toContain("Skipped");
    expect(pdf).toContain("3 / 10");
    expect(doc.getNumberOfPages()).toBe(2);
  });
  it("lists disabled students with their reason and no marks", async () => {
    const doc = await createResultsPdf("Disabled quiz", "admin@example.com", [], [], [
      { student_name: "Home Student", roll_number: "R-9", email: "home@example.com", reason: "absent", disabled_at: "2026-12-18T10:00:00Z", submitted: true },
      { student_name: "Copy Student", roll_number: "R-10", email: "copy@example.com", reason: "cheating", disabled_at: null, submitted: false },
    ]);
    const pdf = doc.output();
    expect(pdf).toContain("Disabled students");
    expect(pdf).toContain("Absent");
    expect(pdf).toContain("Cheating");
    expect(pdf).toContain("Home Student");
  });
});
