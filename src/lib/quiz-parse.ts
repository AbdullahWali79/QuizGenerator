import { z } from "zod";

export type CellValue = string | number | boolean | Date | null;

export interface QuizQuestion {
  q: string;
  options: Array<string>;
  image?: string;
  // Missing = 1 mark (docs/sql/0025_premium_package.sql).
  marks?: number;
}

export interface ParsedQuiz {
  questions: Array<QuizQuestion>;
  answerKey: Array<number>;
  errors: Array<string>;
}

export function isQuestionImage(source: string): boolean {
  if (source.startsWith("data:image/")) {
    return source.length <= 600_000 && /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/u.test(source);
  }
  try {
    const url = new URL(source);
    return url.protocol === "https:" && url.username === "" && url.password === "";
  } catch {
    return false;
  }
}

export const questionsSchema = z.array(z.object({
  q: z.string(), options: z.array(z.string()), image: z.string().refine(isQuestionImage).optional(), marks: z.number().optional(),
}));

const LETTERS = ["A", "B", "C", "D", "E", "F"];

function cellText(value: CellValue | undefined): string {
  if (value === null || value === undefined) {
    return "";
  }
  return String(value).trim();
}

// Resolve the answer cell to a 0-based option index, or -1 when it matches nothing.
export function resolveAnswer(answer: string, options: Array<string>): number {
  const clean = answer.trim();
  if (clean === "") {
    return -1;
  }
  const letter = clean.replace(/^option\s*/iu, "").toUpperCase();
  const letterIndex = LETTERS.indexOf(letter);
  if (letterIndex !== -1 && letterIndex < options.length) {
    return letterIndex;
  }
  const num = Number(clean);
  if (Number.isInteger(num) && num >= 1 && num <= options.length) {
    return num - 1;
  }
  return options.findIndex((o) => o.toLowerCase() === clean.toLowerCase());
}

// Columns: Question | Option A | Option B | (Option C ...) | Answer.
// The last filled cell of each row is the answer; a header row is skipped.
export function rowsToQuiz(rows: Array<Array<CellValue>>): ParsedQuiz {
  const questions: Array<QuizQuestion> = [];
  const answerKey: Array<number> = [];
  const errors: Array<string> = [];
  rows.forEach((row, rowIndex) => {
    const cells = row.map((c) => cellText(c));
    while (cells.length > 0 && cells.at(-1) === "") {
      cells.pop();
    }
    if (cells.length === 0) {
      return;
    }
    const first = cells[0] ?? "";
    if (rowIndex === 0 && /question|sawal/iu.test(first)) {
      return;
    }
    if (cells.length < 4) {
      errors.push(`Row ${rowIndex + 1}: at least 2 options and an answer are required`);
      return;
    }
    const answerCell = cells.at(-1) ?? "";
    const options = cells.slice(1, -1).filter((o) => o !== "");
    const answer = resolveAnswer(answerCell, options);
    if (answer === -1) {
      errors.push(`Row ${rowIndex + 1}: answer "${answerCell}" does not match any option`);
      return;
    }
    questions.push({ q: first, options });
    answerKey.push(answer);
  });
  return { questions, answerKey, errors };
}

// Columns: Question | Answer (True/False, T/F, Yes/No, 1/0). A header row is skipped.
export function rowsToTrueFalseQuiz(rows: Array<Array<CellValue>>): ParsedQuiz {
  const questions: Array<QuizQuestion> = [];
  const answerKey: Array<number> = [];
  const errors: Array<string> = [];
  rows.forEach((row, rowIndex) => {
    const cells = row.map((c) => cellText(c)).filter((c) => c !== "");
    if (cells.length === 0) {
      return;
    }
    const first = cells[0] ?? "";
    if (rowIndex === 0 && /question|sawal/iu.test(first)) {
      return;
    }
    const answerCell = (cells.at(-1) ?? "").toLowerCase();
    if (cells.length < 2) {
      errors.push(`Row ${rowIndex + 1}: a question and a True/False answer are required`);
      return;
    }
    const answer = ["true", "t", "yes", "1"].includes(answerCell) ? 0 : ["false", "f", "no", "0"].includes(answerCell) ? 1 : -1;
    if (answer === -1) {
      errors.push(`Row ${rowIndex + 1}: answer "${cells.at(-1) ?? ""}" must be True or False`);
      return;
    }
    questions.push({ q: first, options: ["True", "False"] });
    answerKey.push(answer);
  });
  return { questions, answerKey, errors };
}

