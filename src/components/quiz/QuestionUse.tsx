import { useState } from "react";
import type { ReactElement } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BookmarkPlus, FilePlus2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { AnsweredQuestion } from "@/lib/ai-questions";
import { addToDraft, createDraft, fetchBankTopics, saveToBank } from "@/lib/premium";
import { reviewOptionText } from "@/lib/result-review";

export const BANK_TOPICS_KEY = ["bank-topics"];

export interface DraftQuiz {
  id: string;
  title: string;
}

// The teacher reads each question, sees the marked answer and unticks what should not be used.
export function QuestionChecklist({
  items,
  chosen,
  onChange,
}: {
  items: ReadonlyArray<AnsweredQuestion>;
  chosen: ReadonlySet<number>;
  onChange: (next: Set<number>) => void;
}): ReactElement {
  const all = items.length > 0 && chosen.size === items.length;
  return (
    <div className="space-y-2">
      <div className="flex items-center gap-2 text-sm">
        <Checkbox id="choose-all" checked={all} onCheckedChange={() => { onChange(new Set(all ? [] : items.map((_, i) => i))); }} />
        <Label htmlFor="choose-all">{chosen.size} of {items.length} questions chosen</Label>
      </div>
      <ol className="max-h-96 divide-y divide-border overflow-y-auto rounded-md border border-border">
        {items.map(({ question, answer }, index) => (
          <li key={index}>
            <label className="flex cursor-pointer items-start gap-3 p-3">
              <Checkbox
                className="mt-0.5"
                checked={chosen.has(index)}
                onCheckedChange={() => {
                  const next = new Set(chosen);
                  if (!next.delete(index)) {
                    next.add(index);
                  }
                  onChange(next);
                }}
              />
              <span className="min-w-0 flex-1 break-words text-sm">
                <span dir="auto" className="block font-medium">{index + 1}. {question.q}</span>
                {question.options.map((_, option) => (
                  <span
                    key={option}
                    dir="auto"
                    className={`block ${option === answer ? "font-medium text-green-700 dark:text-green-400" : "text-muted-foreground"}`}
                  >
                    {reviewOptionText(question.options, option)}{option === answer ? " ✓" : ""}
                  </span>
                ))}
              </span>
            </label>
          </li>
        ))}
      </ol>
    </div>
  );
}

const NEW_QUIZ = "new";

export function UseInQuiz({ items, drafts }: { items: ReadonlyArray<AnsweredQuestion>; drafts: ReadonlyArray<DraftQuiz> }): ReactElement {
  const queryClient = useQueryClient();
  const [target, setTarget] = useState(NEW_QUIZ);
  const [title, setTitle] = useState("");
  const [minutes, setMinutes] = useState("20");
  const draft = drafts.find((quiz) => quiz.id === target);
  const save = useMutation({
    mutationFn: async () => {
      if (draft !== undefined) {
        await addToDraft(draft.id, items);
        return `${items.length} questions added to ${draft.title}`;
      }
      if (title.trim() === "") {
        throw new Error("Enter a quiz title");
      }
      await createDraft(title.trim(), Math.max(1, Math.trunc(Number(minutes)) || 20), items);
      return "Draft quiz created. Check it in Manage questions before you start it.";
    },
    onSuccess: (message) => {
      toast.success(message);
      setTitle("");
      void queryClient.invalidateQueries({ queryKey: ["quizzes"] });
      void queryClient.invalidateQueries({ queryKey: ["quiz-detail"] });
    },
    onError: (error) => { toast.error(error.message); },
  });
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="min-w-40 flex-1 space-y-1">
        <Label htmlFor="use-target" className="text-xs">Put them in</Label>
        <Select value={draft === undefined ? NEW_QUIZ : target} onValueChange={setTarget}>
          <SelectTrigger id="use-target" className="h-9"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={NEW_QUIZ}>A new draft quiz</SelectItem>
            {drafts.map((quiz) => <SelectItem key={quiz.id} value={quiz.id}>{quiz.title}</SelectItem>)}
          </SelectContent>
        </Select>
      </div>
      {draft === undefined ? (
        <>
          <div className="min-w-40 flex-1 space-y-1">
            <Label htmlFor="use-title" className="text-xs">Quiz title</Label>
            <Input id="use-title" className="h-9" value={title} onChange={(e) => { setTitle(e.target.value); }} />
          </div>
          <div className="w-28 space-y-1">
            <Label htmlFor="use-minutes" className="text-xs">Duration (min)</Label>
            <Input id="use-minutes" className="h-9" type="number" min={1} value={minutes} onChange={(e) => { setMinutes(e.target.value); }} />
          </div>
        </>
      ) : null}
      <Button size="sm" className="h-9" disabled={items.length === 0 || save.isPending} onClick={() => { save.mutate(); }}>
        <FilePlus2 className="size-4" /> {save.isPending ? "Saving..." : draft === undefined ? "Create draft" : "Add to draft"}
      </Button>
    </div>
  );
}

export function SaveToBank({ items }: { items: ReadonlyArray<AnsweredQuestion> }): ReactElement {
  const queryClient = useQueryClient();
  const [subject, setSubject] = useState("");
  const [chapter, setChapter] = useState("");
  const topics = useQuery({ queryKey: BANK_TOPICS_KEY, queryFn: fetchBankTopics });
  const known = topics.data ?? [];
  const save = useMutation({
    mutationFn: () => {
      if (subject.trim() === "") {
        return Promise.reject(new Error("Enter a subject"));
      }
      return saveToBank(subject.trim(), chapter.trim(), items);
    },
    onSuccess: (added) => {
      const repeated = items.length - added;
      toast.success(`${added} questions saved to your question bank${repeated > 0 ? `; ${repeated} were already there` : ""}`);
      void queryClient.invalidateQueries({ queryKey: BANK_TOPICS_KEY });
      void queryClient.invalidateQueries({ queryKey: ["bank-questions"] });
    },
    onError: (error) => { toast.error(error.message); },
  });
  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="min-w-40 flex-1 space-y-1">
        <Label htmlFor="bank-subject" className="text-xs">Subject</Label>
        <Input id="bank-subject" list="bank-subjects" className="h-9" maxLength={80} value={subject} onChange={(e) => { setSubject(e.target.value); }} />
        <datalist id="bank-subjects">{[...new Set(known.map((topic) => topic.subject))].map((name) => <option key={name} value={name} />)}</datalist>
      </div>
      <div className="min-w-40 flex-1 space-y-1">
        <Label htmlFor="bank-chapter" className="text-xs">Chapter (optional)</Label>
        <Input id="bank-chapter" list="bank-chapters" className="h-9" maxLength={80} value={chapter} onChange={(e) => { setChapter(e.target.value); }} />
        <datalist id="bank-chapters">
          {known.filter((topic) => topic.subject === subject.trim() && topic.chapter !== "").map((topic) => <option key={topic.chapter} value={topic.chapter} />)}
        </datalist>
      </div>
      <Button size="sm" variant="outline" className="h-9" disabled={items.length === 0 || save.isPending} onClick={() => { save.mutate(); }}>
        <BookmarkPlus className="size-4" /> {save.isPending ? "Saving..." : "Save to question bank"}
      </Button>
    </div>
  );
}
