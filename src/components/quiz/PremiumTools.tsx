import { useState } from "react";
import type { ReactElement } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Library, Sparkles, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { getNeon } from "@/integrations/neon/client";
import type { FeatureSet } from "@/lib/admin-controls";
import { MAX_AI_QUESTIONS, MAX_NOTES_LENGTH } from "@/lib/ai-questions";
import type { AnsweredQuestion } from "@/lib/ai-questions";
import { generateAiQuestions } from "@/lib/ai-questions.functions";
import { readPdfText } from "@/lib/pdf-text";
import { deleteBankQuestions, fetchAiQuota, fetchBankQuestions, fetchBankTopics } from "@/lib/premium";
import { BANK_TOPICS_KEY, QuestionChecklist, SaveToBank, UseInQuiz } from "./QuestionUse";
import type { DraftQuiz } from "./QuestionUse";

const DIFFICULTIES = ["easy", "medium", "hard"] as const;
const LANGUAGES = ["English", "Urdu"] as const;
const QUOTA_KEY = ["ai-quota"];

function AiPanel({ drafts, canSave }: { drafts: ReadonlyArray<DraftQuiz>; canSave: boolean }): ReactElement {
  const queryClient = useQueryClient();
  const [topic, setTopic] = useState("");
  const [notes, setNotes] = useState("");
  const [count, setCount] = useState("10");
  const [difficulty, setDifficulty] = useState<(typeof DIFFICULTIES)[number]>("medium");
  const [language, setLanguage] = useState<(typeof LANGUAGES)[number]>("English");
  const [items, setItems] = useState<Array<AnsweredQuestion>>([]);
  const [chosen, setChosen] = useState<Set<number>>(new Set());
  const quota = useQuery({ queryKey: QUOTA_KEY, queryFn: fetchAiQuota });
  const readPdf = useMutation({
    mutationFn: readPdfText,
    onSuccess: ({ text, cut }) => {
      setNotes(text);
      if (cut) {
        toast.warning("This PDF is long, so only its first part is used. Upload one chapter at a time.");
      }
    },
    onError: (error) => { toast.error(error.message); },
  });
  const generate = useMutation({
    mutationFn: async () => {
      const wanted = Number(count);
      if (!Number.isInteger(wanted) || wanted < 1 || wanted > MAX_AI_QUESTIONS) {
        throw new Error(`Ask for 1 to ${MAX_AI_QUESTIONS} questions at a time`);
      }
      if (topic.trim() === "" && notes.trim() === "") {
        throw new Error("Enter a topic or add notes");
      }
      const token = await getNeon().auth.getJWTToken(false);
      if (token === null) {
        throw new Error("Sign in again to use AI questions");
      }
      const result = await generateAiQuestions({ data: { token, topic, notes, count: wanted, difficulty, language } });
      if (!result.ok) {
        throw new Error(result.error);
      }
      return result.items;
    },
    onSuccess: (made) => {
      setItems(made);
      setChosen(new Set(made.map((_, index) => index)));
    },
    onError: (error) => { toast.error(error.message); },
    onSettled: () => { void queryClient.invalidateQueries({ queryKey: QUOTA_KEY }); },
  });
  const picked = items.filter((_, index) => chosen.has(index));
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_7rem_8rem_8rem]">
        <div className="space-y-1">
          <Label htmlFor="ai-topic" className="text-xs">Topic</Label>
          <Input id="ai-topic" dir="auto" className="h-9" maxLength={300} value={topic} placeholder="Class 9 Biology: cell structure" onChange={(e) => { setTopic(e.target.value); }} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="ai-count" className="text-xs">Questions</Label>
          <Input id="ai-count" className="h-9" type="number" min={1} max={MAX_AI_QUESTIONS} value={count} onChange={(e) => { setCount(e.target.value); }} />
        </div>
        <div className="space-y-1">
          <Label htmlFor="ai-level" className="text-xs">Level</Label>
          <Select value={difficulty} onValueChange={(value) => { setDifficulty(DIFFICULTIES.find((item) => item === value) ?? "medium"); }}>
            <SelectTrigger id="ai-level" className="h-9 capitalize"><SelectValue /></SelectTrigger>
            <SelectContent>{DIFFICULTIES.map((item) => <SelectItem key={item} value={item} className="capitalize">{item}</SelectItem>)}</SelectContent>
          </Select>
        </div>
        <div className="space-y-1">
          <Label htmlFor="ai-language" className="text-xs">Language</Label>
          <Select value={language} onValueChange={(value) => { setLanguage(LANGUAGES.find((item) => item === value) ?? "English"); }}>
            <SelectTrigger id="ai-language" className="h-9"><SelectValue /></SelectTrigger>
            <SelectContent>{LANGUAGES.map((item) => <SelectItem key={item} value={item}>{item}</SelectItem>)}</SelectContent>
          </Select>
        </div>
      </div>
      <div className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <Label htmlFor="ai-notes" className="text-xs">Notes (optional): paste text or choose a PDF</Label>
          <Input
            type="file"
            accept="application/pdf,.pdf"
            aria-label="Choose a PDF of notes"
            className="h-9 w-64"
            disabled={readPdf.isPending}
            onChange={(e) => {
              const file = e.target.files?.item(0) ?? null;
              if (file !== null) {
                readPdf.mutate(file);
              }
            }}
          />
        </div>
        <Textarea id="ai-notes" dir="auto" rows={4} maxLength={MAX_NOTES_LENGTH} value={notes} onChange={(e) => { setNotes(e.target.value); }} />
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={generate.isPending || readPdf.isPending} onClick={() => { generate.mutate(); }}>
          <Sparkles className="size-4" /> {generate.isPending ? "Writing questions..." : readPdf.isPending ? "Reading PDF..." : "Make questions"}
        </Button>
        {quota.data === undefined ? null : (
          <p className="text-sm text-muted-foreground">{Math.max(0, quota.data.limit - quota.data.used)} of {quota.data.limit} AI questions left this month</p>
        )}
      </div>
      {items.length === 0 ? null : (
        <div className="space-y-4 border-t border-border pt-4">
          <p className="text-sm">AI can make mistakes. Read each question and its marked answer, and untick what you do not want.</p>
          <QuestionChecklist items={items} chosen={chosen} onChange={setChosen} />
          <UseInQuiz items={picked} drafts={drafts} />
          {canSave ? <SaveToBank items={picked} /> : null}
        </div>
      )}
    </div>
  );
}

