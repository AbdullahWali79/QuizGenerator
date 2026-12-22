import type { ReactElement } from "react";
import { Button } from "@/components/ui/button";

// Rendered in-page (no portal) so it works inside fullscreen focus mode without moving focus out of the quiz.
export function SubmitConfirmDialog({
  answered,
  total,
  missingReasons,
  missingQuestionNumbers = [],
  expiredMissingReasons = 0,
  busy,
  onCancel,
  onConfirm,
  onJumpToMissing,
}: {
  answered: number;
  total: number;
  missingReasons: number;
  missingQuestionNumbers?: ReadonlyArray<number>;
  expiredMissingReasons?: number;
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
  onJumpToMissing?: () => void;
}): ReactElement {
  const skipped = Math.max(0, total - answered);
  const blocked = missingReasons > 0;
  const questionList = missingQuestionNumbers.length > 0
    ? ` (${missingQuestionNumbers.map((num) => `Q${num}`).join(", ")})`
    : "";
  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-labelledby="submit-confirm-title">
      <div className="w-full max-w-md space-y-4 rounded-xl border border-border bg-card p-6 shadow-lg">
        <h2 id="submit-confirm-title" className="font-display text-xl font-semibold">Submit quiz?</h2>
        <p className="text-sm text-muted-foreground">
          You have answered {answered} of {total} questions. {skipped} will be counted as skipped.
        </p>
        {blocked ? (
          <p className="text-sm font-medium text-destructive">
            {missingReasons} selected {missingReasons === 1 ? "answer has" : "answers have"} no written reason{questionList}. Please add a justification before submitting.
          </p>
        ) : null}
        {expiredMissingReasons > 0 ? (
          <p className="text-sm font-medium text-destructive">
            {expiredMissingReasons} expired {expiredMissingReasons === 1 ? "answer has" : "answers have"} no written reason and will be counted as unanswered.
          </p>
        ) : null}
        <p className="text-sm text-muted-foreground">You cannot change your answers after submitting.</p>
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="outline" disabled={busy} onClick={onCancel}>Keep working</Button>
          {blocked && onJumpToMissing !== undefined && missingQuestionNumbers.length > 0 ? (
            <Button variant="secondary" disabled={busy} onClick={onJumpToMissing}>
              Go to Q{missingQuestionNumbers[0]}
            </Button>
          ) : null}
          <Button disabled={busy || blocked} onClick={onConfirm}>{busy ? "Submitting..." : "Yes, submit quiz"}</Button>
        </div>
      </div>
    </div>
  );
}
