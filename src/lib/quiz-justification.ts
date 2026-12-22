import { z } from "zod";

export const justificationResponsesSchema = z.array(z.object({
  question_index: z.number().int().nonnegative(),
  question: z.string(),
  selected_option: z.string(),
  justification: z.string(),
}));

// Words are runs of non-space characters, the same count submit_attempt uses on the server.
export function countWords(value: string | undefined): number {
  const text = value?.trim() ?? "";
  return text === "" ? 0 : text.split(/\s+/u).length;
}

export function hasJustification(value: string | undefined, minWords = 0): boolean {
  const text = value?.trim() ?? "";
  return text.length > 0 && text.length <= 2000 && countWords(text) >= minWords;
}

// Expired questions without a long enough reason are unanswered, never credited as selected answers.
export function prepareQuizAnswers(
  answers: Array<number>,
  reasons: Array<string>,
  required: boolean,
  count: number,
  minWords = 0,
): Array<number> {
  return Array.from({ length: count }, (_, i) => {
    const answer = answers[i] ?? -1;
    return required && !hasJustification(reasons[i], minWords) ? -1 : answer;
  });
}

// What submit_attempt and the autosaved draft (docs/sql/0020) both receive.
export function buildAttemptPayload(
  answers: Array<number>,
  reasons: Array<string>,
  required: boolean,
  count: number,
  minWords = 0,
): Array<number> | { answers: Array<number>; justifications: Array<string> } {
  const normalized = prepareQuizAnswers(answers, reasons, required, count, minWords);
  return required ? { answers: normalized, justifications: reasons } : normalized;
}