function topicKey(topic: { subject: string; chapter: string }): string {
  return JSON.stringify([topic.subject, topic.chapter]);
}

function BankPanel({ drafts }: { drafts: ReadonlyArray<DraftQuiz> }): ReactElement {
  const queryClient = useQueryClient();
  const [selected, setSelected] = useState("");
  const [chosen, setChosen] = useState<Set<number>>(new Set());
  const topics = useQuery({ queryKey: BANK_TOPICS_KEY, queryFn: fetchBankTopics });
  const topic = topics.data?.find((item) => topicKey(item) === selected);
  const questions = useQuery({
    queryKey: ["bank-questions", topic?.subject, topic?.chapter],
    enabled: topic !== undefined,
    queryFn: () => (topic === undefined ? Promise.resolve([]) : fetchBankQuestions(topic.subject, topic.chapter)),
  });
  const items = questions.data ?? [];
  const picked = items.filter((_, index) => chosen.has(index));
  const remove = useMutation({
    mutationFn: () => deleteBankQuestions(picked.map((item) => item.id)),
    onSuccess: async () => {
      setChosen(new Set());
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: BANK_TOPICS_KEY }),
        queryClient.invalidateQueries({ queryKey: ["bank-questions"] }),
      ]);
    },
    onError: (error) => { toast.error(error.message); },
  });
  if (topics.error !== null) {
    return <p className="text-sm text-destructive">Could not load your question bank: {topics.error.message}</p>;
  }
  if (topics.data?.length === 0) {
    return <p className="text-sm text-muted-foreground">Your question bank is empty. Save AI questions here, or open Manage questions on any quiz and save its questions.</p>;
  }
  return (
    <div className="space-y-4">
      <div className="max-w-md space-y-1">
        <Label htmlFor="bank-topic" className="text-xs">Subject and chapter</Label>
        <Select value={topic === undefined ? "" : selected} onValueChange={(value) => { setSelected(value); setChosen(new Set()); }}>
          <SelectTrigger id="bank-topic" className="h-9"><SelectValue placeholder="Choose a chapter" /></SelectTrigger>
          <SelectContent>
            {(topics.data ?? []).map((item) => (
              <SelectItem key={topicKey(item)} value={topicKey(item)}>
                {item.subject}{item.chapter === "" ? "" : `, ${item.chapter}`} ({item.count})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      {questions.error === null ? null : <p className="text-sm text-destructive">Could not load the questions: {questions.error.message}</p>}
      {items.length === 0 ? null : (
        <>
          <QuestionChecklist items={items} chosen={chosen} onChange={setChosen} />
          <UseInQuiz items={picked.map(({ question, answer }) => ({ question, answer }))} drafts={drafts} />
          <Button
            size="sm"
            variant="ghost"
            className="text-destructive"
            disabled={picked.length === 0 || remove.isPending}
            onClick={() => {
              if (window.confirm(`Delete ${picked.length} questions from your question bank? Quizzes that already use them do not change.`)) {
                remove.mutate();
              }
            }}
          >
            <Trash2 className="size-4" /> Delete chosen questions
          </Button>
        </>
      )}
    </div>
  );
}

export function PremiumTools({ drafts, features }: { drafts: ReadonlyArray<DraftQuiz>; features: FeatureSet }): ReactElement {
  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <Tabs defaultValue={features.has("ai") ? "ai" : "bank"}>
        <TabsList>
          {features.has("ai") ? <TabsTrigger value="ai"><Sparkles className="mr-1.5 size-4" /> AI questions</TabsTrigger> : null}
          {features.has("bank") ? <TabsTrigger value="bank"><Library className="mr-1.5 size-4" /> Question bank</TabsTrigger> : null}
        </TabsList>
        {features.has("ai") ? <TabsContent value="ai" className="mt-4"><AiPanel drafts={drafts} canSave={features.has("bank")} /></TabsContent> : null}
        {features.has("bank") ? <TabsContent value="bank" className="mt-4"><BankPanel drafts={drafts} /></TabsContent> : null}
      </Tabs>
    </section>
  );
}
