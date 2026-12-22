import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import type { ReviewMode } from "./quiz-settings";

// Settings added by docs/sql/0016_quiz_create_options.sql. They go through quiz_session_action
// ('settings' | 'settings_set', settings JSON in _name) because the generated Supabase types do not list them.
export const quizOptionsSchema = z.object({
  min_justification_words: z.number(),
  review_mode: z.enum(["manual", "after_end", "after_submit"]),
  // docs/sql/0017_min_submit_time.sql; missing before it is applied.
  min_submit_minutes: z.number().optional(),
  review_enabled: z.boolean(),
  status: z.string(),
});

export type QuizOptions = z.infer<typeof quizOptionsSchema>;

export interface QuizOptionsPatch {
  min_justification_words?: number;
  review_mode?: ReviewMode;
  min_submit_minutes?: number;
}

export const OPTIONS_SQL_MISSING = "This needs the database update docs/sql/0016_quiz_create_options.sql.";
export const MIN_SUBMIT_SQL_MISSING = "Minimum time before submit needs the database update docs/sql/0017_min_submit_time.sql.";

export async function fetchQuizOptions(quizId: string): Promise<QuizOptions | null> {
  const { data, error } = await supabase.rpc("quiz_session_action", { _quiz_id: quizId, _action: "settings" });
  if (error !== null) {
    // Before 0016 is applied the server answers "invalid session action".
    if (error.message.includes("invalid session action")) {
      return null;
    }
    throw new Error(error.message);
  }
  return quizOptionsSchema.parse(data);
}

export async function saveQuizOptions(quizId: string, patch: QuizOptionsPatch): Promise<QuizOptions> {
  const { data, error } = await supabase.rpc("quiz_session_action", {
    _quiz_id: quizId,
    _action: "settings_set",
    _name: JSON.stringify(patch),
  });
  if (error !== null) {
    throw new Error(error.message.includes("invalid session action") ? OPTIONS_SQL_MISSING : error.message);
  }
  const saved = quizOptionsSchema.parse(data);
  // Before 0017 the server ignores min_submit_minutes; say so instead of pretending it was saved.
  if ((patch.min_submit_minutes ?? 0) > 0 && saved.min_submit_minutes === undefined) {
    throw new Error(MIN_SUBMIT_SQL_MISSING);
  }
  return saved;
}
