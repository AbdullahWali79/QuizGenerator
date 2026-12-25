import { useState } from "react";
import type { ReactElement } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Eye, EyeOff, FileDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getNeon } from "@/integrations/neon/client";
import { jitteredMs } from "@/lib/quiz-session";
import {
  downloadReviewPdf,
  resultReviewSchema,
  reviewOptionText,
  reviewOutcome,
  reviewUnavailableText,
} from "@/lib/result-review";
import { fetchQuizWatermark } from "@/lib/watermark";
import type { Marks } from "@/lib/quiz-results";
import type { AvailableReview } from "@/lib/result-review";

const OUTCOME_STYLE = {
  correct: "text-green-700 dark:text-green-400",
  wrong: "text-destructive",
  skipped: "text-muted-foreground",
} as const;

const OUTCOME_LABEL = { correct: "Correct", wrong: "Wrong", skipped: "Not answered" } as const;

function ReviewPreview({ review }: { review: AvailableReview }): ReactElement {
  return (
    <ol className="mt-4 max-h-96 w-full space-y-2 overflow-y-auto text-left text-sm">
      {review.items.map((item, index) => {
        const outcome = reviewOutcome(item.selected, item.correct);
        return (
          <li key={index} className="rounded-md border border-border p-3 break-words">
            <div className="flex items-start justify-between gap-2">
              <p className="font-medium">
                {index + 1}. {item.question ?? ""}
                {item.has_image === true ? <span className="text-muted-foreground"> (with image)</span> : null}
              </p>
              <span className={`shrink-0 text-xs font-semibold ${OUTCOME_STYLE[outcome]}`}>{OUTCOME_LABEL[outcome]}</span>
            </div>
            <p className={`mt-1 ${OUTCOME_STYLE[outcome]}`}>
              <span className="text-muted-foreground">Your answer: </span>
              {reviewOptionText(item.options, item.selected)}
            </p>
            {outcome === "correct" ? null : (
              <p className="text-green-700 dark:text-green-400">
                <span className="text-muted-foreground">Correct answer: </span>
                {reviewOptionText(item.options, item.correct)}
              </p>
            )}
          </li>
        );
      })}
    </ol>
  );
}

// Shown after a student submits. Review opens when the quiz's review setting allows it (right after submitting,
// or once the quiz has ended); until then it says why and checks again now and then (spread out across 200 students).
export function ResultReviewDownload({ quizId, marked }: { quizId: string; marked?: Marks | undefined }): ReactElement | null {
  const [showPreview, setShowPreview] = useState(false);
  const review = useQuery({
    queryKey: ["result-review", quizId],
    refetchOnWindowFocus: true,
    retry: false,
    refetchInterval: (query) => (query.state.data?.available === true ? false : jitteredMs(45_000, 30_000)),
    queryFn: async () => {
      const { data, error } = await getNeon().rpc("quiz_session_action", { _quiz_id: quizId, _action: "review" });
      if (error !== null) {
        throw new Error(error.message);
      }
      return resultReviewSchema.parse(data);
    },
  });
  // Before docs/sql/0015 is applied the server rejects the action; show nothing instead of an error.
  if (review.data === undefined) {
    return null;
  }
  const data = review.data;
  return (
    <div className="mt-6 flex flex-col items-center gap-2">
      <div className="flex flex-wrap justify-center gap-2">
        <Button
          variant="outline"
          disabled={!data.available}
          onClick={() => {
            setShowPreview((shown) => !shown);
          }}
        >
          {showPreview ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          {showPreview ? "Hide answers" : "Preview answers"}
        </Button>
        <Button
          disabled={!data.available}
          onClick={() => {
            if (!data.available) {
              return;
            }
            void (async (): Promise<void> => {
              try {
                downloadReviewPdf({ ...data, ...marked }, await fetchQuizWatermark(quizId));
              } catch {
                toast.error("Could not create the PDF. Try again.");
              }
            })();
          }}
        >
          <FileDown className="size-4" /> Download review PDF
        </Button>
      </div>
      <p className="max-w-md text-xs text-muted-foreground">
        {data.available
          ? "Shows your answer and the correct answer for each of your questions."
          : reviewUnavailableText(data)}
      </p>
      {data.available && showPreview ? <ReviewPreview review={data} /> : null}
    </div>
  );
}
