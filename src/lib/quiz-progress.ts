import { z } from "zod";

interface ProgressQuestion {
  q: string;
  options: ReadonlyArray<string>;
}

const progressSchema = z.object({
  version: z.literal(1),
  signature: z.string(),
  current: z.number().int().nonnegative(),
  answers: z.array(z.number().int()),
  justifications: z.array(z.string()),
  order: z.array(z.number().int().nonnegative()),
  optionOrders: z.array(z.array(z.number().int().nonnegative())),
  elapsedMs: z.array(z.number().nonnegative()).optional(),
});

export interface QuizProgress {
  current: number;
  answers: Array<number>;
  justifications: Array<string>;
  order: Array<number>;
  optionOrders: Array<Array<number>>;
  elapsedMs?: Array<number>;
}

export function progressKey(quizId: string, email: string): string {
  return `quizcui-progress:${quizId}:${email.toLowerCase()}`;
}

// Identifies the exact question set a student was given, so progress is never restored onto different questions.
export function questionSignature(questions: ReadonlyArray<ProgressQuestion>): string {
  return questions.map((item) => `${item.q}\u0001${item.options.join("\u0002")}`).join("\u0003");
}

function isPermutation(values: ReadonlyArray<number>, size: number): boolean {
  if (values.length !== size) {
    return false;
  }
  const seen = new Set<number>();
  for (const value of values) {
    if (value >= size || seen.has(value)) {
      return false;
    }
    seen.add(value);
  }
  return true;
}

// Progress lives in localStorage so a power cut, browser crash or accidental close does not lose
// answers; it is cleared after a successful submission and only restored onto the same questions.
export function saveQuizProgress(key: string, questions: ReadonlyArray<ProgressQuestion>, progress: QuizProgress): void {
  try {
    localStorage.setItem(key, JSON.stringify({ version: 1, signature: questionSignature(questions), ...progress }));
  } catch {
    // Storage can be full or blocked; the quiz keeps working from memory.
  }
}

function readStored(key: string): z.infer<typeof progressSchema> | null {
  try {
    const text = localStorage.getItem(key);
    if (text === null) {
      return null;
    }
    const parsed = progressSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export function loadQuizProgress(key: string, questions: ReadonlyArray<ProgressQuestion>): QuizProgress | null {
  const saved = readStored(key);
  if (saved === null) {
    return null;
  }
  const count = questions.length;
  if (saved.signature !== questionSignature(questions) || count === 0 || saved.current >= count) {
    return null;
  }
  if (saved.answers.length > count || saved.justifications.length > count || !isPermutation(saved.order, count)) {
    return null;
  }
  if (saved.optionOrders.length !== count) {
    return null;
  }
  const optionsValid = questions.every((item, index) => isPermutation(saved.optionOrders[index] ?? [], item.options.length));
  if (!optionsValid || saved.answers.some((answer, index) => answer >= (questions[index]?.options.length ?? 0))) {
    return null;
  }
  if (saved.elapsedMs !== undefined && saved.elapsedMs.length > count) {
    return null;
  }
  const base: QuizProgress = {
    current: saved.current,
    answers: saved.answers,
    justifications: saved.justifications,
    order: saved.order,
    optionOrders: saved.optionOrders,
  };
  return saved.elapsedMs === undefined ? base : { ...base, elapsedMs: saved.elapsedMs };
}

export function clearQuizProgress(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // Nothing to clear when storage is blocked.
  }
}
