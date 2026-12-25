import { createServerFn } from "@tanstack/react-start";
import { aiRequestSchema } from "./ai-questions";
import type { AiResult } from "./ai-questions";
import { makeAiQuestions } from "./ai-questions.server";

export const generateAiQuestions = createServerFn({ method: "POST" })
  .validator(aiRequestSchema)
  .handler(({ data }): Promise<AiResult> => makeAiQuestions(data));
