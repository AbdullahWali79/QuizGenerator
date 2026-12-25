import { describe, expect, it } from "vitest";
import { aiRequestSchema, buildAiPrompt, parseAiReply } from "@/lib/ai-questions";
import { passesCertificate } from "@/lib/certificate";
import { analyseQuestions } from "@/lib/question-analysis";
import { attemptBreakdown, classSummary, finalScore, formatScore, parseMarks } from "@/lib/quiz-results";
import { questionsSchema } from "@/lib/quiz-parse";

describe("AI questions", () => {
  const good = { question: "2 + 2?", options: ["4", "3", "5", "6"], answer: 0 };

  it("keeps the right answer when options are shuffled", () => {
    for (const random of [0, 0.3, 0.6, 0.99]) {
      const [item] = parseAiReply(JSON.stringify({ questions: [good] }), 5, () => random);
      expect(item?.question.options[item.answer]).toBe("4");
      expect(item?.question.options.toSorted()).toEqual(["3", "4", "5", "6"]);
    }
  });

  it("drops broken and repeated questions and respects the limit", () => {
    const reply = { questions: [good, good, { ...good, question: "bad answer", answer: 9 }, { ...good, question: "same", options: ["a", "A"] }, "x", { ...good, question: "second" }, { ...good, question: "third" }] };
    expect(parseAiReply(`\`\`\`json\n${JSON.stringify(reply)}\n\`\`\``, 2).map((item) => item.question.q)).toEqual(["2 + 2?", "second"]);
    expect(parseAiReply("sorry, no", 5)).toEqual([]);
    expect(parseAiReply("{broken}", 5)).toEqual([]);
  });

  it("needs a topic or notes, and puts notes in the prompt", () => {
    const base = { token: "t", topic: " ", notes: "", count: 5, difficulty: "easy", language: "Urdu" };
    expect(aiRequestSchema.safeParse(base).success).toBe(false);
    expect(aiRequestSchema.safeParse({ ...base, topic: "Cells", count: 31 }).success).toBe(false);
    expect(buildAiPrompt(aiRequestSchema.parse({ ...base, notes: "Cells divide." })).user).toContain("Cells divide.");
  });
});

describe("marks", () => {
  it("shows marks only when the quiz had its own marking", () => {
    const plain = { score: 1, total: 3, answers: [0, 1, -1] };
    expect(formatScore(attemptBreakdown(plain))).toBe("1 / 3");
    const marked = attemptBreakdown({ ...plain, marks: 1.75, max_marks: 3.5 });
    expect(formatScore(marked)).toBe("1.75 / 3.5");
    expect([marked.correct, marked.wrong, marked.unattempted]).toEqual([1, 1, 1]);
    expect(finalScore({ score: 0, total: 3, marks: 0, max_marks: 3.5 })).toEqual({ score: 0, total: 3.5 });
  });

  it("summarises in percent when students have different totals", () => {
    expect(classSummary([])).toEqual({ average: "0.0 / 0", highest: "0 / 0" });
    expect(classSummary([{ score: 1, total: 4 }, { score: 4, total: 4 }])).toEqual({ average: "2.5 / 4", highest: "4 / 4" });
    expect(classSummary([{ score: 1, total: 2, marks: 2, max_marks: 4 }, { score: 2, total: 2, marks: 5, max_marks: 5 }])).toEqual({ average: "75.0%", highest: "100.0%" });
  });

  it("parses marks and keeps them in the questions", () => {
    expect(["2", "0.5", "0", "", "101", "x"].map((text) => parseMarks(text))).toEqual([2, 0.5, null, null, null, null]);
    expect(questionsSchema.parse([{ q: "a", options: ["x"], marks: 2 }])[0]?.marks).toBe(2);
  });

  it("passes a certificate exactly at the pass mark", () => {
    expect([passesCertificate(1.75, 3.5, 50), passesCertificate(1.7, 3.5, 50), passesCertificate(3, 3, null), passesCertificate(0, 0, 1)]).toEqual([true, false, false, false]);
  });
});

describe("question analysis", () => {
  it("maps random question sets back and puts the most missed question first", () => {
    const reports = analyseQuestions([0, 1, 0], [
      { user_id: "a", answers: [0, 2] },
      { user_id: "b", answers: [2, 0] },
      { user_id: "c", answers: [-1, 0] },
    ], new Map([["a", [0, 1]], ["b", [1, 0]], ["c", [1, 0]]]));
    expect(reports.map((report) => report.index)).toEqual([1, 0]);
    expect(reports[0]).toMatchObject({ asked: 3, correct: 0, wrong: 2, skipped: 1, level: "hard", topWrong: { option: 2, count: 2 } });
    expect(reports[1]).toMatchObject({ asked: 3, correctPercent: 100, level: "easy", topWrong: null });
  });
});
