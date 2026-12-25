import type { ReactElement } from "react";
import { ChevronLeft, ChevronRight, Clock, Lock, Send } from "lucide-react";
import { SubmitConfirmDialog } from "@/components/quiz/SubmitConfirmDialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { countWords, hasJustification, prepareQuizAnswers } from "@/lib/quiz-justification";
import { formatCountdown } from "@/lib/quiz-deadline";

export interface RunnerQuestion {
  q: string;
  options: ReadonlyArray<string>;
  marks?: number | undefined;
}

export interface QuizQuestionRunnerProps {
  title: string;
  questions: ReadonlyArray<RunnerQuestion>;
  order: ReadonlyArray<number>;
  optionOrders: ReadonlyArray<ReadonlyArray<number>>;
  current: number;
  answers: ReadonlyArray<number>;
  justifications: ReadonlyArray<string>;
  remainingMs: number;
  questionSeconds: number;
  questionRemainingMs: number;
  expiredQuestions?: ReadonlyArray<boolean>;
  requiresJustification: boolean;
  // 0 = any non-empty reason counts.
  minJustificationWords?: number;
  submitting: boolean;
  // Milliseconds until the admin's minimum time before submit is reached; 0 = submit allowed.
  submitLockedMs?: number;
  allQuestionsExpired?: boolean;
  confirmOpen: boolean;
  onSelectAnswer: (questionIndex: number, optionIndex: number) => void;
  onChangeJustification: (questionIndex: number, value: string) => void;
  onPrevious: () => void;
  onNext: () => void;
  onJumpTo: (position: number) => void;
  onOpenSubmitConfirm: () => void;
  onCloseSubmitConfirm: () => void;
  onConfirmSubmit: () => void;
}

type CellState = "answered" | "needs_reason" | "missing";

function questionCellState(
  selectedOption: number,
  reason: string | undefined,
  requiresJustification: boolean,
  minWords: number,
): CellState {
  if (selectedOption < 0) {
    return "missing";
  }
  if (requiresJustification && !hasJustification(reason, minWords)) {
    return "needs_reason";
  }
  return "answered";
}

