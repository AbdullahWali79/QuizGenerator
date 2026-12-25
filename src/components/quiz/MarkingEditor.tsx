import { useState } from "react";
import type { ReactElement } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getNeon } from "@/integrations/neon/client";
import type { FeatureSet } from "@/lib/admin-controls";
import { parseMarks } from "@/lib/quiz-results";

interface MarkingPatch {
  negative_marks?: number;
  certificate_percent?: number | null;
}

// Negative marking (draft only) and the certificate pass mark (any time), docs/sql/0025_premium_package.sql.
export function MarkingEditor({
  quizId,
  features,
  editable,
  saving,
  onMarksForAll,
}: {
  quizId: string;
  features: FeatureSet;
  editable: boolean;
  saving: boolean;
  onMarksForAll: (marks: number) => void;
}): ReactElement {
  const queryClient = useQueryClient();
  const queryKey = ["quiz-marking", quizId];
  const [forAll, setForAll] = useState("");
  const marking = useQuery({
    queryKey,
    queryFn: async () => {
      const { data, error } = await getNeon().from("quizzes").select("negative_marks, certificate_percent").eq("id", quizId).single();
      if (error !== null) {
        throw new Error(error.message);
      }
      return data;
    },
  });
  const save = useMutation({
    mutationFn: async (patch: MarkingPatch) => {
      const { error } = await getNeon().from("quizzes").update(patch).eq("id", quizId);
      if (error !== null) {
        throw new Error(error.message);
      }
    },
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: ["quiz-extras", quizId] }); },
    onError: (error) => { toast.error(error.message); },
    onSettled: () => queryClient.invalidateQueries({ queryKey }),
  });
  const data = marking.data;
  if (data === undefined) {
    return <p className="text-xs text-muted-foreground">{marking.error === null ? "Loading marking..." : `Could not load marking: ${marking.error.message}`}</p>;
  }
  return (
    <section className="space-y-3 rounded-lg border border-border p-4">
      <h3 className="font-medium">Marks and certificates</h3>
      {features.has("marks") ? (
        <>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <Label htmlFor="mark-all">Marks for every question</Label>
        <div className="flex gap-2">
          <Input id="mark-all" type="number" min={0.25} max={100} step={0.25} className="w-24" disabled={!editable || saving} value={forAll} onChange={(e) => { setForAll(e.target.value); }} />
          <Button
            variant="outline"
            disabled={!editable || saving || forAll === ""}
            onClick={() => {
              const marks = parseMarks(forAll);
              if (marks === null) {
                toast.error("Marks must be more than 0 and at most 100");
                return;
              }
              onMarksForAll(marks);
              setForAll("");
            }}
          >
            Apply
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <Label htmlFor="mark-negative">Marks taken off for each wrong answer (0 = none)</Label>
        <Input
          key={`negative-${data.negative_marks}`}
          id="mark-negative"
          type="number"
          min={0}
          max={100}
          step={0.25}
          className="w-24"
          disabled={!editable || save.isPending}
          defaultValue={data.negative_marks}
          onBlur={(e) => {
            const value = Number(e.target.value);
            if (e.target.value.trim() === "" || !Number.isFinite(value) || value < 0 || value > 100) {
              toast.error("Enter 0 to 100");
              e.target.value = String(data.negative_marks);
            } else if (value !== data.negative_marks) {
              save.mutate({ negative_marks: value });
            }
          }}
        />
      </div>
        </>
      ) : null}
      {features.has("certificate") ? (
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3">
        <Label htmlFor="mark-certificate">Certificate from this percentage (blank = no certificates)</Label>
        <Input
          key={`certificate-${data.certificate_percent ?? "none"}`}
          id="mark-certificate"
          type="number"
          min={1}
          max={100}
          className="w-24"
          placeholder="None"
          disabled={save.isPending}
          defaultValue={data.certificate_percent ?? ""}
          onBlur={(e) => {
            const value = e.target.value.trim() === "" ? null : Number(e.target.value);
            if (value !== null && (!Number.isInteger(value) || value < 1 || value > 100)) {
              toast.error("Enter a whole number from 1 to 100");
              e.target.value = String(data.certificate_percent ?? "");
            } else if (value !== data.certificate_percent) {
              save.mutate({ certificate_percent: value });
            }
          }}
        />
      </div>
      ) : null}
      <p className="text-xs text-muted-foreground">
        Skipped questions lose nothing, and a total never goes below 0. Students who pass download their certificate from the quiz page.
      </p>
    </section>
  );
}
