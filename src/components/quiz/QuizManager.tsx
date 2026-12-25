import { useMemo, useState } from "react";
import type { ReactElement } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { readSheet } from "read-excel-file/browser";
import { toast } from "sonner";
import { Copy, Play, Square, Trash2, Upload, BarChart3, CopyPlus, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { getNeon } from "@/integrations/neon/client";
import { rowsToQuiz, rowsToTrueFalseQuiz } from "@/lib/quiz-parse";
import {
  REVIEW_MODES,
  isReviewMode,
  parseMinJustificationWords,
  parseMinSubmitMinutes,
  parseQuestionSeconds,
  parseQuestionsPerStudent,
  reviewModeHint,
} from "@/lib/quiz-settings";
import type { ReviewMode } from "@/lib/quiz-settings";
import { saveQuizOptions } from "@/lib/quiz-options-api";
import type { QuizOptionsPatch } from "@/lib/quiz-options-api";
import { NO_FEATURES } from "@/lib/admin-controls";
import type { FeatureSet } from "@/lib/admin-controls";
import { copyQuiz } from "@/lib/premium";
import { PremiumTools } from "./PremiumTools";
import { ResultsPanel } from "./ResultsPanel";
import { QuestionEditor } from "./QuestionEditor";
import { DeleteQuizButton, QuizFilterBar } from "./QuizListTools";
import { AddQuizTimeButton } from "./AddQuizTime";
import { ResultReviewSwitch } from "./ResultReviewSwitch";
import { AnswerKeyButton } from "./AnswerKeyButton";
import { QuizCountdownRing } from "./QuizCountdownRing";
import { EMPTY_QUIZ_FILTER, canPermanentlyDeleteQuiz, filterQuizzes } from "@/lib/quiz-filter";
import type { QuizFilter } from "@/lib/quiz-filter";

interface QuizRow {
  id: string;
  title: string;
  status: string;
  question_count: number;
  duration_minutes: number;
  file_deleted: boolean;
  admin_email: string;
  created_at: string;
  requires_justification: boolean;
  questions_per_attempt: number | null;
  started_at: string | null;
}

function copyLink(id: string): void {
  void navigator.clipboard.writeText(`${window.location.origin}/quiz/${id}`);
  toast.success("Link copied — share it with your students");
}

export function QuizManager({
  canCreate,
  adminFilter,
  packageOpen = true,
  features = NO_FEATURES,
}: {
  canCreate: boolean;
  adminFilter: string | null;
  // False when the admin's monthly package has run out: old quizzes stay usable, new ones cannot be made.
  packageOpen?: boolean;
  // AI questions, question bank, quiz copy, marking and question analysis this admin may use.
  features?: FeatureSet;
}): ReactElement {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState("");
  const [minutes, setMinutes] = useState("20");
  const [seconds, setSeconds] = useState("0");
  const [perStudent, setPerStudent] = useState("");
  const [requiresJustification, setRequiresJustification] = useState(false);
  const [minWords, setMinWords] = useState("");
  const [minSubmit, setMinSubmit] = useState("");
  const [shuffleQuestions, setShuffleQuestions] = useState(true);
  const [shuffleOptions, setShuffleOptions] = useState(false);
  const [reviewMode, setReviewMode] = useState<ReviewMode>("manual");
  const [file, setFile] = useState<File | null>(null);
  const [kind, setKind] = useState<"mcq" | "tf">("mcq");
  const [resultsFor, setResultsFor] = useState<QuizRow | null>(null);
  const [manageFor, setManageFor] = useState<QuizRow | null>(null);
  const [filter, setFilter] = useState<QuizFilter>(EMPTY_QUIZ_FILTER);

  const retakes = useQuery({
    queryKey: ["pending-retakes", adminFilter],
    refetchInterval: 5000,
    queryFn: async () => {
      const { data, error } = await getNeon()
        .from("quiz_student_sessions")
        .select("quiz_id")
        .eq("status", "requested");
      if (error !== null) {
        throw new Error(error.message);
      }
      return data;
    },
  });

  const quizzes = useQuery({
    queryKey: ["quizzes", adminFilter],
    queryFn: async (): Promise<Array<QuizRow>> => {
      let q = getNeon()
        .from("quizzes")
        .select(
          "id, title, status, question_count, duration_minutes, file_deleted, admin_email, created_at, requires_justification, questions_per_attempt, started_at",
        )
        .order("created_at", { ascending: false });
      if (adminFilter !== null) {
        q = q.eq("admin_email", adminFilter);
      }
      const { data, error } = await q;
      if (error !== null) {
        throw new Error(error.message);
      }
      return data;
    },
  });

  const allQuizzes = quizzes.data;
  const visibleQuizzes = useMemo(
    () => filterQuizzes(allQuizzes ?? [], filter),
    [allQuizzes, filter],
  );

  const create = useMutation({
    mutationFn: async () => {
      if (file === null || title.trim() === "") {
        throw new Error("Enter a quiz title and select an Excel file");
      }
      const rows = await readSheet(file);
      const parsed = kind === "tf" ? rowsToTrueFalseQuiz(rows) : rowsToQuiz(rows);
      if (parsed.questions.length === 0) {
        throw new Error(parsed.errors[0] ?? "No questions found in the file");
      }
      const limit = parseQuestionsPerStudent(perStudent, parsed.questions.length);
      if (limit.error !== null) {
        throw new Error(limit.error);
      }
      const timer = parseQuestionSeconds(seconds);
      if (timer.error !== null || timer.value === null) {
        throw new Error(timer.error ?? "Enter the seconds per question");
      }
      const words = requiresJustification ? parseMinJustificationWords(minWords) : { value: 0, error: null };
      if (words.error !== null || words.value === null) {
        throw new Error(words.error ?? "Enter the minimum words");
      }
      const durationMinutes = Math.max(1, Math.trunc(Number(minutes)) || 20);
      const submitAfter = parseMinSubmitMinutes(minSubmit, durationMinutes);
      if (submitAfter.error !== null || submitAfter.value === null) {
        throw new Error(submitAfter.error ?? "Enter the minimum time before submit");
      }
      const { data: created, error } = await getNeon().from("quizzes").insert({
        title: title.trim(),
        questions: parsed.questions.map((q) => ({ q: q.q, options: q.options })),
        answer_key: parsed.answerKey,
        question_count: parsed.questions.length,
        duration_minutes: durationMinutes,
        question_seconds: timer.value,
        questions_per_attempt: limit.value,
        requires_justification: requiresJustification,
        shuffle_questions: shuffleQuestions,
        shuffle_options: shuffleOptions,
      }).select("id").single();
      if (error !== null) {
        throw new Error(error.message);
      }
      let optionsWarning: string | null = null;
      if (words.value > 0 || reviewMode !== "manual" || submitAfter.value > 0) {
        try {
          const patch: QuizOptionsPatch = { min_justification_words: words.value, review_mode: reviewMode };
          // Sent only when set, so a database without docs/sql/0017 still saves the other settings.
          if (submitAfter.value > 0) {
            patch.min_submit_minutes = submitAfter.value;
          }
          await saveQuizOptions(created.id, patch);
        } catch (optionsError) {
          optionsWarning = `Quiz created, but some settings were not saved (fix them in Manage questions). ${optionsError instanceof Error ? optionsError.message : ""}`;
        }
      }
      return { parsed, optionsWarning };
    },
    onSuccess: ({ parsed, optionsWarning }) => {
      toast.success(`Quiz created with ${parsed.questions.length} questions`);
      if (parsed.errors.length > 0) {
        toast.warning(`${parsed.errors.length} rows skipped: ${parsed.errors[0] ?? ""}`);
      }
      if (optionsWarning !== null) {
        toast.warning(optionsWarning);
      }
      setTitle("");
      setPerStudent("");
      setFile(null);
      void queryClient.invalidateQueries({ queryKey: ["quizzes"] });
    },
    onError: (e) => {
      toast.error(e.message);
    },
  });

  const update = useMutation({
    mutationFn: async (args: { id: string; action: "start" | "end" | "delete" }) => {
      const patch =
        args.action === "start"
          ? { status: "live", started_at: new Date().toISOString() }
          : args.action === "end"
            ? { status: "ended" }
            : { status: "ended", questions: [], answer_key: [], file_deleted: true };
      const { error } = await getNeon().from("quizzes").update(patch).eq("id", args.id);
      if (error !== null) {
        throw new Error(error.message);
      }
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["quizzes"] });
      // Starting a quiz uses one of the package's quizzes.
      void queryClient.invalidateQueries({ queryKey: ["my-package"] });
    },
    onError: (e) => {
      toast.error(e.message);
    },
  });

  const duplicate = useMutation({
    mutationFn: copyQuiz,
    onSuccess: () => {
      toast.success("Copied as a new draft");
      void queryClient.invalidateQueries({ queryKey: ["quizzes"] });
    },
    onError: (e) => {
      toast.error(e.message);
    },
  });

  const minWordsValue = parseMinJustificationWords(minWords).value ?? 0;

  return (
    <div className="space-y-6">
      {canCreate && packageOpen ? (
        <section className="rounded-xl border border-border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-display text-lg font-semibold">Create a new quiz</h2>
            <div className="flex gap-1" role="radiogroup" aria-label="Quiz type">
              <Button
                size="sm"
                role="radio"
                aria-checked={kind === "mcq"}
                variant={kind === "mcq" ? "default" : "outline"}
                onClick={() => {
                  setKind("mcq");
                }}
              >
                Multiple choice
              </Button>
              <Button
                size="sm"
                role="radio"
                aria-checked={kind === "tf"}
                variant={kind === "tf" ? "default" : "outline"}
                onClick={() => {
                  setKind("tf");
                }}
              >
                True / False
              </Button>
            </div>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            {kind === "mcq"
              ? "Excel columns: Question | Option A | Option B | Option C | Option D | Answer (A/B/C/D). "
              : "Excel columns: Question | Answer (True/False). "}
            <a
              className="text-primary underline"
              href={kind === "mcq" ? "/downloads/quiz-template.xlsx" : "/downloads/true-false-template.xlsx"}
              download={kind === "mcq" ? "quiz-template.xlsx" : "true-false-template.xlsx"}
            >
              Download sample file
            </a>
          </p>

          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-[2fr_2fr_1fr_1fr_1fr_1fr]">
            <div className="space-y-1">
              <Label htmlFor="qt" className="text-xs">Quiz title</Label>
              <Input
                id="qt"
                className="h-9"
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                }}
                placeholder="Class 9 — Science Test 1"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="qf" className="text-xs">Excel file (.xlsx)</Label>
              <Input
                id="qf"
                className="h-9"
                type="file"
                accept=".xlsx"
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                }}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="qm" className="text-xs">Duration (min)</Label>
              <Input
                id="qm"
                className="h-9"
                type="number"
                min={1}
                value={minutes}
                onChange={(e) => {
                  setMinutes(e.target.value);
                }}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="qs" className="text-xs">Seconds / question</Label>
              <Input
                id="qs"
                className="h-9"
                type="number"
                min={0}
                max={3600}
                value={seconds}
                title="0 = no per-question timer"
                onChange={(e) => {
                  setSeconds(e.target.value);
                }}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="qps" className="text-xs">Questions / student</Label>
              <Input
                id="qps"
                className="h-9"
                type="number"
                min={1}
                value={perStudent}
                placeholder="All"
                title="A random subset from the bank for each student. Blank = all questions."
                onChange={(e) => {
                  setPerStudent(e.target.value);
                }}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="qms" className="text-xs">Submit after (min)</Label>
              <Input
                id="qms"
                className="h-9"
                type="number"
                min={0}
                value={minSubmit}
                placeholder="0"
                title="Students cannot submit before this many minutes from the quiz start. 0 = any time."
                onChange={(e) => {
                  setMinSubmit(e.target.value);
                }}
              />
            </div>
          </div>
          <p className="mt-1 text-xs text-muted-foreground">
            Seconds / question: 0 = no per-question timer. Questions / student: blank = all, a number = random subset.
            Submit after: the Submit button stays locked until this many minutes after the quiz starts (0 = any time).
          </p>

          <div className="mt-3 grid gap-x-6 gap-y-3 rounded-lg border border-border p-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="create-shuffle-questions" className="text-sm">Shuffle questions</Label>
              <Switch id="create-shuffle-questions" checked={shuffleQuestions} onCheckedChange={setShuffleQuestions} />
            </div>
            <div className="flex items-center justify-between gap-3">
              <Label htmlFor="create-shuffle-options" className="text-sm">Shuffle options</Label>
              <Switch id="create-shuffle-options" checked={shuffleOptions} onCheckedChange={setShuffleOptions} />
            </div>
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-3">
                <Label htmlFor="require-justification" className="text-sm">Require justification</Label>
                <Switch
                  id="require-justification"
                  checked={requiresJustification}
                  onCheckedChange={setRequiresJustification}
                />
              </div>
              {requiresJustification ? (
                <div className="flex items-center gap-2">
                  <Label htmlFor="min-words" className="text-xs text-muted-foreground">Minimum words</Label>
                  <Input
                    id="min-words"
                    className="h-8 w-20"
                    type="number"
                    min={0}
                    max={500}
                    placeholder="0"
                    value={minWords}
                    onChange={(e) => {
                      setMinWords(e.target.value);
                    }}
                  />
                </div>
              ) : null}
            </div>
            <div className="space-y-1">
              <Label htmlFor="review-mode" className="text-sm">Students see results</Label>
              <Select
                value={reviewMode}
                onValueChange={(value) => {
                  if (isReviewMode(value)) {
                    setReviewMode(value);
                  }
                }}
              >
                <SelectTrigger id="review-mode" className="h-8">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {REVIEW_MODES.map((mode) => (
                    <SelectItem key={mode.value} value={mode.value}>
                      {mode.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <ul className="space-y-0.5 text-xs text-muted-foreground">
              <li>
                {requiresJustification
                  ? `Students explain each selected answer${minWordsValue > 0 ? ` in at least ${minWordsValue} words` : ""}. Marks still come from the selected option.`
                  : "Simple quiz: students only select an answer."}
              </li>
              <li className={reviewMode === "after_submit" ? "text-amber-700 dark:text-amber-400" : undefined}>
                {reviewModeHint(reviewMode)}
              </li>
            </ul>
            <Button
              className="shrink-0"
              disabled={create.isPending}
              onClick={() => {
                create.mutate();
              }}
            >
              <Upload className="size-4" /> {create.isPending ? "Creating..." : "Create quiz"}
            </Button>
          </div>
        </section>
      ) : null}

      {features.has("ai") || features.has("bank") ? <PremiumTools features={features} drafts={(allQuizzes ?? []).filter((q) => q.status === "draft" && !q.file_deleted)} /> : null}

      <section className="space-y-3">
        <h2 className="font-display text-xl font-semibold">Quizzes</h2>
        {allQuizzes !== undefined && allQuizzes.length > 0 ? (
          <QuizFilterBar
            filter={filter}
            onChange={setFilter}
            shown={visibleQuizzes.length}
            total={allQuizzes.length}
            showType
          />
        ) : null}
        {allQuizzes?.length === 0 ? (
          <p className="text-sm text-muted-foreground">No quizzes yet.</p>
        ) : null}
        {allQuizzes !== undefined && allQuizzes.length > 0 && visibleQuizzes.length === 0 ? (
          <p className="text-sm text-muted-foreground">No quizzes match these filters.</p>
        ) : null}
        {visibleQuizzes.map((q) => (
          <div key={q.id} className="rounded-xl border border-border bg-card p-4">
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3">
              <div className="min-w-0">
                <div className="truncate font-medium">{q.title}</div>
                <div className="text-xs text-muted-foreground">
                  {q.questions_per_attempt === null
                    ? q.question_count
                    : `${q.questions_per_attempt} of ${q.question_count}`}{" "}
                  questions · {q.duration_minutes} min ·{" "}
                  {q.requires_justification ? "With justification" : "Simple quiz"} ·{" "}
                  {new Date(q.created_at).toLocaleDateString()}
                  {adminFilter === null && !canCreate ? ` · ${q.admin_email}` : ""}
                </div>
              </div>
              <div className="flex gap-1">
                <Badge variant={q.status === "live" ? "default" : "secondary"}>
                  {q.status === "live" ? "Live" : q.status === "draft" ? "Draft" : "Ended"}
                </Badge>
                {q.file_deleted ? <Badge variant="outline">File deleted</Badge> : null}
              </div>
            </div>
            {q.status === "live" ? (
              <div className="mt-3">
                <QuizCountdownRing quizId={q.id} startedAt={q.started_at} durationMinutes={q.duration_minutes} />
              </div>
            ) : null}
            {canCreate && q.status === "ended" && !q.file_deleted ? (
              <div className="mt-3">
                <ResultReviewSwitch quizId={q.id} />
              </div>
            ) : null}
            <div className="mt-3 flex flex-wrap gap-2">
              {q.file_deleted ? null : (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    copyLink(q.id);
                  }}
                >
                  <Copy className="size-4" /> Copy link
                </Button>
              )}
              {canCreate && !q.file_deleted ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setManageFor(q);
                  }}
                >
                  <Settings2 className="size-4" /> Manage questions
                </Button>
              ) : null}
              {features.has("copy") && !q.file_deleted ? (
                <Button size="sm" variant="outline" disabled={duplicate.isPending} onClick={() => { duplicate.mutate(q.id); }}>
                  <CopyPlus className="size-4" /> Copy quiz
                </Button>
              ) : null}
              {q.file_deleted ? null : <AnswerKeyButton quizId={q.id} title={q.title} />}
              {canCreate && q.status !== "live" && !q.file_deleted ? (
                <Button
                  size="sm"
                  onClick={() => {
                    update.mutate({ id: q.id, action: "start" });
                  }}
                >
                  <Play className="size-4" /> {q.status === "ended" ? "Start again" : "Start quiz"}
                </Button>
              ) : null}
              {canCreate && q.status === "live" ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    update.mutate({ id: q.id, action: "end" });
                  }}
                >
                  <Square className="size-4" /> End quiz
                </Button>
              ) : null}
              {canCreate && q.status === "live" && !q.file_deleted ? <AddQuizTimeButton quiz={q} /> : null}
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setResultsFor(q);
                }}
              >
                <BarChart3 className="size-4" /> Results / Retakes
                {(retakes.data ?? []).some((request) => request.quiz_id === q.id) ? (
                  <Badge variant="destructive">
                    {(retakes.data ?? []).filter((request) => request.quiz_id === q.id).length}
                  </Badge>
                ) : null}
              </Button>
              {canCreate && !q.file_deleted ? (
                <Button
                  size="sm"
                  variant="ghost"
                  className="text-destructive"
                  onClick={() => {
                    if (window.confirm("Delete this quiz's questions? The results will be kept.")) {
                      update.mutate({ id: q.id, action: "delete" });
                    }
                  }}
                >
                  <Trash2 className="size-4" /> Delete file
                </Button>
              ) : null}
              {canPermanentlyDeleteQuiz(q) ? <DeleteQuizButton quiz={q} /> : null}
            </div>
          </div>
        ))}
      </section>

      <Dialog
        open={manageFor !== null}
        onOpenChange={(o) => {
          if (!o) {
            setManageFor(null);
          }
        }}
      >
        <DialogContent className="max-h-[90dvh] w-[calc(100vw-2rem)] min-w-0 max-w-2xl grid-cols-[minmax(0,1fr)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="break-words pr-6">
              {manageFor?.title ?? ""} — Manage questions
            </DialogTitle>
          </DialogHeader>
          {manageFor === null ? null : <QuestionEditor quizId={manageFor.id} features={features} />}
        </DialogContent>
      </Dialog>

      <Dialog
        open={resultsFor !== null}
        onOpenChange={(o) => {
          if (!o) {
            setResultsFor(null);
          }
        }}
      >
        <DialogContent className="max-h-[90dvh] w-[calc(100vw-2rem)] min-w-0 max-w-3xl grid-cols-[minmax(0,1fr)] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="break-words pr-6">
              {resultsFor?.title ?? ""} — Results
            </DialogTitle>
          </DialogHeader>
          {resultsFor === null ? null : (
            <ResultsPanel
              analysis={features.has("analysis")}
              quizId={resultsFor.id}
              title={resultsFor.title}
              adminEmail={resultsFor.admin_email}
            />
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