export function QuizQuestionRunner({
  title,
  questions,
  order,
  optionOrders,
  current,
  answers,
  justifications,
  remainingMs,
  questionSeconds,
  questionRemainingMs,
  expiredQuestions = [],
  requiresJustification,
  minJustificationWords = 0,
  submitting,
  submitLockedMs = 0,
  allQuestionsExpired = false,
  confirmOpen,
  onSelectAnswer,
  onChangeJustification,
  onPrevious,
  onNext,
  onJumpTo,
  onOpenSubmitConfirm,
  onCloseSubmitConfirm,
  onConfirmSubmit,
}: QuizQuestionRunnerProps): ReactElement {
  const mins = Math.floor(remainingMs / 60_000);
  const secs = Math.floor((remainingMs % 60_000) / 1000);
  const pos = Math.min(Math.max(0, current), Math.max(0, questions.length - 1));
  const qi = order[pos] ?? pos;
  const item = questions[qi];
  if (item === undefined) {
    return <p className="text-muted-foreground">Loading...</p>;
  }
  const hasQuestionTimer = questionSeconds > 0;
  const questionExpired = hasQuestionTimer && (questionRemainingMs <= 0 || expiredQuestions[qi] === true);
  const isFirst = pos === 0;
  const isLast = pos === questions.length - 1;
  const shownOptions = (optionOrders[qi] ?? item.options.map((_, i) => i)).map((oi) => ({
    oi,
    opt: item.options[oi] ?? "",
  }));
  const qSecs = Math.ceil(Math.max(0, questionRemainingMs) / 1000);
  const finalAnswers = prepareQuizAnswers(
    Array.from(answers),
    Array.from(justifications),
    requiresJustification,
    questions.length,
    minJustificationWords,
  );
  const selectedAnswer = answers[qi] ?? -1;
  const currentReason = justifications[qi] ?? "";

  const cells = questions.map((_, position) => {
    const mappedQi = order[position] ?? position;
    const state = questionCellState(answers[mappedQi] ?? -1, justifications[mappedQi], requiresJustification, minJustificationWords);
    const expired = hasQuestionTimer && (
      position === pos ? questionExpired : expiredQuestions[mappedQi] === true
    );
    return { position, state, expired };
  });
  const answeredCount = cells.filter((cell) => cell.state === "answered").length;
  const needsReasonCount = cells.filter((cell) => cell.state === "needs_reason").length;
  const missingCount = cells.filter((cell) => cell.state === "missing").length;
  const nextMissing = cells.find((cell) => cell.position !== pos && cell.state !== "answered" && !cell.expired);
  const editableMissingPositions = cells.filter((cell) => cell.state === "needs_reason" && !cell.expired).map((cell) => cell.position);
  const expiredMissingCount = cells.filter((cell) => cell.state === "needs_reason" && cell.expired).length;
  const firstEditableMissing = editableMissingPositions[0];

  return (
    <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_16rem] lg:items-start lg:gap-6">
      <div className="flex min-h-[calc(100dvh-7rem)] flex-col justify-between gap-5">
      <div className="sticky top-0 z-10 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-border bg-card p-3 shadow-xs">
        <div className="min-w-0 truncate font-medium">{title}</div>
        <div data-testid="total-timer" className="flex items-center gap-2 font-mono text-sm text-muted-foreground">
          <Clock className="size-4" /> {mins}:{String(secs).padStart(2, "0")}
        </div>
      </div>

      <div className="my-auto space-y-4">
        <fieldset key={qi} className="rounded-xl border border-border bg-card p-5 shadow-xs">
          <div className="mb-3 grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
            <span className="text-sm text-muted-foreground">Question {pos + 1} of {questions.length}
              {questions.some((entry) => entry.marks !== undefined) ? ` · ${item.marks ?? 1} ${(item.marks ?? 1) === 1 ? "mark" : "marks"}` : ""}
            </span>
            {hasQuestionTimer ? (
              <span
                data-testid="question-timer"
                className={`font-mono text-2xl font-semibold ${
                  questionExpired || qSecs <= 10 ? "text-destructive" : "text-primary"
                }`}
              >
                {questionExpired ? "0s" : `${qSecs}s`}
              </span>
            ) : (
              <span className="text-xs text-muted-foreground">No per-question time limit</span>
            )}
          </div>
          {questionExpired ? (
            <p className="mb-3 flex items-center gap-2 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">
              <Lock className="size-3.5 shrink-0" /> Time for this question has expired. Answer editing is locked.
            </p>
          ) : null}
          <legend className="sr-only">Question {pos + 1}</legend>
          <p className="text-base font-medium">{item.q}</p>
          <div className="mt-4 grid gap-2">
            {shownOptions.map(({ opt, oi }) => (
              <label
                key={oi}
                className={`flex items-center gap-3 rounded-md border p-3 ${
                  questionExpired ? "cursor-not-allowed opacity-60" : "cursor-pointer"
                } ${selectedAnswer === oi ? "border-primary bg-secondary" : "border-border"}`}
              >
                <input
                  type="radio"
                  name={`q${qi}`}
                  disabled={submitting || questionExpired}
                  checked={selectedAnswer === oi}
                  onChange={() => {
                    if (!questionExpired && !submitting) {
                      onSelectAnswer(qi, oi);
                    }
                  }}
                />
                {opt}
              </label>
            ))}
          </div>
          {requiresJustification ? (
            <div className="mt-4 space-y-2">
              <Label htmlFor={`justification-${qi}`}>Why did you select this option?</Label>
              <Textarea
                id={`justification-${qi}`}
                className="select-text"
                maxLength={2000}
                disabled={submitting || questionExpired || selectedAnswer < 0}
                value={currentReason}
                placeholder="Explain your answer in your own words..."
                onChange={(e) => {
                  if (!questionExpired && !submitting) {
                    onChangeJustification(qi, e.target.value);
                  }
                }}
              />
              <p className="text-xs text-muted-foreground">
                {selectedAnswer < 0
                  ? "Select an option first, then write your reason."
                  : minJustificationWords > 0
                    ? `Write at least ${minJustificationWords} words for this answer to count.`
                    : "A written reason is required for this answer to count."}{" "}
                {minJustificationWords > 0
                  ? `${countWords(currentReason)}/${minJustificationWords} words · `
                  : ""}
                {currentReason.length}/2000 characters. Answers without a reason count as unanswered.
              </p>
            </div>
          ) : null}
        </fieldset>

        <div className="grid grid-cols-2 gap-3">
          <Button variant="outline" size="lg" disabled={submitting || isFirst} onClick={onPrevious}>
            <ChevronLeft className="size-4" /> Previous
          </Button>
          <Button variant="outline" size="lg" disabled={submitting || isLast} onClick={onNext}>
            Next <ChevronRight className="size-4" />
          </Button>
        </div>
      </div>

      <section aria-label="Question navigator" className="rounded-xl border border-border bg-card p-4 shadow-xs">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-3 text-xs">
            <span className="font-semibold text-foreground">All Questions</span>
            <span className="text-primary">Answered: {answeredCount}</span>
            <span className="text-muted-foreground">Missing: {missingCount}</span>
            {needsReasonCount > 0 ? (
              <span className="font-medium text-destructive">Needs reason: {needsReasonCount}</span>
            ) : null}
          </div>
          {nextMissing === undefined ? null : (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs text-primary"
              disabled={submitting}
              onClick={() => { onJumpTo(nextMissing.position); }}
            >
              Jump to Q{nextMissing.position + 1} (missing)
            </Button>
          )}
        </div>
        <div className="grid grid-cols-5 gap-2 sm:grid-cols-8 md:grid-cols-10" role="list">
          {cells.map((cell) => {
            const isCurrent = cell.position === pos;
            const statusText = cell.expired
              ? "Expired"
              : cell.state === "answered"
                ? "Done"
                : cell.state === "needs_reason"
                  ? "Reason"
                  : "Missing";
            const toneClass = cell.state === "answered"
              ? "border-primary bg-primary text-primary-foreground"
              : cell.state === "needs_reason"
                ? "border-destructive bg-destructive/10 text-destructive"
                : "border-dashed border-border bg-background text-foreground hover:border-primary";
            return (
              <button
                key={cell.position}
                type="button"
                role="listitem"
                disabled={submitting}
                aria-current={isCurrent ? "step" : undefined}
                aria-label={`Question ${cell.position + 1}: ${statusText}`}
                onClick={() => { onJumpTo(cell.position); }}
                className={`flex flex-col items-center justify-center rounded-md border px-1 py-1.5 text-center transition ${toneClass} ${
                  isCurrent ? "ring-2 ring-primary ring-offset-2 ring-offset-background" : ""
                } ${cell.expired ? "opacity-70" : ""}`}
              >
                <span className="text-xs font-semibold">{cell.position + 1}</span>
                <span className="text-[10px] leading-tight opacity-85">{statusText}</span>
              </button>
            );
          })}
        </div>
      </section>
      </div>

      <aside aria-label="Quiz submission" className="mt-6 lg:sticky lg:top-4 lg:mt-0">
        <div className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-xs">
          <div className="space-y-1">
            <h2 className="text-sm font-semibold text-foreground">Finish Quiz</h2>
            <p className="text-xs text-muted-foreground">
              {answeredCount} of {questions.length} answered
              {needsReasonCount > 0 ? ` · ${needsReasonCount} missing reason` : ""}
            </p>
            <p className="text-xs text-muted-foreground">
              Separate from navigation. Submit only when you are ready to end your attempt.
            </p>
          </div>
          <Button className="w-full" size="lg" disabled={submitting || submitLockedMs > 0} onClick={onOpenSubmitConfirm}>
            {submitLockedMs > 0 ? <Lock className="size-4" /> : <Send className="size-4" />}
            {submitting ? "Submitting..." : submitLockedMs > 0 ? `Submit opens in ${formatCountdown(submitLockedMs)}` : "Submit quiz"}
          </Button>
          {submitLockedMs > 0 ? (
            <p className="text-xs text-muted-foreground">
              {allQuestionsExpired
                ? "All question times are over. Your quiz will be submitted automatically when the minimum time is reached."
                : "Your admin set a minimum time before submitting. Keep working; the button unlocks by itself."}
            </p>
          ) : null}
        </div>
      </aside>

      {confirmOpen && submitLockedMs === 0 ? (
        <SubmitConfirmDialog
          answered={finalAnswers.filter((answer) => answer >= 0).length}
          total={questions.length}
          missingReasons={editableMissingPositions.length}
          missingQuestionNumbers={editableMissingPositions.map((position) => position + 1)}
          expiredMissingReasons={expiredMissingCount}
          busy={submitting}
          onCancel={onCloseSubmitConfirm}
          onConfirm={onConfirmSubmit}
          onJumpToMissing={firstEditableMissing === undefined ? undefined : () => {
            onCloseSubmitConfirm();
            onJumpTo(firstEditableMissing);
          }}
        />
      ) : null}
    </div>
  );
}
