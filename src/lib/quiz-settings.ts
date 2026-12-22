export interface ParsedSetting {
  value: number | null;
  error: string | null;
}

// Blank means "give every student all questions".
export function parseQuestionsPerStudent(input: string, available: number): ParsedSetting {
  const text = input.trim();
  if (text === "") {
    return { value: null, error: null };
  }
  const value = Number(text);
  if (!Number.isInteger(value) || value < 1) {
    return { value: null, error: "Questions per student must be a whole number of at least 1" };
  }
  if (value > available) {
    return { value: null, error: `Questions per student cannot exceed the ${available} questions in the bank` };
  }
  return { value, error: null };
}

// 0 turns the per-question timer off; otherwise 5 to 3600 seconds. Blank uses the 60 second default.
export function parseQuestionSeconds(input: string): ParsedSetting {
  const text = input.trim();
  if (text === "") {
    return { value: 60, error: null };
  }
  const value = Number(text);
  if (!Number.isInteger(value) || value < 0 || value > 3600 || (value > 0 && value < 5)) {
    return { value: null, error: "Seconds per question must be 0 (no limit) or between 5 and 3600" };
  }
  return { value, error: null };
}

// Keeps the sampling limit valid when questions are removed from a draft quiz.
export function clampQuestionsPerStudent(limit: number | null, available: number): number | null {
  if (limit === null || available < 1) {
    return null;
  }
  return Math.min(limit, available);
}

// 0 means any non-empty reason is enough. Blank means 0.
export function parseMinJustificationWords(input: string): ParsedSetting {
  const text = input.trim();
  if (text === "") {
    return { value: 0, error: null };
  }
  const value = Number(text);
  if (!Number.isInteger(value) || value < 0 || value > 500) {
    return { value: null, error: "Minimum words must be a whole number from 0 to 500" };
  }
  return { value, error: null };
}

// When a student may see and download their own answer review (docs/sql/0016_quiz_create_options.sql).
export const REVIEW_MODES = [
  { value: "manual", label: "After the quiz ends, when I allow it" },
  { value: "after_end", label: "Automatically when the quiz ends" },
  { value: "after_submit", label: "Right after each student submits" },
] as const;

export type ReviewMode = (typeof REVIEW_MODES)[number]["value"];

export function isReviewMode(value: string): value is ReviewMode {
  return REVIEW_MODES.some((mode) => mode.value === value);
}

export function reviewModeHint(mode: ReviewMode): string {
  if (mode === "after_submit") {
    return "Each student sees their answers and the correct ones as soon as they submit. They could share answers with classmates who are still taking the quiz.";
  }
  if (mode === "after_end") {
    return "Review opens for everyone the moment you end the quiz. You can still switch it off.";
  }
  return "After you end the quiz, switch on \"Allow answer review\" on the quiz card.";
}

// Minimum minutes after the quiz starts before students may submit. Blank = 0 (any time). Must be shorter than the quiz.
export function parseMinSubmitMinutes(input: string, durationMinutes: number): ParsedSetting {
  const text = input.trim();
  if (text === "") {
    return { value: 0, error: null };
  }
  const value = Number(text);
  if (!Number.isInteger(value) || value < 0 || value > 1440) {
    return { value: null, error: "Minimum time before submit must be a whole number of minutes from 0 to 1440" };
  }
  if (value > 0 && value >= durationMinutes) {
    return { value: null, error: `Minimum time before submit must be less than the quiz duration (${durationMinutes} min)` };
  }
  return { value, error: null };
}
