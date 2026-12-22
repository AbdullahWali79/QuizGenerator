import { describe, expect, it } from "vitest";
import {
  EMPTY_QUIZ_FILTER,
  canPermanentlyDeleteQuiz,
  filterQuizzes,
  isQuizFilterActive,
  isQuizStatusFilter,
  isQuizTypeFilter,
} from "@/lib/quiz-filter";

const quizzes = [
  {
    title: "MAD-Quiz-03",
    status: "draft",
    file_deleted: false,
    admin_email: "a@x.com",
    requires_justification: true,
  },
  {
    title: "MAD-Quiz03",
    status: "ended",
    file_deleted: true,
    admin_email: "a@x.com",
    requires_justification: false,
  },
  {
    title: "AI Test New",
    status: "ended",
    file_deleted: true,
    admin_email: "b@x.com",
    requires_justification: true,
  },
  {
    title: "Physics Live",
    status: "live",
    file_deleted: false,
    admin_email: "b@x.com",
    requires_justification: false,
  },
  {
    title: "Old Chem",
    status: "ended",
    file_deleted: false,
    admin_email: "a@x.com",
    requires_justification: false,
  },
];

function titles(list: ReadonlyArray<{ title: string }>): Array<string> {
  return list.map((quiz) => quiz.title);
}

describe("filterQuizzes", () => {
  it("returns everything with the empty filter", () => {
    expect(filterQuizzes(quizzes, EMPTY_QUIZ_FILTER)).toHaveLength(5);
  });

  it("searches titles case-insensitively, every word must match", () => {
    expect(titles(filterQuizzes(quizzes, { ...EMPTY_QUIZ_FILTER, search: "  mad " }))).toEqual([
      "MAD-Quiz-03",
      "MAD-Quiz03",
    ]);
    expect(titles(filterQuizzes(quizzes, { ...EMPTY_QUIZ_FILTER, search: "ai new" }))).toEqual([
      "AI Test New",
    ]);
    expect(filterQuizzes(quizzes, { ...EMPTY_QUIZ_FILTER, search: "nothing" })).toEqual([]);
  });

  it("searches the owner email too", () => {
    expect(titles(filterQuizzes(quizzes, { ...EMPTY_QUIZ_FILTER, search: "b@x" }))).toEqual([
      "AI Test New",
      "Physics Live",
    ]);
  });

  it("filters by status, keeping file-deleted quizzes out of the ended bucket", () => {
    expect(titles(filterQuizzes(quizzes, { ...EMPTY_QUIZ_FILTER, status: "draft" }))).toEqual([
      "MAD-Quiz-03",
    ]);
    expect(titles(filterQuizzes(quizzes, { ...EMPTY_QUIZ_FILTER, status: "live" }))).toEqual([
      "Physics Live",
    ]);
    expect(titles(filterQuizzes(quizzes, { ...EMPTY_QUIZ_FILTER, status: "ended" }))).toEqual([
      "Old Chem",
    ]);
    expect(
      titles(filterQuizzes(quizzes, { ...EMPTY_QUIZ_FILTER, status: "file_deleted" })),
    ).toEqual(["MAD-Quiz03", "AI Test New"]);
  });

  it("filters by quiz type", () => {
    expect(titles(filterQuizzes(quizzes, { ...EMPTY_QUIZ_FILTER, type: "justification" }))).toEqual(
      ["MAD-Quiz-03", "AI Test New"],
    );
    expect(filterQuizzes(quizzes, { ...EMPTY_QUIZ_FILTER, type: "simple" })).toHaveLength(3);
  });

  it("ignores the type filter for rows without a type", () => {
    const rows = [{ title: "x", status: "draft", file_deleted: false, admin_email: "a@x.com" }];
    expect(filterQuizzes(rows, { ...EMPTY_QUIZ_FILTER, type: "simple" })).toHaveLength(1);
  });

  it("combines search, status and type", () => {
    expect(
      titles(filterQuizzes(quizzes, { search: "quiz", status: "file_deleted", type: "simple" })),
    ).toEqual(["MAD-Quiz03"]);
  });
});

describe("filter helpers", () => {
  it("knows when a filter is active", () => {
    expect(isQuizFilterActive(EMPTY_QUIZ_FILTER)).toBe(false);
    expect(isQuizFilterActive({ ...EMPTY_QUIZ_FILTER, search: "   " })).toBe(false);
    expect(isQuizFilterActive({ ...EMPTY_QUIZ_FILTER, status: "live" })).toBe(true);
  });

  it("validates select values", () => {
    expect(isQuizStatusFilter("file_deleted")).toBe(true);
    expect(isQuizStatusFilter("archived")).toBe(false);
    expect(isQuizTypeFilter("simple")).toBe(true);
    expect(isQuizTypeFilter("tf")).toBe(false);
  });

  it("allows permanent delete only after the file is deleted", () => {
    expect(canPermanentlyDeleteQuiz({ file_deleted: true })).toBe(true);
    expect(canPermanentlyDeleteQuiz({ file_deleted: false })).toBe(false);
  });
});
