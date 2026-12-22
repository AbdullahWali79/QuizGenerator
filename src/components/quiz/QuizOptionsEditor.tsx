import type { ReactElement } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { OPTIONS_SQL_MISSING, fetchQuizOptions, saveQuizOptions } from "@/lib/quiz-options-api";
import type { QuizOptionsPatch } from "@/lib/quiz-options-api";
import {
  REVIEW_MODES,
  isReviewMode,
  parseMinJustificationWords,
  parseMinSubmitMinutes,
  reviewModeHint,
} from "@/lib/quiz-settings";

// Minimum justification words and result review timing (docs/sql/0016_quiz_create_options.sql), draft only.
export function QuizOptionsEditor({
  quizId,
  editable,
  requiresJustification,
  durationMinutes,
}: {
  quizId: string;
  editable: boolean;
  requiresJustification: boolean;
  durationMinutes: number;
}): ReactElement {
  const queryClient = useQueryClient();
  const queryKey = ["quiz-options", quizId];
  const options = useQuery({ queryKey, queryFn: () => fetchQuizOptions(quizId) });
  const save = useMutation({
    mutationFn: (patch: QuizOptionsPatch) => saveQuizOptions(quizId, patch),
    onSuccess: (saved) => {
      queryClient.setQueryData(queryKey, saved);
      void queryClient.invalidateQueries({ queryKey: ["quiz-review-enabled", quizId] });
    },
    onError: (error) => { toast.error(error.message); },
  });
  const data = options.data;
  if (data === null) {
    return <p className="text-xs text-muted-foreground">Minimum words and result review timing: {OPTIONS_SQL_MISSING}</p>;
  }
  if (data === undefined) {
    return <p className="text-xs text-muted-foreground">Loading settings...</p>;
  }
  return (
    <>
      {requiresJustification ? (
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <Label htmlFor="editor-min-words">Minimum words per justification (0 = any)</Label>
          <Input
            key={data.min_justification_words}
            id="editor-min-words"
            type="number"
            min={0}
            max={500}
            className="w-24"
            disabled={!editable || save.isPending}
            defaultValue={data.min_justification_words}
            onBlur={(e) => {
              const words = parseMinJustificationWords(e.target.value);
              if (words.error !== null || words.value === null) {
                toast.error(words.error ?? "Enter the minimum words");
                e.target.value = String(data.min_justification_words);
                return;
              }
              if (words.value !== data.min_justification_words) {
                save.mutate({ min_justification_words: words.value });
              }
            }}
          />
        </div>
      ) : null}
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <Label htmlFor="editor-min-submit">Submit allowed after (minutes from start, 0 = any time)</Label>
        <Input
          key={data.min_submit_minutes ?? 0}
          id="editor-min-submit"
          type="number"
          min={0}
          className="w-24"
          disabled={!editable || save.isPending}
          defaultValue={data.min_submit_minutes ?? 0}
          onBlur={(e) => {
            const current = data.min_submit_minutes ?? 0;
            const parsed = parseMinSubmitMinutes(e.target.value, durationMinutes);
            if (parsed.error !== null || parsed.value === null) {
              toast.error(parsed.error ?? "Enter the minimum time before submit");
              e.target.value = String(current);
              return;
            }
            if (parsed.value !== current) {
              save.mutate({ min_submit_minutes: parsed.value });
            }
          }}
        />
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <Label htmlFor="editor-review-mode">Students see results</Label>
        <Select
          value={data.review_mode}
          disabled={!editable || save.isPending}
          onValueChange={(value) => {
            if (isReviewMode(value)) {
              save.mutate({ review_mode: value });
            }
          }}
        >
          <SelectTrigger id="editor-review-mode" className="w-64">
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
      <p className="text-xs text-muted-foreground">{reviewModeHint(data.review_mode)}</p>
    </>
  );
}
