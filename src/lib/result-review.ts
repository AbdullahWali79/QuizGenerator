import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";
import { stampWatermark } from "@/lib/watermark";
import { z } from "zod";
import { gradeLabel } from "./quiz-parse";

// A student's own result review, from quiz_session_action _action 'review'
// (docs/sql/0015_student_result_review.sql). Served after the quiz has ended and review is open, or right after
// submitting when the quiz's review_mode is 'after_submit' (docs/sql/0016_quiz_create_options.sql).
const reviewModeSchema = z.enum(["manual", "after_end", "after_submit"]).optional();

const reviewItemSchema = z.object({
  question: z.string().nullable(),
  options: z.array(z.string()),
  has_image: z.boolean().optional(),
  selected: z.number(),
  correct: z.number(),
});

export const resultReviewSchema = z.discriminatedUnion("available", [
  z.object({
    available: z.literal(true),
    title: z.string(),
    student_name: z.string(),
    roll_number: z.string(),
    score: z.number(),
    total: z.number(),
    submitted_at: z.string(),
    items: z.array(reviewItemSchema),
    review_mode: reviewModeSchema,
  }),
  z.object({
    available: z.literal(false),
    reason: z.enum(["not_submitted", "file_deleted", "quiz_not_ended", "review_off"]),
    review_mode: reviewModeSchema,
  }),
]);

export type ResultReview = z.infer<typeof resultReviewSchema>;
export type AvailableReview = Extract<ResultReview, { available: true }>;
export type ReviewOutcome = "correct" | "wrong" | "skipped";

export function reviewOutcome(selected: number, correct: number): ReviewOutcome {
  if (selected < 0) {
    return "skipped";
  }
  return selected === correct ? "correct" : "wrong";
}

type UnavailableReview = Extract<ResultReview, { available: false }>;

const UNAVAILABLE_TEXT: Record<UnavailableReview["reason"], string> = {
  quiz_not_ended: "Answer review opens after your admin ends the quiz and allows review.",
  review_off: "Your admin has not opened answer review for this quiz.",
  file_deleted: "Answer review is no longer available: the quiz questions were deleted.",
  not_submitted: "Submit the quiz to review your answers.",
};

export function reviewUnavailableText(review: UnavailableReview): string {
  if (review.reason === "quiz_not_ended" && review.review_mode === "after_end") {
    return "Your answer review opens automatically when your admin ends the quiz.";
  }
  return UNAVAILABLE_TEXT[review.reason];
}

export function reviewOptionText(options: ReadonlyArray<string>, index: number): string {
  if (index < 0) {
    return "Not answered";
  }
  const letter = String.fromCodePoint(65 + index);
  return `${letter}. ${options[index] ?? ""}`;
}

const GREEN: [number, number, number] = [22, 128, 61];
const RED: [number, number, number] = [200, 30, 30];
const GREY: [number, number, number] = [110, 110, 110];

// One row per question: the student's choice (green when right, red when wrong) and the correct answer in green.
export function createReviewPdf(review: AvailableReview): jsPDF {
  const doc = new jsPDF();
  doc.setFontSize(16);
  const titleLines = z.array(z.string()).parse(doc.splitTextToSize(`Answer review: ${review.title}`, 182));
  doc.text(titleLines, 14, 18);
  const top = 18 + titleLines.length * 7;
  const correct = review.items.filter((item) => reviewOutcome(item.selected, item.correct) === "correct").length;
  const skipped = review.items.filter((item) => item.selected < 0).length;
  doc.setFontSize(10);
  doc.text(`Name: ${review.student_name}   Roll No: ${review.roll_number}`, 14, top + 2);
  doc.text(
    `Score: ${review.score} / ${review.total} (${gradeLabel(review.score, review.total)})   Correct: ${correct}   Wrong: ${review.items.length - correct - skipped}   Skipped: ${skipped}`,
    14,
    top + 8,
  );
  doc.text(`Submitted: ${new Date(review.submitted_at).toLocaleString()}`, 14, top + 14);
  const outcomes = review.items.map((item) => reviewOutcome(item.selected, item.correct));
  autoTable(doc, {
    startY: top + 20,
    head: [["Q#", "Question", "Your answer", "Correct answer", "Result"]],
    body: review.items.map((item, index) => [
      String(index + 1),
      `${item.question ?? ""}${item.has_image === true ? "\n(This question has an image.)" : ""}`,
      reviewOptionText(item.options, item.selected),
      reviewOptionText(item.options, item.correct),
      outcomes[index] === "correct" ? "Correct" : outcomes[index] === "wrong" ? "Wrong" : "Skipped",
    ]),
    headStyles: { fillColor: [11, 79, 216] },
    styles: { fontSize: 8.5, overflow: "linebreak", cellPadding: 2.5, valign: "top" },
    columnStyles: { 0: { cellWidth: 10 }, 1: { cellWidth: 72 }, 2: { cellWidth: 40 }, 3: { cellWidth: 40 }, 4: { cellWidth: 20 } },
    margin: { top: 18, bottom: 18, left: 14, right: 14 },
    didParseCell: (data) => {
      if (data.section !== "body") {
        return;
      }
      const outcome = outcomes[data.row.index];
      if (data.column.index === 3) {
        data.cell.styles.textColor = GREEN;
      }
      if (data.column.index === 2 || data.column.index === 4) {
        data.cell.styles.textColor = outcome === "correct" ? GREEN : outcome === "wrong" ? RED : GREY;
      }
    },
  });
  return doc;
}

export function downloadReviewPdf(review: AvailableReview, watermark: string): void {
  const doc = createReviewPdf(review);
  stampWatermark(doc, watermark);
  const safe = `${review.title}-${review.roll_number}`.replaceAll(/[^a-z0-9]+/giu, "-").replaceAll(/^-+|-+$/gu, "").toLowerCase();
  doc.save(`review-${safe === "" ? "quiz" : safe}.pdf`);
}
