import type { ReactElement } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import { quizSessionSchema } from "@/lib/quiz-session";
import { fetchQuizOptions } from "@/lib/quiz-options-api";
import type { ReviewMode } from "@/lib/quiz-settings";

interface ReviewState {
  enabled: boolean;
  mode: ReviewMode;
}

// Review state with the quiz's review_mode (docs/sql/0016); falls back to the 0015 status answer.
async function loadReviewState(quizId: string): Promise<ReviewState | null> {
  const options = await fetchQuizOptions(quizId);
  if (options !== null) {
    return { enabled: options.review_enabled, mode: options.review_mode };
  }
  const { data, error } = await supabase.rpc("quiz_session_action", { _quiz_id: quizId, _action: "status" });
  if (error !== null) {
    throw new Error(error.message);
  }
  const enabled = quizSessionSchema.safeParse(data).data?.review_enabled;
  return enabled === undefined ? null : { enabled, mode: "manual" };
}

// Lets the quiz owner or the super admin open answer review for an ENDED quiz. The server turns it off
// again by itself on a restart or "Delete file" (docs/sql/0015_student_result_review.sql), and turns it on
// by itself when an "after_end" quiz ends (docs/sql/0016_quiz_create_options.sql).
export function ResultReviewSwitch({ quizId }: { quizId: string }): ReactElement {
  const queryClient = useQueryClient();
  const queryKey = ["quiz-review-enabled", quizId];
  const state = useQuery({
    queryKey,
    refetchOnWindowFocus: false,
    queryFn: () => loadReviewState(quizId),
  });
  const toggle = useMutation({
    mutationFn: async (enabled: boolean) => {
      const { data, error } = await supabase.rpc("quiz_session_action", {
        _quiz_id: quizId,
        _action: enabled ? "review_on" : "review_off",
      });
      if (error !== null) {
        throw new Error(error.message);
      }
      return quizSessionSchema.pick({ review_enabled: true }).parse(data).review_enabled === true;
    },
    onSuccess: (enabled) => {
      queryClient.setQueryData<ReviewState | null>(queryKey, (old) => ({ enabled, mode: old?.mode ?? "manual" }));
      toast.success(enabled ? "Students can now see and download their answer review" : "Answer review closed");
    },
    onError: (error) => { toast.error(error.message); },
  });
  const id = `review-${quizId}`;
  if (state.data === null) {
    return (
      <p className="text-xs text-muted-foreground">
        Answer review needs the database update docs/sql/0015_student_result_review.sql.
      </p>
    );
  }
  if (state.data?.mode === "after_submit") {
    return (
      <p className="rounded-lg border border-border p-3 text-xs text-muted-foreground">
        Answer review: each student saw their answers and the correct ones right after submitting.
      </p>
    );
  }
  return (
    <div className="flex items-start gap-3 rounded-lg border border-border p-3">
      <Switch
        id={id}
        checked={state.data?.enabled === true}
        disabled={state.data === undefined || toggle.isPending}
        onCheckedChange={(checked) => { toggle.mutate(checked); }}
      />
      <div className="min-w-0">
        <Label htmlFor={id}>Allow answer review</Label>
        <p className="text-xs text-muted-foreground">
          Students who submitted can preview and download a PDF with their answer and the correct answer for each question.
          Restarting the quiz or deleting its file closes review.
        </p>
      </div>
    </div>
  );
}
