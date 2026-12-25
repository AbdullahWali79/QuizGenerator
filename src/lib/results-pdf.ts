import { jsPDF } from "jspdf";
import { autoTable } from "jspdf-autotable";
import { stampWatermark } from "@/lib/watermark";
import { z } from "zod";
import type { justificationResponsesSchema } from "./quiz-justification";
import { gradeLabel } from "./quiz-parse";
import { attemptBreakdown, classSummary, finalScore, formatScore, shownScore } from "./quiz-results";
import { focusEventLabel } from "./quiz-session";
import { formatDuration, pickStandouts } from "./quiz-standouts";
import { flagText } from "./quiz-flags";
import type { QuestionFlag } from "./quiz-flags";
import { disableReasonLabel } from "./quiz-attendance";
import type { DisableReason } from "./quiz-attendance";

export interface PdfBrand {
  // The admin's own watermark; "" = none.
  watermark: string;
  hideAppBranding: boolean;
}

export interface ResultRow {
  student_name: string;
  roll_number: string;
  email: string;
  // Correct answers and questions; marks and max_marks replace them when the quiz had its own marking.
  score: number;
  total: number;
  marks?: number | null;
  max_marks?: number | null;
  submitted_at: string;
  answers: ReadonlyArray<number>;
  focus_violations?: number;
  justifications?: z.infer<typeof justificationResponsesSchema>;
  // Questions where a focus violation closed the attempt (docs/sql/0019), for the teacher's viva.
  question_flags?: Array<QuestionFlag>;
  // Violations saved without a question (older reports).
  unplaced_flags?: number;
  // Submission minus the student's own start; null when unknown.
  time_taken_ms?: number | null;
}

export interface FocusReportRow {
  student_name: string;
  roll_number: string;
  email: string;
  event_type: string;
  occurred_at: string;
}

// A student the admin disabled (absent or cheating). Their marks are not counted or shown.
export interface DisabledRow {
  student_name: string;
  roll_number: string;
  email: string;
  reason: DisableReason;
  disabled_at: string | null;
  submitted: boolean;
}