// Image: Question | Image URL | Option A-D | Answer.
// Mixed: Type (MCQ/TF/IMAGE) | Question | Image URL | Option A-D | Answer.
function rowsToRichQuiz(rows: Array<Array<CellValue>>, mixed: boolean): ParsedQuiz {
  const questions: Array<QuizQuestion> = [];
  const answerKey: Array<number> = [];
  const errors: Array<string> = [];
  rows.forEach((row, rowIndex) => {
    const cells = row.map((cell) => cellText(cell));
    if (cells.every((cell) => cell === "")) {
      return;
    }
    const offset = mixed ? 1 : 0;
    const first = cells[0] ?? "";
    if (rowIndex === 0 && /^(?:type|question)$/iu.test(first)) {
      return;
    }
    const type = mixed ? first.toUpperCase().replaceAll(/[\s/_-]/gu, "") : "IMAGE";
    const question = cells[offset] ?? "";
    const image = cells[offset + 1] ?? "";
    const answerCell = cells[offset + 6] ?? "";
    if (!["MCQ", "TF", "TRUEFALSE", "IMAGE"].includes(type)) {
      errors.push(`Row ${rowIndex + 1}: Type must be MCQ, TF or IMAGE`);
      return;
    }
    if (question === "" || (type === "IMAGE" && image === "")) {
      errors.push(`Row ${rowIndex + 1}: a question${type === "IMAGE" ? " and image URL are" : " is"} required`);
      return;
    }
    if (image !== "" && (!isQuestionImage(image) || !image.startsWith("https://"))) {
      errors.push(`Row ${rowIndex + 1}: Image URL must be a direct HTTPS image link`);
      return;
    }
    const parsed = type === "TF" || type === "TRUEFALSE"
      ? rowsToTrueFalseQuiz([[question, answerCell]])
      : rowsToQuiz([[question, ...cells.slice(offset + 2, offset + 6), answerCell]]);
    const item = parsed.questions[0];
    const answer = parsed.answerKey[0];
    if (item === undefined || answer === undefined) {
      errors.push(`Row ${rowIndex + 1}: invalid options or answer`);
      return;
    }
    questions.push(image === "" ? item : { ...item, image });
    answerKey.push(answer);
  });
  return { questions, answerKey, errors };
}

export function rowsToImageQuiz(rows: Array<Array<CellValue>>): ParsedQuiz {
  return rowsToRichQuiz(rows, false);
}

export function rowsToMixedQuiz(rows: Array<Array<CellValue>>): ParsedQuiz {
  return rowsToRichQuiz(rows, true);
}

export function gradeLabel(score: number, total: number): string {
  if (total === 0) {
    return "-";
  }
  const pct = (score / total) * 100;
  if (pct >= 80) {
    return "A";
  }
  if (pct >= 65) {
    return "B";
  }
  if (pct >= 50) {
    return "C";
  }
  if (pct >= 33) {
    return "D";
  }
  return "F";
}

// Count attempts into 0-20%, 20-40% ... 80-100% buckets for the chart.
export function scoreBuckets(
  attempts: Array<{ score: number; total: number }>,
): Array<{ range: string; students: number }> {
  const labels = ["0-20%", "20-40%", "40-60%", "60-80%", "80-100%"];
  const counts = [0, 0, 0, 0, 0];
  for (const a of attempts) {
    const pct = a.total === 0 ? 0 : a.score / a.total;
    const idx = Math.min(4, Math.floor(pct * 5));
    counts[idx] = (counts[idx] ?? 0) + 1;
  }
  return labels.map((range, i) => ({ range, students: counts[i] ?? 0 }));
}

// Random permutation of 0..n-1 (Fisher–Yates). Answers stay keyed by original index.
export function shuffledOrder(n: number, random: () => number = Math.random): Array<number> {
  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    const a = order[i] ?? i;
    order[i] = order[j] ?? j;
    order[j] = a;
  }
  return order;
}
