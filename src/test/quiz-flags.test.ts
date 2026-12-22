import { describe, expect, it } from "vitest";
import { flagText, studentFlags } from "@/lib/quiz-flags";
import { createJustificationsPdf } from "@/lib/results-pdf";

const events = [
  { email: "A@x.com", event_type: "keyboard_shortcut", occurred_at: "2026-12-07T10:00:00Z", question_index: 2 },
  { email: "a@x.com", event_type: "tab_switch", occurred_at: "2026-12-07T10:05:00Z", question_index: 2 },
  { email: "a@x.com", event_type: "session_reopened", occurred_at: "2026-12-07T10:06:00Z", question_index: null },
  { email: "b@x.com", event_type: "keyboard_shortcut", occurred_at: "2026-12-07T10:00:00Z", question_index: 0 },
];

describe("question flags", () => {
  it("groups one student's violations by question and counts the ones without a question", () => {
    const flags = studentFlags(events, "a@x.com", true);
    expect(flags.unplaced).toBe(1);
    const flag = flags.byQuestion.get(2);
    expect(flag?.events).toEqual(["Restricted key used", "Tab / app switch"]);
    expect(flag === undefined ? "" : flagText(flag)).toBe("Restricted key used + Tab / app switch + Retake requested");
    expect(flags.byQuestion.has(0)).toBe(false);
  });

  it("shows the flag, even for an unanswered question, in the justifications PDF", () => {
    const flags = studentFlags(events, "a@x.com", true);
    const doc = createJustificationsPdf("Quiz", "admin@example.com", [{
      student_name: "Alpha", roll_number: "R-1", email: "a@x.com", score: 1, total: 4, answers: [0, 0, 0, 0],
      submitted_at: "2026-12-07T11:00:00Z",
      justifications: [{ question_index: 2, question: "Q three", selected_option: "A", justification: "because" }],
      question_flags: [...flags.byQuestion.values(), { question_index: 3, events: ["Restricted key used"], retake_requested: true }],
      unplaced_flags: flags.unplaced,
    }]);
    const pdf = doc.output();
    expect(pdf).toContain("Restricted key used");
    expect(pdf).toContain("Retake requested");
    expect(pdf).toContain("Flagged questions: 3, 4");
    expect(pdf).toContain("no justification saved");
  });
});