// Includes unsubmitted students' focus reports, independently of their scores.
// `rows` must not contain disabled students; they go in `disabled` and are listed without marks.
export function createResultsPdf(title: string, adminEmail: string, rows: Array<ResultRow>, reports: Array<FocusReportRow> = [], disabled: Array<DisabledRow> = [], hideAppBranding = false): Promise<jsPDF> {
  const doc = new jsPDF();
  const scored = rows.map((row) => ({ row, breakdown: attemptBreakdown(row) }));
  const summary = classSummary(rows);
  const total = rows[0]?.total ?? 0;
  doc.setFontSize(16);
  const titleLines = z.array(z.string()).parse(doc.splitTextToSize(`Quiz Result: ${title}`, 182));
  doc.text(titleLines, 14, 18);
  const headerBottom = 18 + titleLines.length * 7;
  doc.setFontSize(10);
  doc.text(`Admin: ${adminEmail}`, 14, headerBottom + 2);
  doc.text(`Students: ${rows.length}   Total questions: ${total}   Average: ${summary.average}   Highest: ${summary.highest}`, 14, headerBottom + 8);
  doc.text(`Generated: ${new Date().toLocaleString()}`, 14, headerBottom + 14);
  if (disabled.length > 0) {
    const absent = disabled.filter((row) => row.reason === "absent").length;
    doc.text(`Disabled: ${disabled.length} (Absent: ${absent}, Cheating: ${disabled.length - absent}). Their marks are not counted.`, 14, headerBottom + 20);
  }

  const buckets = [0, 0, 0, 0, 0];
  for (const r of scored) {
    const shown = shownScore(r.breakdown);
    const idx = Math.min(4, Math.floor((shown.total === 0 ? 0 : shown.score / shown.total) * 5));
    buckets[idx] = (buckets[idx] ?? 0) + 1;
  }
  const maxB = Math.max(1, ...buckets);
  const labels = ["0-20%", "20-40%", "40-60%", "60-80%", "80-100%"];
  const chartTop = headerBottom + (disabled.length > 0 ? 32 : 26);
  const chartH = 40;
  buckets.forEach((count, i) => {
    const h = (count / maxB) * chartH;
    const x = 20 + i * 36;
    doc.setFillColor(11, 79, 216);
    doc.rect(x, chartTop + chartH - h, 24, h, "F");
    doc.setFontSize(8);
    doc.text(String(count), x + 10, chartTop + chartH - h - 2);
    doc.text(labels[i] ?? "", x + 2, chartTop + chartH + 6);
  });

  const sorted = scored.toSorted((a, b) => shownScore(b.breakdown).score - shownScore(a.breakdown).score);
  let resultsTop = chartTop + chartH + 16;
  const standouts = pickStandouts(rows.map((row) => ({ ...row, ...finalScore(row) })));
  if (standouts.length > 0) {
    doc.setFontSize(12);
    doc.text("Best, average and lowest student", 14, resultsTop);
    autoTable(doc, {
      startY: resultsTop + 4,
      head: [["", "Student", "Roll No", "Score", "Grade", "Time taken"]],
      body: standouts.map(({ label, row, tiedWith }) => [
        label,
        `${row.student_name}\n${row.email}`,
        row.roll_number,
        `${row.score} / ${row.total}`,
        gradeLabel(row.score, row.total),
        `${formatDuration(row.time_taken_ms)}${tiedWith > 0 ? `\n(same score as ${tiedWith} other${tiedWith === 1 ? "" : "s"}; picked by time)` : ""}`,
      ]),
      headStyles: { fillColor: [11, 79, 216] },
      styles: { fontSize: 8, overflow: "linebreak", cellPadding: 1.8 },
      columnStyles: { 0: { cellWidth: 28, fontStyle: "bold" }, 1: { cellWidth: 52 }, 2: { cellWidth: 24 }, 3: { cellWidth: 18 }, 4: { cellWidth: 16 }, 5: { cellWidth: 44 } },
      margin: { top: 18, bottom: 18, left: 14, right: 14 },
      didDrawPage: (data) => {
        resultsTop = (data.cursor?.y ?? resultsTop) + 10;
      },
    });
  }
  doc.setFontSize(12);
  doc.text("Student results", 14, resultsTop);
  autoTable(doc, {
    startY: resultsTop + 4,
    head: [["#", "Student", "Roll No", "Attempted", "Correct", "Wrong", "Skipped", "Score", "Grade", "Focus"]],
    body: sorted.length === 0 ? [[{ content: "No students have submitted this quiz yet.", colSpan: 10 }]] : sorted.map(({ row: r, breakdown }, i) => [
      String(i + 1),
      `${r.student_name}\n${r.email}`,
      r.roll_number,
      String(breakdown.attempted),
      String(breakdown.correct),
      String(breakdown.wrong),
      String(breakdown.unattempted),
      formatScore(breakdown),
      gradeLabel(shownScore(breakdown).score, shownScore(breakdown).total),
      String(r.focus_violations ?? 0),
    ]),
    headStyles: { fillColor: [11, 79, 216] },
    styles: { fontSize: 7.5, overflow: "linebreak", cellPadding: 1.5 },
    columnStyles: {
      0: { cellWidth: 8 },
      1: { cellWidth: 44 },
      2: { cellWidth: 24 },
      3: { cellWidth: 18 },
      4: { cellWidth: 15 },
      5: { cellWidth: 14 },
      6: { cellWidth: 15 },
      7: { cellWidth: 16 },
      8: { cellWidth: 13 },
      9: { cellWidth: 13 },
    },
    margin: { top: 18, bottom: 18, left: 14, right: 14 },
    rowPageBreak: "avoid",
  });
  if (disabled.length > 0) {
    doc.addPage();
    doc.setFontSize(14);
    doc.text("Disabled students (no marks)", 14, 28);
    autoTable(doc, {
      startY: 34,
      head: [["#", "Student", "Roll No", "Status", "Disabled at"]],
      body: disabled.map((row, i) => [
        String(i + 1),
        `${row.student_name}\n${row.email}`,
        row.roll_number,
        `${disableReasonLabel(row.reason)}${row.reason === "absent" ? " (not in the university)" : ""}${row.submitted ? "\n(marks hidden)" : ""}`,
        row.disabled_at === null ? "" : new Date(row.disabled_at).toLocaleString(),
      ]),
      headStyles: { fillColor: [11, 79, 216] },
      styles: { fontSize: 9, overflow: "linebreak", cellPadding: 3 },
      columnStyles: { 0: { cellWidth: 10 }, 1: { cellWidth: 62 }, 2: { cellWidth: 26 }, 3: { cellWidth: 46 }, 4: { cellWidth: 38 } },
      margin: { top: 18, bottom: 18 },
      rowPageBreak: "avoid",
    });
  }
  doc.addPage();
  doc.setFontSize(14);
  doc.text("Focus violation report", 14, 28);
  autoTable(doc, {
    startY: 34,
    head: [["Student", "Roll No", "Event", "Time"]],
    body: reports.length === 0 ? [[{ content: "No focus exits recorded.", colSpan: 4 }]] : reports.map((report) => [
      `${report.student_name}\n${report.email}`, report.roll_number,
      focusEventLabel(report.event_type), new Date(report.occurred_at).toLocaleString(),
    ]),
    headStyles: { fillColor: [11, 79, 216] },
    styles: { fontSize: 9, overflow: "linebreak", cellPadding: 3 },
    columnStyles: { 0: { cellWidth: 62 }, 1: { cellWidth: 24 }, 2: { cellWidth: 52 }, 3: { cellWidth: 44 } },
    margin: { top: 18, bottom: 18 },
    rowPageBreak: "avoid",
  });
  const reasonRows = rows.flatMap((row) => (row.justifications ?? []).map((response) => [
    `${row.student_name}\n${row.roll_number}`,
    `${response.question_index + 1}. ${response.question}`,
    response.selected_option,
    response.justification,
  ]));
  if (reasonRows.length > 0) {
    doc.addPage();
    doc.setFontSize(14);
    doc.text("Student justifications", 14, 28);
    autoTable(doc, {
      startY: 34,
      head: [["Student / Roll No", "Question", "Selected option", "Justification"]],
      body: reasonRows,
      headStyles: { fillColor: [11, 79, 216] },
      styles: { fontSize: 8, overflow: "linebreak", cellPadding: 3 },
      columnStyles: { 0: { cellWidth: 36 }, 1: { cellWidth: 48 }, 2: { cellWidth: 36 }, 3: { cellWidth: 62 } },
      margin: { top: 18, bottom: 18 },
      rowPageBreak: "avoid",
    });
  }
  stampPages(doc, title, hideAppBranding);
  return Promise.resolve(doc);
}

