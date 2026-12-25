import type { ReactElement } from "react";
import { useQuery } from "@tanstack/react-query";
import { z } from "zod";
import { getNeon } from "@/integrations/neon/client";
import type { SubmittedAnswers } from "@/lib/answer-key-pdf";
import { analyseQuestions } from "@/lib/question-analysis";
import type { QuestionLevel } from "@/lib/question-analysis";
import { questionsSchema } from "@/lib/quiz-parse";
import { reviewOptionText } from "@/lib/result-review";

const keySchema = z.object({ questions: questionsSchema, answer_key: z.array(z.number()) });
const indicesSchema = z.array(z.number().int().nonnegative());

const LEVELS: Record<QuestionLevel, { label: string; style: string }> = {
  easy: { label: "Easy", style: "text-green-700 dark:text-green-400" },
  medium: { label: "Medium", style: "text-muted-foreground" },
  hard: { label: "Hard", style: "text-destructive" },
};

export function QuestionAnalysis({ quizId, attempts }: { quizId: string; attempts: ReadonlyArray<SubmittedAnswers> }): ReactElement | null {
  // Fetched again when another student submits, because their question set is new.
  const quiz = useQuery({
    queryKey: ["question-analysis", quizId, attempts.length],
    enabled: attempts.length > 0,
    queryFn: async () => {
      const [key, sessions] = await Promise.all([
        getNeon().from("quizzes").select("questions, answer_key").eq("id", quizId).single(),
        getNeon().from("quiz_student_sessions").select("user_id, question_indices").eq("quiz_id", quizId),
      ]);
      const error = key.error ?? sessions.error;
      if (error !== null) {
        throw new Error(error.message);
      }
      return {
        ...keySchema.parse(key.data),
        indices: new Map((sessions.data ?? []).map((row) => [row.user_id, indicesSchema.safeParse(row.question_indices).data ?? []])),
      };
    },
  });
  if (attempts.length === 0) {
    return null;
  }
  const data = quiz.data;
  const reports = data === undefined ? [] : analyseQuestions(data.answer_key, attempts, data.indices);
  const worst = reports[0];
  return (
    <section className="space-y-3 border-t border-border pt-4" aria-label="Question analysis">
      <h3 className="font-display text-xl font-semibold">Question analysis</h3>
      {quiz.error === null ? null : <p className="text-sm text-destructive">Could not load the questions: {quiz.error.message}</p>}
      {data !== undefined && data.questions.length === 0 ? <p className="text-sm text-muted-foreground">Not available: this quiz&apos;s questions were deleted.</p> : null}
      {data === undefined || worst === undefined ? null : (
        <>
          <p className="text-sm text-muted-foreground">
            {worst.wrong > 0 ? `Question ${worst.index + 1} was answered wrongly most often (${worst.wrong} of ${worst.asked} students). ` : "No question was answered wrongly. "}
            {reports.filter((report) => report.level === "hard").length} hard (under 40% correct), {reports.filter((report) => report.level === "easy").length} easy (80% or more correct).
          </p>
          <div className="max-h-96 overflow-auto rounded-md border border-border">
            <table className="w-full min-w-[640px] text-sm">
              <thead className="sticky top-0 bg-muted text-left">
                <tr>
                  <th className="p-2">Question</th>
                  <th className="p-2">Correct</th>
                  <th className="p-2">Wrong</th>
                  <th className="p-2">Skipped</th>
                  <th className="p-2">Level</th>
                  <th className="p-2">Most chosen wrong answer</th>
                </tr>
              </thead>
              <tbody>
                {reports.map((report) => {
                  const question = data.questions[report.index];
                  return (
                    <tr key={report.index} className="border-t border-border align-top">
                      <td dir="auto" className="max-w-72 break-words p-2">{report.index + 1}. {question?.q ?? ""}</td>
                      <td className="p-2 whitespace-nowrap">{report.correct} ({report.correctPercent}%)</td>
                      <td className="p-2">{report.wrong}</td>
                      <td className="p-2">{report.skipped}</td>
                      <td className={`p-2 font-medium ${LEVELS[report.level].style}`}>{LEVELS[report.level].label}</td>
                      <td dir="auto" className="max-w-56 break-words p-2">
                        {report.topWrong === null ? "None" : `${reviewOptionText(question?.options ?? [], report.topWrong.option)} (${report.topWrong.count})`}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
