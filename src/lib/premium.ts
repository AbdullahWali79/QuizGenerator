import { z } from "zod";
import { getNeon } from "@/integrations/neon/client";
import type { AnsweredQuestion } from "./ai-questions";
import { questionsSchema } from "./quiz-parse";

// Everything here needs docs/sql/0025_premium_package.sql.

const topicsSchema = z.array(z.object({ subject: z.string(), chapter: z.string(), count: z.number() }));
export type BankTopic = z.infer<typeof topicsSchema>[number];
export interface BankQuestion extends AnsweredQuestion {
  id: string;
}

export async function fetchBankTopics(): Promise<Array<BankTopic>> {
  const { data, error } = await getNeon().rpc("bank_topics");
  if (error !== null) {
    throw new Error(error.message);
  }
  return topicsSchema.parse(data);
}

export async function fetchBankQuestions(subject: string, chapter: string): Promise<Array<BankQuestion>> {
  const { data, error } = await getNeon().from("question_bank").select("id, question, answer")
    .eq("subject", subject).eq("chapter", chapter).order("created_at", { ascending: true });
  if (error !== null) {
    throw new Error(error.message);
  }
  return data.flatMap((row) => {
    const question = questionsSchema.element.safeParse(row.question).data;
    return question === undefined ? [] : [{ id: row.id, question, answer: row.answer }];
  });
}

export async function deleteBankQuestions(ids: Array<string>): Promise<void> {
  const { error } = await getNeon().from("question_bank").delete().in("id", ids);
  if (error !== null) {
    throw new Error(error.message);
  }
}

export async function saveToBank(subject: string, chapter: string, items: ReadonlyArray<AnsweredQuestion>): Promise<number> {
  const { data, error } = await getNeon().rpc("bank_save", {
    p_subject: subject,
    p_chapter: chapter,
    p_items: items.map(({ question, answer }) => ({ question, answer })),
  });
  if (error !== null) {
    throw new Error(error.message);
  }
  return data;
}

export async function copyQuiz(quizId: string): Promise<void> {
  const { error } = await getNeon().rpc("copy_quiz", { p_quiz_id: quizId });
  if (error !== null) {
    throw new Error(error.message);
  }
}

export async function createDraft(title: string, minutes: number, items: ReadonlyArray<AnsweredQuestion>): Promise<void> {
  const { error } = await getNeon().from("quizzes").insert({
    title,
    questions: items.map((item) => item.question),
    answer_key: items.map((item) => item.answer),
    question_count: items.length,
    duration_minutes: minutes,
  });
  if (error !== null) {
    throw new Error(error.message);
  }
}

const draftSchema = z.object({ questions: questionsSchema, answer_key: z.array(z.number()) });

export async function addToDraft(quizId: string, items: ReadonlyArray<AnsweredQuestion>): Promise<void> {
  const current = await getNeon().from("quizzes").select("questions, answer_key").eq("id", quizId).single();
  if (current.error !== null) {
    throw new Error(current.error.message);
  }
  const draft = draftSchema.parse(current.data);
  const questions = [...draft.questions, ...items.map((item) => item.question)];
  const { data, error } = await getNeon().from("quizzes")
    .update({ questions, answer_key: [...draft.answer_key, ...items.map((item) => item.answer)], question_count: questions.length })
    .eq("id", quizId).eq("status", "draft").select("id");
  if (error !== null) {
    throw new Error(error.message);
  }
  if (data.length === 0) {
    throw new Error("This quiz is no longer a draft");
  }
}

const quotaSchema = z.object({ used: z.number(), limit: z.number() });

export async function fetchAiQuota(): Promise<z.infer<typeof quotaSchema>> {
  const { data, error } = await getNeon().rpc("ai_quota");
  if (error !== null) {
    throw new Error(error.message);
  }
  return quotaSchema.parse(data);
}

const extrasSchema = z.object({
  negative_marks: z.number(),
  certificate_percent: z.number().nullable(),
  issuer: z.string(),
  attempt: z.object({
    student_name: z.string(),
    roll_number: z.string(),
    submitted_at: z.string(),
    marks: z.number(),
    max_marks: z.number(),
    certificate: z.boolean(),
  }).nullable(),
});
export type QuizExtras = z.infer<typeof extrasSchema>;

// null when the quiz is gone or docs/sql/0025 is not applied yet.
export async function fetchQuizExtras(quizId: string): Promise<QuizExtras | null> {
  const { data, error } = await getNeon().rpc("quiz_extras", { p_quiz_id: quizId });
  if (error !== null) {
    if (error.code === "PGRST202") {
      return null;
    }
    throw new Error(error.message);
  }
  return extrasSchema.nullable().parse(data);
}

export async function fetchQuizLogo(quizId: string): Promise<string> {
  const { data, error } = await getNeon().rpc("quiz_logo", { p_quiz_id: quizId });
  return error === null ? data ?? "" : "";
}
