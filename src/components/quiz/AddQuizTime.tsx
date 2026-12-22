import { useState } from "react";
import type { ReactElement } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Clock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { MAX_EXTENSION_MINUTES, extendedDuration } from "@/lib/quiz-deadline";

const QUICK_MINUTES = [5, 10, 15];

// Extends a live quiz for every student; the database trigger refuses shortening or non-live changes.
async function addQuizTime(quizId: string, currentMinutes: number, addMinutes: number): Promise<number> {
  const next = extendedDuration(currentMinutes, addMinutes);
  if (!next.ok) {
    throw new Error(next.error);
  }
  const { data, error } = await supabase
    .from("quizzes")
    .update({ duration_minutes: next.minutes })
    .eq("id", quizId)
    .eq("status", "live")
    .eq("duration_minutes", currentMinutes)
    .select("id");
  if (error !== null) {
    throw new Error(error.message);
  }
  if (data.length === 0) {
    throw new Error("The quiz changed meanwhile (ended or time already added). Refresh and try again.");
  }
  return next.minutes;
}

export function AddQuizTimeButton({
  quiz,
}: {
  quiz: { id: string; title: string; duration_minutes: number };
}): ReactElement {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [custom, setCustom] = useState("");
  const extend = useMutation({
    mutationFn: (minutes: number) => addQuizTime(quiz.id, quiz.duration_minutes, minutes),
    onSuccess: (minutes) => {
      toast.success(`Quiz time is now ${minutes} min. Students see the new time within a few seconds.`);
      setOpen(false);
      setCustom("");
      void queryClient.invalidateQueries({ queryKey: ["quizzes"] });
      void queryClient.invalidateQueries({ queryKey: ["super-quizzes"] });
      void queryClient.invalidateQueries({ queryKey: ["super-quiz", quiz.id] });
    },
    onError: (e) => {
      toast.error(e.message);
    },
  });
  return (
    <>
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          setOpen(true);
        }}
      >
        <Clock className="size-4" /> Add time
      </Button>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (!extend.isPending) {
            setOpen(next);
          }
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="break-words">Add time to "{quiz.title}"</DialogTitle>
            <DialogDescription>
              Every student gets the extra minutes on top of their own timer, including students
              already taking the quiz. Time can be added while the quiz is live, never removed.
              Current duration: {quiz.duration_minutes} min.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-wrap gap-2">
            {QUICK_MINUTES.map((minutes) => (
              <Button
                key={minutes}
                variant="secondary"
                disabled={extend.isPending}
                onClick={() => {
                  extend.mutate(minutes);
                }}
              >
                +{minutes} min
              </Button>
            ))}
          </div>
          <form
            className="flex items-end gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              extend.mutate(Math.trunc(Number(custom)));
            }}
          >
            <div className="flex-1">
              <Label htmlFor={`add-time-${quiz.id}`}>Custom minutes</Label>
              <Input
                id={`add-time-${quiz.id}`}
                type="number"
                min={1}
                max={MAX_EXTENSION_MINUTES}
                value={custom}
                onChange={(e) => {
                  setCustom(e.target.value);
                }}
              />
            </div>
            <Button type="submit" disabled={extend.isPending || custom.trim() === ""}>
              {extend.isPending ? "Adding..." : "Add"}
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
