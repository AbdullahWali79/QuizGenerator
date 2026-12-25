import { useMemo, useState } from "react";
import type { ReactElement } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { ArrowLeft, Copy } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { getNeon } from "@/integrations/neon/client";
import { EMPTY_QUIZ_FILTER, canPermanentlyDeleteQuiz, filterQuizzes } from "@/lib/quiz-filter";
import type { QuizFilter } from "@/lib/quiz-filter";
import { DeleteQuizButton, QuizFilterBar } from "./QuizListTools";
import { AddQuizTimeButton } from "./AddQuizTime";
import { ResultReviewSwitch } from "./ResultReviewSwitch";
import { QuizCountdownRing } from "./QuizCountdownRing";
import { ResultsPanel } from "./ResultsPanel";

interface QuizSummary {
  id: string;
  title: string;
  status: string;
  question_count: number;
  questions_per_attempt: number | null;
  duration_minutes: number;
  created_at: string;
  file_deleted: boolean;
  admin_email: string;
  requires_justification: boolean;
  started_at: string | null;
  attempts: number;
}

const QUIZ_COLUMNS =
  "id, title, status, question_count, questions_per_attempt, duration_minutes, created_at, file_deleted, admin_email, requires_justification, started_at";

function statusLabel(status: string): string {
  if (status === "live") {
    return "Live";
  }
  return status === "draft" ? "Draft" : "Ended";
}

function questionLabel(quiz: QuizSummary): string {
  return quiz.questions_per_attempt === null
    ? String(quiz.question_count)
    : `${quiz.questions_per_attempt} of ${quiz.question_count}`;
}

function StatusBadges({ quiz }: { quiz: QuizSummary }): ReactElement {
  return (
    <div className="flex flex-wrap gap-1">
      <Badge variant={quiz.status === "live" ? "default" : "secondary"}>
        {statusLabel(quiz.status)}
      </Badge>
      {quiz.file_deleted ? <Badge variant="outline">File deleted</Badge> : null}
    </div>
  );
}

async function loadQuizzes(
  adminEmail: string | null,
  quizId: string | null,
): Promise<Array<QuizSummary>> {
  let query = getNeon()
    .from("quizzes")
    .select(QUIZ_COLUMNS)
    .order("created_at", { ascending: false });
  if (adminEmail !== null) {
    query = query.eq("admin_email", adminEmail);
  }
  if (quizId !== null) {
    query = query.eq("id", quizId);
  }
  const { data, error } = await query;
  if (error !== null) {
    throw new Error(error.message);
  }
  if (data.length === 0) {
    return [];
  }
  const { data: attempts, error: attemptsError } = await getNeon()
    .from("attempts")
    .select("quiz_id")
    .in(
      "quiz_id",
      data.map((quiz) => quiz.id),
    );
  if (attemptsError !== null) {
    throw new Error(attemptsError.message);
  }
  const counts = new Map<string, number>();
  for (const attempt of attempts) {
    counts.set(attempt.quiz_id, (counts.get(attempt.quiz_id) ?? 0) + 1);
  }
  return data.map((quiz) => ({
    id: quiz.id,
    title: quiz.title,
    status: quiz.status,
    question_count: quiz.question_count,
    questions_per_attempt: quiz.questions_per_attempt,
    duration_minutes: quiz.duration_minutes,
    created_at: quiz.created_at,
    file_deleted: quiz.file_deleted,
    admin_email: quiz.admin_email,
    requires_justification: quiz.requires_justification,
    started_at: quiz.started_at,
    attempts: counts.get(quiz.id) ?? 0,
  }));
}

