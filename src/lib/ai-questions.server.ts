import { z } from "zod";
import { NEON_DATA_API_URL } from "@/integrations/neon/urls";
import { buildAiPrompt, parseAiReply } from "./ai-questions";
import type { AiRequest, AiResult } from "./ai-questions";

const GATEWAY_URL = "https://ai.gateway.lovable.dev/v1/chat/completions";
const DEFAULT_MODEL = "google/gemini-3.7-flash";

const errorSchema = z.object({ message: z.string() });
const completionSchema = z.object({
  choices: z.array(z.object({ message: z.object({ content: z.string() }) })).min(1),
});

class UserFacingError extends Error {}

// Calls the database as the signed-in user, so the database checks the token, the package and the quota.
async function callDatabase(token: string, name: string, args: Record<string, string | number>): Promise<string> {
  const response = await fetch(`${NEON_DATA_API_URL}/rpc/${name}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(15_000),
  });
  const text = await response.text();
  if (!response.ok) {
    let message = "Could not check your package. Try again.";
    try {
      message = errorSchema.safeParse(JSON.parse(text)).data?.message ?? message;
    } catch {
      // Not JSON: keep the general message.
    }
    throw new UserFacingError(message);
  }
  return text;
}

async function askModel(key: string, request: AiRequest): Promise<string> {
  const prompt = buildAiPrompt(request);
  const response = await fetch(GATEWAY_URL, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model: process.env["AI_MODEL"] ?? DEFAULT_MODEL,
      response_format: { type: "json_object" },
      messages: [
        { role: "system", content: prompt.system },
        { role: "user", content: prompt.user },
      ],
    }),
    signal: AbortSignal.timeout(90_000),
  });
  if (response.status === 429) {
    throw new UserFacingError("The AI service is busy. Try again in a minute.");
  }
  if (response.status === 402) {
    throw new UserFacingError("The AI service has run out of credits. Contact We Connect Innovative Solutions.");
  }
  if (!response.ok) {
    throw new UserFacingError("The AI service did not answer. Try again.");
  }
  return completionSchema.parse(await response.json()).choices[0]?.message.content ?? "";
}

// The questions are reserved in the database before the model runs and settled afterwards, so
// failed requests cost the teacher nothing and parallel requests cannot pass the monthly limit.
export async function makeAiQuestions(data: AiRequest): Promise<AiResult> {
  const key = process.env["LOVABLE_API_KEY"] ?? "";
  if (key === "") {
    return { ok: false, error: "AI questions are not set up yet. Contact We Connect Innovative Solutions." };
  }
  try {
    const id = z.uuid().parse(JSON.parse(await callDatabase(data.token, "ai_begin", { p_count: data.count })));
    let made = 0;
    try {
      const items = parseAiReply(await askModel(key, data), data.count);
      made = items.length;
      return made === 0 ? { ok: false, error: "The AI made no usable questions. Try a clearer topic." } : { ok: true, items };
    } finally {
      // If this fails the reservation simply counts in full.
      await callDatabase(data.token, "ai_finish", { p_id: id, p_made: made }).catch(() => "");
    }
  } catch (error) {
    return { ok: false, error: error instanceof UserFacingError ? error.message : "Could not make questions. Try again." };
  }
}
