import { useState } from "react";
import type { ReactElement } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Search, Trash2, X } from "lucide-react";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import {
  EMPTY_QUIZ_FILTER,
  QUIZ_STATUS_OPTIONS,
  QUIZ_TYPE_OPTIONS,
  isQuizFilterActive,
  isQuizStatusFilter,
  isQuizTypeFilter,
} from "@/lib/quiz-filter";
import type { QuizFilter } from "@/lib/quiz-filter";

export function QuizFilterBar({
  filter,
  onChange,
  shown,
  total,
  showType,
}: {
  filter: QuizFilter;
  onChange: (next: QuizFilter) => void;
  shown: number;
  total: number;
  showType: boolean;
}): ReactElement {
  const active = isQuizFilterActive(filter);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[12rem] flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            aria-label="Search quizzes"
            className="pl-8"
            placeholder="Search by title or admin email"
            value={filter.search}
            onChange={(e) => {
              onChange({ ...filter, search: e.target.value });
            }}
          />
        </div>
        <Select
          value={filter.status}
          onValueChange={(value) => {
            if (isQuizStatusFilter(value)) {
              onChange({ ...filter, status: value });
            }
          }}
        >
          <SelectTrigger className="w-44" aria-label="Filter by status">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {QUIZ_STATUS_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {showType ? (
          <Select
            value={filter.type}
            onValueChange={(value) => {
              if (isQuizTypeFilter(value)) {
                onChange({ ...filter, type: value });
              }
            }}
          >
            <SelectTrigger className="w-44" aria-label="Filter by quiz type">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {QUIZ_TYPE_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : null}
        {active ? (
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              onChange(EMPTY_QUIZ_FILTER);
            }}
          >
            <X className="size-4" /> Clear
          </Button>
        ) : null}
      </div>
      {active ? (
        <p className="text-xs text-muted-foreground">
          Showing {shown} of {total} quizzes
        </p>
      ) : null}
    </div>
  );
}

async function deleteQuizForever(quizId: string): Promise<void> {
  const { data, error } = await supabase.from("quizzes").delete().eq("id", quizId).select("id");
  if (error !== null) {
    throw new Error(error.message);
  }
  if (data.length === 0) {
    throw new Error(
      "The quiz could not be deleted. Delete its file first, and make sure docs/sql/0011_any_admin_quiz_delete.sql has been run in Supabase.",
    );
  }
}

// Permanently deletes a quiz whose file is already deleted, with all attempts, sessions and focus reports.
export function DeleteQuizButton({
  quiz,
  onDeleted,
}: {
  quiz: { id: string; title: string };
  onDeleted?: () => void;
}): ReactElement {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const remove = useMutation({
    mutationFn: () => deleteQuizForever(quiz.id),
    onSuccess: () => {
      toast.success(`"${quiz.title}" was deleted`);
      setOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["quizzes"] });
      void queryClient.invalidateQueries({ queryKey: ["super-quizzes"] });
      void queryClient.invalidateQueries({ queryKey: ["super-quiz", quiz.id] });
      if (onDeleted !== undefined) {
        onDeleted();
      }
    },
    onError: (e) => {
      toast.error(e.message);
    },
  });
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        className="text-destructive"
        onClick={() => {
          setOpen(true);
        }}
      >
        <Trash2 className="size-4" /> Delete quiz
      </Button>
      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          if (!remove.isPending) {
            setOpen(next);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="break-words">
              Delete "{quiz.title}" permanently?
            </AlertDialogTitle>
            <AlertDialogDescription>
              This removes the quiz together with all student results, retake requests and focus
              reports. It cannot be undone. Download the results first if you still need them.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={remove.isPending}>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={remove.isPending}
              onClick={() => {
                remove.mutate();
              }}
            >
              <Trash2 className="size-4" />{" "}
              {remove.isPending ? "Deleting..." : "Delete permanently"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
