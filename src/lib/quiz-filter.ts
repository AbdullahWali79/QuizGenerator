export type QuizStatusFilter = "all" | "draft" | "live" | "ended" | "file_deleted";
export type QuizTypeFilter = "all" | "simple" | "justification";

export interface QuizFilter {
  search: string;
  status: QuizStatusFilter;
  type: QuizTypeFilter;
}

export interface FilterableQuiz {
  title: string;
  status: string;
  file_deleted: boolean;
  admin_email: string;
  requires_justification?: boolean;
}

export const EMPTY_QUIZ_FILTER: QuizFilter = { search: "", status: "all", type: "all" };

export const QUIZ_STATUS_OPTIONS: ReadonlyArray<{ value: QuizStatusFilter; label: string }> = [
  { value: "all", label: "All statuses" },
  { value: "draft", label: "Draft" },
  { value: "live", label: "Live" },
  { value: "ended", label: "Ended (file kept)" },
  { value: "file_deleted", label: "File deleted" },
];

export const QUIZ_TYPE_OPTIONS: ReadonlyArray<{ value: QuizTypeFilter; label: string }> = [
  { value: "all", label: "All types" },
  { value: "simple", label: "Simple quiz" },
  { value: "justification", label: "With justification" },
];

export function isQuizStatusFilter(value: string): value is QuizStatusFilter {
  return QUIZ_STATUS_OPTIONS.some((option) => option.value === value);
}

export function isQuizTypeFilter(value: string): value is QuizTypeFilter {
  return QUIZ_TYPE_OPTIONS.some((option) => option.value === value);
}

function matchesStatus(quiz: FilterableQuiz, status: QuizStatusFilter): boolean {
  if (status === "all") {
    return true;
  }
  if (status === "file_deleted") {
    return quiz.file_deleted;
  }
  return !quiz.file_deleted && quiz.status === status;
}

function matchesType(quiz: FilterableQuiz, type: QuizTypeFilter): boolean {
  if (type === "all" || quiz.requires_justification === undefined) {
    return true;
  }
  return type === "justification" ? quiz.requires_justification : !quiz.requires_justification;
}

// Search matches the title or the owner email, ignoring case and extra spaces.
function matchesSearch(quiz: FilterableQuiz, search: string): boolean {
  const words = search
    .trim()
    .toLowerCase()
    .split(/\s+/u)
    .filter((word) => word !== "");
  if (words.length === 0) {
    return true;
  }
  const haystack = `${quiz.title} ${quiz.admin_email}`.toLowerCase();
  return words.every((word) => haystack.includes(word));
}

export function filterQuizzes<T extends FilterableQuiz>(
  quizzes: ReadonlyArray<T>,
  filter: QuizFilter,
): Array<T> {
  return quizzes.filter(
    (quiz) =>
      matchesStatus(quiz, filter.status) &&
      matchesType(quiz, filter.type) &&
      matchesSearch(quiz, filter.search),
  );
}

export function isQuizFilterActive(filter: QuizFilter): boolean {
  return filter.search.trim() !== "" || filter.status !== "all" || filter.type !== "all";
}

// A quiz can be removed for good only after its file was deleted (the database policy enforces the same).
export function canPermanentlyDeleteQuiz(quiz: { file_deleted: boolean }): boolean {
  return quiz.file_deleted;
}
