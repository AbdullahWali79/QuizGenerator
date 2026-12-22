import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";
import { z } from "zod";
import { reviewOptionText } from "./result-review";
import { stampWatermark } from "./watermark";

export interface KeyQuestion {
  q: string;
  options: ReadonlyArray<string>;
  image?: string | undefined;
}

export interface QuestionStat {
  asked: number;
  answered: number;
  correct: number;
}

export interface SubmittedAnswers {
  user_id: string;
  answers: ReadonlyArray<number>;
}

// attempts.answers is in the order of the student's own question set (quiz_student_sessions.question_indices,
// empty = the whole bank in order), keyed by the original option index. This maps it back to bank questions.
export function questionStats(
  answerKey: ReadonlyArray<number>,
  attempts: ReadonlyArray<SubmittedAnswers>,
  indicesByUser: ReadonlyMap<string, ReadonlyArray<number>>,
): Array<QuestionStat> {
  const stats = answerKey.map(() => ({ asked: 0, answered: 0, correct: 0 }));
  for (const attempt of attempts) {
    const own = indicesByUser.get(attempt.user_id) ?? [];
    const indices = own.length > 0 ? own : answerKey.map((_, i) => i);
    indices.forEach((bankIndex, position) => {
      const stat = stats[bankIndex];
      if (stat === undefined) {
        return;
      }
      stat.asked += 1;
      const choice = attempt.answers[position] ?? -1;
      if (choice >= 0) {
        stat.answered += 1;
        if (choice === answerKey[bankIndex]) {
          stat.correct += 1;
        }
      }
    });
  }
  return stats;
}

function statText(stat: QuestionStat | undefined): string {
  if (stat === undefined || stat.asked === 0) {
    return "Not asked yet";
  }
  const percent = Math.round((stat.correct / stat.asked) * 100);
  return `${stat.correct} of ${stat.asked} correct (${percent}%)`;
}

// The teacher's answer key: every question in the bank, its options and the correct answer,
// plus how many submitted students got it right.
export function createAnswerKeyPdf(
  title: string,
  questions: ReadonlyArray<KeyQuestion>,
  answerKey: ReadonlyArray<number>,
  stats: ReadonlyArray<QuestionStat>,
  submittedCount: number,
): jsPDF {
  const doc = new jsPDF();
  doc.setFontSize(16);
  const titleLines = z.array(z.string()).parse(doc.splitTextToSize(`Answer key: ${title}`, 182));
  doc.text(titleLines, 14, 18);
  const top = 18 + titleLines.length * 7;
  doc.setFontSize(10);
  doc.text(`Questions: ${questions.length}   Submitted students: ${submittedCount}`, 14, top + 2);
  doc.text(`Generated: ${new Date().toLocaleString()}`, 14, top + 8);
  autoTable(doc, {
    startY: top + 14,
    head: [["Q#", "Question and options", "Correct answer", "Students"]],
    body: questions.map((question, index) => [
      String(index + 1),
      [
        `${question.q}${question.image === undefined ? "" : " (This question has an image.)"}`,
        ...question.options.map((_, optionIndex) => reviewOptionText(question.options, optionIndex)),
      ].join("\n"),
      reviewOptionText(question.options, answerKey[index] ?? -1),
      statText(stats[index]),
    ]),
    headStyles: { fillColor: [11, 79, 216] },
    styles: { fontSize: 8.5, overflow: "linebreak", cellPadding: 2.5, valign: "top" },
    columnStyles: { 0: { cellWidth: 10 }, 1: { cellWidth: 92 }, 2: { cellWidth: 45 }, 3: { cellWidth: 35 } },
    margin: { top: 18, bottom: 18, left: 14, right: 14 },
    didParseCell: (data) => {
      if (data.section === "body" && data.column.index === 2) {
        data.cell.styles.textColor = [22, 128, 61];
        data.cell.styles.fontStyle = "bold";
      }
    },
  });
  return doc;
}

export function downloadAnswerKeyPdf(
  title: string,
  questions: ReadonlyArray<KeyQuestion>,
  answerKey: ReadonlyArray<number>,
  stats: ReadonlyArray<QuestionStat>,
  submittedCount: number,
  watermark: string,
): void {
  const doc = createAnswerKeyPdf(title, questions, answerKey, stats, submittedCount);
  stampWatermark(doc, watermark);
  const safe = title.replaceAll(/[^a-z0-9]+/giu, "-").replaceAll(/^-+|-+$/gu, "").toLowerCase();
  doc.save(`answer-key-${safe === "" ? "quiz" : safe}.pdf`);
}
