import { useState } from "react";
import type { ReactElement } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { toast } from "sonner";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { getNeon } from "@/integrations/neon/client";
import { NO_FEATURES } from "@/lib/admin-controls";
import type { FeatureSet } from "@/lib/admin-controls";
import { questionsSchema } from "@/lib/quiz-parse";
import type { QuizQuestion } from "@/lib/quiz-parse";
import { parseMarks } from "@/lib/quiz-results";
import { MarkingEditor } from "./MarkingEditor";
import { SaveToBank } from "./QuestionUse";
import { QuizOptionsEditor } from "./QuizOptionsEditor";
import { clampQuestionsPerStudent, parseQuestionSeconds, parseQuestionsPerStudent } from "@/lib/quiz-settings";

const LETTERS = ["A", "B", "C", "D"];

const detailSchema = z.object({
  questions: questionsSchema,
  answer_key: z.array(z.number()),
  question_seconds: z.number(),
  duration_minutes: z.number(),
  questions_per_attempt: z.number().nullable(),
  shuffle_questions: z.boolean(),
  shuffle_options: z.boolean(),
  requires_justification: z.boolean(),
  status: z.string(),
});

type Detail = z.infer<typeof detailSchema>;

// One mark is the default, so it is not stored.
function withMarks(item: Detail["questions"][number], marks: number): Detail["questions"][number] {
  const { marks: _old, ...rest } = item;
  return marks === 1 ? rest : { ...rest, marks };
}