// Read-only quiz list for the super admin; every row opens the quiz detail view.
export function SuperQuizTable({
  adminEmail,
  onOpen,
}: {
  adminEmail: string | null;
  onOpen: (quizId: string) => void;
}): ReactElement {
  const quizzes = useQuery({
    queryKey: ["super-quizzes", adminEmail],
    queryFn: () => loadQuizzes(adminEmail, null),
  });
  const [filter, setFilter] = useState<QuizFilter>(EMPTY_QUIZ_FILTER);
  const allRows = quizzes.data;
  const rows = useMemo(() => filterQuizzes(allRows ?? [], filter), [allRows, filter]);
  const total = allRows?.length ?? 0;
  const columns = adminEmail === null ? 8 : 7;
  return (
    <div className="space-y-3">
      {total > 0 ? (
        <QuizFilterBar
          filter={filter}
          onChange={setFilter}
          shown={rows.length}
          total={total}
          showType
        />
      ) : null}
      <div className="overflow-auto rounded-xl border border-border bg-card">
        <table className="w-full min-w-[760px] text-sm">
          <thead className="bg-muted text-left">
            <tr>
              <th className="p-3">Quiz</th>
              {adminEmail === null ? <th className="p-3">Admin</th> : null}
              <th className="p-3">Status</th>
              <th className="p-3">Questions</th>
              <th className="p-3">Duration</th>
              <th className="p-3">Created</th>
              <th className="p-3">Attempts</th>
              <th className="p-3" aria-label="Open" />
            </tr>
          </thead>
          <tbody>
            {quizzes.isPending ? (
              <tr>
                <td className="p-3 text-muted-foreground" colSpan={columns}>
                  Loading...
                </td>
              </tr>
            ) : null}
            {quizzes.isError ? (
              <tr>
                <td className="p-3 text-destructive" colSpan={columns}>
                  Could not load quizzes.
                </td>
              </tr>
            ) : null}
            {quizzes.isSuccess && rows.length === 0 ? (
              <tr>
                <td className="p-3 text-muted-foreground" colSpan={columns}>
                  {total === 0 ? "No quizzes yet." : "No quizzes match these filters."}
                </td>
              </tr>
            ) : null}
            {rows.map((quiz) => (
              <tr key={quiz.id} className="border-t border-border hover:bg-muted/50">
                <td className="p-3">
                  <button
                    type="button"
                    className="text-left font-medium text-primary underline-offset-2 hover:underline"
                    onClick={() => {
                      onOpen(quiz.id);
                    }}
                  >
                    {quiz.title}
                  </button>
                </td>
                {adminEmail === null ? (
                  <td className="p-3 text-xs text-muted-foreground">{quiz.admin_email}</td>
                ) : null}
                <td className="p-3">
                  <StatusBadges quiz={quiz} />
                </td>
                <td className="p-3">{questionLabel(quiz)}</td>
                <td className="p-3">{quiz.duration_minutes} min</td>
                <td className="p-3 whitespace-nowrap">
                  {new Date(quiz.created_at).toLocaleDateString()}
                </td>
                <td className="p-3">{quiz.attempts}</td>
                <td className="p-3 text-right">
                  <div className="flex justify-end gap-1">
                    {canPermanentlyDeleteQuiz(quiz) ? <DeleteQuizButton quiz={quiz} /> : null}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => {
                        onOpen(quiz.id);
                      }}
                    >
                      Open
                    </Button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

// One quiz for the super admin: summary, attempts, focus reports and retake requests.
export function SuperQuizDetail({
  quizId,
  backLabel,
  onBack,
}: {
  quizId: string;
  backLabel: string;
  onBack: () => void;
}): ReactElement {
  const quiz = useQuery({
    queryKey: ["super-quiz", quizId],
    refetchInterval: 5000,
    queryFn: async () => {
      const rows = await loadQuizzes(null, quizId);
      return rows[0] ?? null;
    },
  });
  const data = quiz.data;
  return (
    <div className="space-y-4">
      <Button size="sm" variant="ghost" onClick={onBack}>
        <ArrowLeft className="size-4" /> {backLabel}
      </Button>
      {quiz.isPending ? <p className="text-muted-foreground">Loading quiz...</p> : null}
      {quiz.isError ? <p className="text-destructive">Could not load this quiz.</p> : null}
      {data === null ? <p className="text-muted-foreground">This quiz no longer exists.</p> : null}
      {data === undefined || data === null ? null : (
        <>
          <section className="rounded-xl border border-border bg-card p-5">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
              <div className="min-w-0">
                <h2 className="break-words font-display text-xl font-semibold">{data.title}</h2>
                <p className="break-all text-sm text-muted-foreground">{data.admin_email}</p>
              </div>
              <StatusBadges quiz={data} />
            </div>
            <p className="mt-2 text-sm text-muted-foreground">
              {questionLabel(data)} questions · {data.duration_minutes} min · Created{" "}
              {new Date(data.created_at).toLocaleString()} · {data.attempts} attempts
            </p>
            {data.file_deleted ? null : (
              <Button
                className="mt-3"
                size="sm"
                variant="outline"
                onClick={() => {
                  void navigator.clipboard.writeText(`${window.location.origin}/quiz/${data.id}`);
                  toast.success("Link copied");
                }}
              >
                <Copy className="size-4" /> Copy link
              </Button>
            )}
            {data.status === "live" ? (
              <div className="mt-3">
                <QuizCountdownRing quizId={data.id} startedAt={data.started_at} durationMinutes={data.duration_minutes} />
              </div>
            ) : null}
            {data.status === "live" && !data.file_deleted ? (
              <div className="mt-3">
                <AddQuizTimeButton quiz={data} />
              </div>
            ) : null}
            {data.status === "ended" && !data.file_deleted ? (
              <div className="mt-3">
                <ResultReviewSwitch quizId={data.id} />
              </div>
            ) : null}
            {canPermanentlyDeleteQuiz(data) ? (
              <div className="mt-3">
                <DeleteQuizButton quiz={data} onDeleted={onBack} />
              </div>
            ) : null}
          </section>
          <section className="rounded-xl border border-border bg-card p-5">
            <ResultsPanel analysis quizId={data.id} title={data.title} adminEmail={data.admin_email} />
          </section>
        </>
      )}
    </div>
  );
}