function stampPages(doc: jsPDF, title: string, hideAppBranding: boolean): void {
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    doc.setFontSize(8);
    if (page > 1) {
      const pageTitleLines = z.array(z.string()).parse(doc.splitTextToSize(`Quiz: ${title}`, 182));
      doc.text(pageTitleLines[0] ?? "Quiz results", 14, 10);
    }
    doc.text(`${hideAppBranding ? "" : "Quiz-WCIS (We Connect Innovative Solutions) | "}Page ${page} of ${pages}`, 14, 289);
  }
}

// Student-wise reasons: one section per student (starting on a new page), each justified question with its reason.
export function createJustificationsPdf(title: string, adminEmail: string, rows: Array<ResultRow>, hideAppBranding = false): jsPDF {
  const doc = new jsPDF();
  const students = rows.filter((row) => (row.justifications ?? []).length > 0)
    .toSorted((a, b) => a.roll_number.localeCompare(b.roll_number, undefined, { numeric: true, sensitivity: "base" }));
  doc.setFontSize(16);
  const titleLines = z.array(z.string()).parse(doc.splitTextToSize(`Student justifications: ${title}`, 182));
  doc.text(titleLines, 14, 18);
  const headerBottom = 18 + titleLines.length * 7;
  doc.setFontSize(10);
  doc.text(`Admin: ${adminEmail}`, 14, headerBottom + 2);
  doc.text(`Students with justifications: ${students.length}`, 14, headerBottom + 8);
  doc.text(`Generated: ${new Date().toLocaleString()}`, 14, headerBottom + 14);
  doc.setFontSize(8);
  doc.text("Reasons are for review only. Marks are based on selected options.", 14, headerBottom + 20);
  if (students.length === 0) {
    doc.setFontSize(11);
    doc.text("No student justifications have been submitted for this quiz yet.", 14, headerBottom + 32);
  }
  students.forEach((row, index) => {
    if (index > 0) {
      doc.addPage();
    }
    const top = index === 0 ? headerBottom + 32 : 22;
    const breakdown = attemptBreakdown(row);
    const shown = shownScore(breakdown);
    doc.setFontSize(13);
    const nameLines = z.array(z.string()).parse(doc.splitTextToSize(`${index + 1}. ${row.student_name}`, 182));
    doc.text(nameLines, 14, top);
    const infoTop = top + nameLines.length * 6;
    doc.setFontSize(9);
    doc.text(`Roll No: ${row.roll_number}   Email: ${row.email}`, 14, infoTop);
    doc.text(`Score: ${formatScore(breakdown)} (${gradeLabel(shown.score, shown.total)})   Submitted: ${new Date(row.submitted_at).toLocaleString()}`, 14, infoTop + 6);
    const responses = (row.justifications ?? []).toSorted((a, b) => a.question_index - b.question_index);
    const flags = new Map((row.question_flags ?? []).map((flag) => [flag.question_index, flag]));
    const unplaced = row.unplaced_flags ?? 0;
    const flagCell = (qi: number): string | { content: string; styles: { textColor: [number, number, number]; fontStyle: "bold" } } => {
      const flag = flags.get(qi);
      return flag === undefined ? "" : { content: flagText(flag), styles: { textColor: [185, 28, 28], fontStyle: "bold" } };
    };
    const answered = new Set(responses.map((response) => response.question_index));
    // A flagged question can have no justification (the student left it unanswered), so it still gets a row.
    const silent = [...flags.keys()].filter((qi) => !answered.has(qi)).toSorted((a, b) => a - b);
    const showFlags = flags.size > 0;
    let tableTop = infoTop + 11;
    if (showFlags || unplaced > 0) {
      doc.setFontSize(9);
      doc.setTextColor(185, 28, 28);
      const note = showFlags
        ? `Flagged questions: ${[...flags.keys()].toSorted((a, b) => a - b).map((qi) => qi + 1).join(", ")} - consider a viva on these.`
        : "Focus violations were recorded, but not for a known question.";
      const noteLines = z.array(z.string()).parse(doc.splitTextToSize(unplaced > 0 && showFlags ? `${note} (${unplaced} more without a known question.)` : note, 182));
      doc.text(noteLines, 14, tableTop + 2);
      doc.setTextColor(0, 0, 0);
      tableTop += 4 + noteLines.length * 4;
    }
    autoTable(doc, {
      startY: tableTop,
      head: [showFlags ? ["Q#", "Question", "Selected option", "Justification", "Flag"] : ["Q#", "Question", "Selected option", "Justification"]],
      body: [
        ...responses.map((response) => (showFlags
          ? [String(response.question_index + 1), response.question, response.selected_option, response.justification, flagCell(response.question_index)]
          : [String(response.question_index + 1), response.question, response.selected_option, response.justification])),
        ...silent.map((qi) => [String(qi + 1), "(no justification saved)", "-", "-", flagCell(qi)]),
      ],
      headStyles: { fillColor: [11, 79, 216] },
      styles: { fontSize: 8.5, overflow: "linebreak", cellPadding: 2.5, valign: "top" },
      columnStyles: showFlags
        ? { 0: { cellWidth: 10 }, 1: { cellWidth: 50 }, 2: { cellWidth: 34 }, 3: { cellWidth: 52 }, 4: { cellWidth: 36 } }
        : { 0: { cellWidth: 10 }, 1: { cellWidth: 60 }, 2: { cellWidth: 40 }, 3: { cellWidth: 72 } },
      margin: { top: 18, bottom: 18, left: 14, right: 14 },
    });
  });
  stampPages(doc, title, hideAppBranding);
  return doc;
}

function saveBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 30_000);
}

export async function downloadResultsPdf(title: string, adminEmail: string, rows: Array<ResultRow>, reports: Array<FocusReportRow>, disabled: Array<DisabledRow>, brand: PdfBrand): Promise<void> {
  const doc = await createResultsPdf(title, adminEmail, rows, reports, disabled, brand.hideAppBranding);
  stampWatermark(doc, brand.watermark);
  const safe = title.replaceAll(/[^a-z0-9]+/giu, "-").replaceAll(/^-+|-+$/gu, "").toLowerCase();
  saveBlob(doc.output("blob"), `result-${safe === "" ? "quiz" : safe}.pdf`);
}

export function downloadJustificationsPdf(title: string, adminEmail: string, rows: Array<ResultRow>, brand: PdfBrand): void {
  const doc = createJustificationsPdf(title, adminEmail, rows, brand.hideAppBranding);
  stampWatermark(doc, brand.watermark);
  const safe = title.replaceAll(/[^a-z0-9]+/giu, "-").replaceAll(/^-+|-+$/gu, "").toLowerCase();
  saveBlob(doc.output("blob"), `justifications-${safe === "" ? "quiz" : safe}.pdf`);
}

function esc(v: string): string {
  return `"${v.replaceAll('"', '""')}"`;
}

// CSV of every row, for the super admin's full student export.
export function downloadCsv(filename: string, header: Array<string>, rows: Array<Array<string>>): void {
  const csv = [header, ...rows].map((r) => r.map((c) => esc(c)).join(",")).join("\n");
  saveBlob(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }), filename);
}
