import { useState } from "react";
import type { ReactElement } from "react";
import { toast } from "sonner";
import { z } from "zod";
import { KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { questionsSchema } from "@/lib/quiz-parse";
import { savedAnswers } from "@/lib/quiz-results";
import { downloadAnswerKeyPdf, questionStats } from "@/lib/answer-key-pdf";

const keySchema = z.object({ questions: questionsSchema, answer_key: z.array(z.number()) });
const indicesSchema = z.array(z.number().int().nonnegative());

async function buildAnswerKey(quizId: string, title: string): Promise<void> {
  const [quiz, attempts, sessions] = await Promise.all([
    supabase.from("quizzes").select("questions, answer_key").eq("id", quizId).single(),
    supabase.from("attempts").select("user_id, answers").eq("quiz_id", quizId),
    supabase.from("quiz_student_sessions").select("user_id, question_indices").eq("quiz_id", quizId),
  ]);
  if (quiz.error !== null) {
    throw new Error(quiz.error.message);
  }
  if (attempts.error !== null) {
    throw new Error(attempts.error.message);
  }
  if (sessions.error !== null) {
    throw new Error(sessions.error.message);
  }
  const key = keySchema.parse(quiz.data);
  if (key.questions.length === 0) {
    throw new Error("This quiz has no questions.");
  }
  const indicesByUser = new Map(
    sessions.data.map((row) => [row.user_id, indicesSchema.safeParse(row.question_indices).data ?? []]),
  );
  const submitted = attempts.data.map((row) => ({ user_id: row.user_id, answers: savedAnswers(row.answers) }));
  const stats = questionStats(key.answer_key, submitted, indicesByUser);
  downloadAnswerKeyPdf(title, key.questions, key.answer_key, stats, submitted.length);
}

// Teacher-only: the answer key is read from the quizzes table, which students cannot select.
export function AnswerKeyButton({ quizId, title }: { quizId: string; title: string }): ReactElement {
  const [busy, setBusy] = useState(false);
  return (
    <Button
      size="sm"
      variant="outline"
      disabled={busy}
      onClick={() => {
        setBusy(true);
        void (async (): Promise<void> => {
          try {
            await buildAnswerKey(quizId, title);
          } catch (error) {
            toast.error(error instanceof Error ? `Could not create the answer key: ${error.message}` : "Could not create the answer key.");
          } finally {
            setBusy(false);
          }
        })();
      }}
    >
      <KeyRound className="size-4" /> {busy ? "Preparing..." : "Answer key PDF"}
    </Button>
  );
}
