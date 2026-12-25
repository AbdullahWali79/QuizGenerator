import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { makeAiQuestions } from "@/lib/ai-questions.server";

// No database or AI service is contacted: fetch is replaced.
const ID = "8d5c2c1e-6d6b-4c43-9d0e-1f1b8a0a7c11";
const data = { token: "user-jwt", topic: "Cells", notes: "", count: 3, difficulty: "easy" as const, language: "English" as const };
const questions = [{ question: "Q1", options: ["a", "b", "c", "d"], answer: 1 }, { question: "Q2", options: ["a", "b", "c", "d"], answer: 2 }];

let calls: Array<{ url: string; body: string; auth: string | null }> = [];

function answerWith(model: () => Response, begin: () => Response = () => Response.json(ID)): void {
  vi.stubGlobal("fetch", (url: string, init: RequestInit): Promise<Response> => {
    calls.push({ url, body: String(init.body), auth: new Headers(init.headers).get("authorization") });
    return Promise.resolve(url.endsWith("/rpc/ai_begin") ? begin() : url.endsWith("/rpc/ai_finish") ? new Response(null, { status: 204 }) : model());
  });
}

const reply = (content: string): Response => Response.json({ choices: [{ message: { content } }] });
const settled = (): string | undefined => calls.find((call) => call.url.endsWith("/ai_finish"))?.body;

describe("AI question server function", () => {
  beforeEach(() => {
    calls = [];
    vi.stubEnv("LOVABLE_API_KEY", "server-key");
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("reserves, asks the model and settles with the number really made", async () => {
    answerWith(() => reply(JSON.stringify({ questions })));
    const result = await makeAiQuestions(data);
    expect(result.ok ? result.items.map((item) => item.question.q) : []).toEqual(["Q1", "Q2"]);
    expect(JSON.stringify(result)).not.toContain(ID);
    expect(calls.map((call) => call.auth)).toEqual(["Bearer user-jwt", "Bearer server-key", "Bearer user-jwt"]);
    expect(settled()).toBe(JSON.stringify({ p_id: ID, p_made: 2 }));
  });

  it.each([
    ["an error", (): Response => new Response("", { status: 500 })],
    ["nonsense", (): Response => reply("no idea")],
    ["no credits", (): Response => new Response("", { status: 402 })],
  ])("charges nothing when the model returns %s", async (_, model) => {
    answerWith(model);
    expect((await makeAiQuestions(data)).ok).toBe(false);
    expect(settled()).toBe(JSON.stringify({ p_id: ID, p_made: 0 }));
  });

  it("never calls the model when the database refuses", async () => {
    answerWith(() => reply("{}"), () => Response.json({ message: "You have 0 AI questions left this month." }, { status: 400 }));
    expect(await makeAiQuestions(data)).toEqual({ ok: false, error: "You have 0 AI questions left this month." });
    expect(calls).toHaveLength(1);
  });

  it("says so when the key is missing", async () => {
    vi.stubEnv("LOVABLE_API_KEY", "");
    answerWith(() => reply("{}"));
    expect((await makeAiQuestions(data)).ok).toBe(false);
    expect(calls).toHaveLength(0);
  });
});
