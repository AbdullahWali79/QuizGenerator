import { z } from "zod";
import type { Json } from "@/integrations/neon/types";

export interface ResultBreakdown {
  total: number;
  attempted: number;
  correct: number;
  wrong: number;
  unattempted: number;
  score: number;
  // Only for quizzes with marks per question or negative marking.
  marked?: Marks;
}

export interface Marks {
  score: number;
  total: number;
}

export interface SavedScore {
  score: number;
  total: number;
  marks?: number | null | undefined;
  max_marks?: number | null | undefined;
}

// The result to show and grade: the marks when the quiz had its own marking, else the correct answers.
export function finalScore(row: SavedScore): Marks {
  const marks = row.marks ?? null;
  const max = row.max_marks ?? null;
  return marks === null || max === null ? { score: row.score, total: row.total } : { score: marks, total: max };
}

export interface ClassSummary {
  average: string;
  highest: string;
}

function mean(values: ReadonlyArray<number>): number {
  return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;
}

// The class average and highest result. Students can have different totals when each gets a random set of questions.
export function classSummary(rows: ReadonlyArray<SavedScore>): ClassSummary {
  const finals = rows.map((row) => finalScore(row));
  const total = finals[0]?.total ?? 0;
  if (finals.every((item) => item.total === total)) {
    return { average: `${mean(finals.map((item) => item.score)).toFixed(1)} / ${total}`, highest: `${Math.max(0, ...finals.map((item) => item.score))} / ${total}` };
  }
  const percents = finals.map((item) => (item.total === 0 ? 0 : (item.score / item.total) * 100));
  return { average: `${mean(percents).toFixed(1)}%`, highest: `${Math.max(0, ...percents).toFixed(1)}%` };
}

// null when the text is not a valid number of marks for one question.
export function parseMarks(text: string): number | null {
  const value = Math.round(Number(text) * 100) / 100;
  return text.trim() === "" || !Number.isFinite(value) || value <= 0 || value > 100 ? null : value;
}

const answersSchema = z.array(z.number());

// Parses the saved `attempts.answers` value once, where it enters the app.
export function savedAnswers(value: Json): Array<number> {
  const parsed = answersSchema.safeParse(value);
  return parsed.success ? parsed.data : [];
}

// One calculation shared by the student result screen, the admin table and the PDF report.
// `answers` holds the saved option index per assigned question (-1 or missing = skipped); `score` is the server's count of correct answers.
export function buildBreakdown(answers: ReadonlyArray<number>, score: number, total: number): ResultBreakdown {
  const attempted = answers.slice(0, Math.max(0, total)).filter((answer) => answer >= 0).length;
  const correct = Math.max(0, Math.min(score, attempted));
  return {
    total,
    attempted,
    correct,
    wrong: attempted - correct,
    unattempted: Math.max(0, total - attempted),
    score: correct,
  };
}

// buildBreakdown for a saved attempt, with its marks when the quiz had its own marking.
export function attemptBreakdown(row: SavedScore & { answers: ReadonlyArray<number> }): ResultBreakdown {
  const breakdown = buildBreakdown(row.answers, row.score, row.total);
  return (row.marks ?? null) === null ? breakdown : { ...breakdown, marked: finalScore(row) };
}

export function shownScore(breakdown: ResultBreakdown): Marks {
  return breakdown.marked ?? { score: breakdown.score, total: breakdown.total };
}

export function formatScore(breakdown: ResultBreakdown): string {
  const { score, total } = shownScore(breakdown);
  return `${score} / ${total}`;
}
