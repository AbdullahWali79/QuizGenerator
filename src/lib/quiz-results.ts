import { z } from "zod";
import type { Json } from "@/integrations/supabase/types";

export interface ResultBreakdown {
  total: number;
  attempted: number;
  correct: number;
  wrong: number;
  unattempted: number;
  score: number;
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

export function formatScore(breakdown: ResultBreakdown): string {
  return `${breakdown.score} / ${breakdown.total}`;
}