export function QuestionEditor({ quizId, features = NO_FEATURES }: { quizId: string; features?: FeatureSet }): ReactElement {
  const queryClient = useQueryClient();
  const [text, setText] = useState("");
  const [options, setOptions] = useState(["", "", "", ""]);
  const [correct, setCorrect] = useState(0);

  const detail = useQuery({
    queryKey: ["quiz-detail", quizId],
    queryFn: async (): Promise<Detail> => {
      const { data, error } = await getNeon()
        .from("quizzes")
        .select("questions, answer_key, question_seconds, duration_minutes, questions_per_attempt, shuffle_questions, shuffle_options, requires_justification, status")
        .eq("id", quizId)
        .single();
      if (error !== null) {
        throw new Error(error.message);
      }
      return detailSchema.parse(data);
    },
  });

  const save = useMutation({
    mutationFn: async (patch: Partial<Detail>) => {
      const body = patch.questions === undefined ? patch : { ...patch, question_count: patch.questions.length };
      const { error } = await getNeon().from("quizzes").update(body).eq("id", quizId);
      if (error !== null) {
        throw new Error(error.message);
      }
    },
    onSuccess: async () => {
      void queryClient.invalidateQueries({ queryKey: ["quizzes"] });
      // Stay pending until the new questions are here, so the next edit never starts from the old list.
      await queryClient.invalidateQueries({ queryKey: ["quiz-detail", quizId] });
    },
    onError: (e) => {
      toast.error(e.message);
    },
  });

  const d = detail.data;
  if (d === undefined) {
    return <p className="text-sm text-muted-foreground">Loading...</p>;
  }
  const editable = d.status === "draft";

  function addQuestion(current: Detail): void {
    const filled = options.map((o) => o.trim());
    const kept: Array<string> = [];
    let answer = -1;
    filled.forEach((o, i) => {
      if (o !== "") {
        if (i === correct) {
          answer = kept.length;
        }
        kept.push(o);
      }
    });
    if (text.trim() === "" || kept.length < 2) {
      toast.error("Enter a question and at least 2 options");
      return;
    }
    if (answer === -1) {
      toast.error("The correct answer option is empty");
      return;
    }
    const q: QuizQuestion = { q: text.trim(), options: kept };
    save.mutate(
      { questions: [...current.questions, q], answer_key: [...current.answer_key, answer] },
      {
        onSuccess: () => {
          toast.success("Question added");
          setText("");
          setOptions(["", "", "", ""]);
          setCorrect(0);
        },
      },
    );
  }

  return (
    <div className="space-y-5">
      <section className="space-y-3 rounded-lg border border-border p-4">
        <h3 className="font-medium">Quiz strategy</h3>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <Label htmlFor="editor-justification">Require justification for each answer</Label>
          <Switch id="editor-justification" disabled={!editable || save.isPending} checked={d.requires_justification} onCheckedChange={(v) => { save.mutate({ requires_justification: v }); }} />
        </div>
        <p className="text-xs text-muted-foreground">{d.requires_justification ? "Each selected answer needs a written reason. Marks are based on the option; reasons are for admin review." : "Simple quiz: no written reason is required."}</p>
        <QuizOptionsEditor
          quizId={quizId}
          editable={editable}
          requiresJustification={d.requires_justification}
          durationMinutes={d.duration_minutes}
        />
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <Label htmlFor="sq">Shuffle questions for each student</Label>
          <Switch id="sq" disabled={!editable} checked={d.shuffle_questions} onCheckedChange={(v) => { save.mutate({ shuffle_questions: v }); }} />
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <Label htmlFor="so">Shuffle answer options</Label>
          <Switch id="so" disabled={!editable} checked={d.shuffle_options} onCheckedChange={(v) => { save.mutate({ shuffle_options: v }); }} />
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <Label htmlFor="qsec">Question Time (Seconds) — 0 = disabled</Label>
          <Input
            id="qsec"
            type="number"
            min={0}
            max={3600}
            className="w-24"
            disabled={!editable}
            defaultValue={d.question_seconds}
            onBlur={(e) => {
              const timer = parseQuestionSeconds(e.target.value);
              if (timer.error !== null || timer.value === null) {
                toast.error(timer.error ?? "Enter the seconds per question");
                e.target.value = String(d.question_seconds);
                return;
              }
              if (timer.value !== d.question_seconds) {
                save.mutate({ question_seconds: timer.value });
              }
            }}
          />
        </div>
        <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
          <Label htmlFor="qps">Questions per Student (blank = all {d.questions.length})</Label>
          <Input
            id="qps"
            type="number"
            min={1}
            max={Math.max(1, d.questions.length)}
            className="w-24"
            disabled={!editable}
            placeholder="All"
            defaultValue={d.questions_per_attempt ?? ""}
            onBlur={(e) => {
              const limit = parseQuestionsPerStudent(e.target.value, d.questions.length);
              if (limit.error !== null) {
                toast.error(limit.error);
                e.target.value = d.questions_per_attempt === null ? "" : String(d.questions_per_attempt);
                return;
              }
              if (limit.value !== d.questions_per_attempt) {
                save.mutate({ questions_per_attempt: limit.value });
              }
            }}
          />
        </div>
        <p className="text-xs text-muted-foreground">
          {d.questions_per_attempt === null
            ? `Every student receives all questions${d.shuffle_questions ? " in a random order" : " in the order of the file"}.`
            : `Each student receives ${d.questions_per_attempt} random questions out of ${d.questions.length}, chosen by the server.`}
        </p>
        {editable ? null : <p className="text-xs text-muted-foreground">Settings and questions can only be changed before the quiz starts.</p>}
      </section>

      {features.has("marks") || features.has("certificate") ? (
        <MarkingEditor
          features={features}
          quizId={quizId}
          editable={editable}
          saving={save.isPending}
          onMarksForAll={(marks) => { save.mutate({ questions: d.questions.map((item) => withMarks(item, marks)) }); }}
        />
      ) : null}

      <section className="space-y-2">
        <h3 className="font-medium">Questions ({d.questions.length})</h3>
        {d.questions.map((item, qi) => (
          <div key={qi} className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-3 rounded-lg border border-border p-3">
            <div className="min-w-0">
              <p className="break-words text-sm font-medium">{qi + 1}. {item.q}</p>
              <p className="mt-1 break-words text-xs text-muted-foreground">
                {item.options.map((o, oi) => `${LETTERS[oi] ?? String(oi + 1)}) ${o}${d.answer_key[qi] === oi ? " ✓" : ""}`).join("   ")}
              </p>
              {features.has("marks") && editable ? (
                <label className="mt-2 flex items-center gap-2 text-xs text-muted-foreground">
                  Marks
                  <Input
                    key={item.marks ?? 1}
                    type="number"
                    min={0.25}
                    max={100}
                    step={0.25}
                    className="h-8 w-20"
                    aria-label={`Marks for question ${qi + 1}`}
                    disabled={save.isPending}
                    defaultValue={item.marks ?? 1}
                    onBlur={(e) => {
                      const marks = parseMarks(e.target.value);
                      if (marks === null) {
                        toast.error("Marks must be more than 0 and at most 100");
                        e.target.value = String(item.marks ?? 1);
                      } else if (marks !== (item.marks ?? 1)) {
                        save.mutate({ questions: d.questions.map((other, i) => (i === qi ? withMarks(other, marks) : other)) });
                      }
                    }}
                  />
                </label>
              ) : item.marks === undefined ? null : <p className="mt-1 text-xs text-muted-foreground">Marks: {item.marks}</p>}
            </div>
            {editable ? (
              <Button
                size="sm"
                variant="ghost"
                className="text-destructive"
                aria-label={`Remove question ${qi + 1}`}
                onClick={() => {
                  const remaining = d.questions.filter((_, i) => i !== qi);
                  save.mutate({
                    questions: remaining,
                    answer_key: d.answer_key.filter((_, i) => i !== qi),
                    questions_per_attempt: clampQuestionsPerStudent(d.questions_per_attempt, remaining.length),
                  });
                }}
              >
                <Trash2 className="size-4" />
              </Button>
            ) : null}
          </div>
        ))}
      </section>

      {features.has("bank") && d.questions.length > 0 ? (
        <section className="space-y-3 rounded-lg border border-border p-4">
          <h3 className="font-medium">Save these questions for later</h3>
          <SaveToBank items={d.questions.map((question, index) => ({ question, answer: d.answer_key[index] ?? 0 }))} />
        </section>
      ) : null}

      {editable ? (
        <section className="space-y-3 rounded-lg border border-border p-4">
          <h3 className="font-medium">Add a question manually</h3>
          <div>
            <Label htmlFor="nq">Question</Label>
            <Input id="nq" value={text} onChange={(e) => { setText(e.target.value); }} />
          </div>
          {options.map((o, i) => (
            <div key={i} className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-3">
              <label className="flex items-center gap-1 text-sm">
                <input type="radio" name="correct" checked={correct === i} onChange={() => { setCorrect(i); }} aria-label={`Option ${LETTERS[i] ?? ""} is correct`} />
                {LETTERS[i]}
              </label>
              <Input
                aria-label={`Option ${LETTERS[i] ?? ""}`}
                value={o}
                onChange={(e) => {
                  const v = e.target.value;
                  setOptions((prev) => prev.map((p, pi) => (pi === i ? v : p)));
                }}
              />
            </div>
          ))}
          <p className="text-xs text-muted-foreground">Select the circle next to the correct option. Options C and D are optional.</p>
          <Button disabled={save.isPending} onClick={() => { addQuestion(d); }}>
            <Plus className="size-4" /> Add question
          </Button>
        </section>
      ) : null}
    </div>
  );
}
