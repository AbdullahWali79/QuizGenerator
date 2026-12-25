import { useState } from "react";
import type { ReactElement } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { z } from "zod";
import { Download, FileX } from "lucide-react";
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
import { getNeon } from "@/integrations/neon/client";
import { finalScore } from "@/lib/quiz-results";
import { downloadCsv } from "@/lib/results-pdf";

const cleanupResultSchema = z.object({ deleted: z.number(), live_skipped: z.number() });

function safeName(email: string): string {
  return email.replaceAll(/[^a-z0-9]+/giu, "-");
}

// Every submitted result of one admin's quizzes, as one Excel/CSV file.
async function downloadAdminBackup(adminEmail: string): Promise<number> {
  const { data, error } = await getNeon()
    .from("attempts")
    .select("*, quizzes!inner(title, admin_email, created_at)")
    .eq("quizzes.admin_email", adminEmail)
    .order("submitted_at", { ascending: true });
  if (error !== null) {
    throw new Error(error.message);
  }
  downloadCsv(
    `results-backup-${safeName(adminEmail)}.csv`,
    ["Quiz", "Quiz created", "Name", "Roll No", "Email", "Marks", "Total", "Percent", "Submitted"],
    data.map((r) => ({ ...r, ...finalScore(r) })).map((r) => [
      r.quizzes.title,
      new Date(r.quizzes.created_at).toLocaleDateString(),
      r.student_name,
      r.roll_number,
      r.email,
      String(r.score),
      String(r.total),
      r.total > 0 ? `${Math.round((r.score / r.total) * 100)}%` : "",
      new Date(r.submitted_at).toLocaleString(),
    ]),
  );
  return data.length;
}

export function AdminCleanup({ adminEmail }: { adminEmail: string }): ReactElement {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const backup = useMutation({
    mutationFn: () => downloadAdminBackup(adminEmail),
    onSuccess: (rows) => {
      toast.success(rows === 0 ? "This admin has no results yet" : `Backup downloaded with ${rows} results`);
    },
    onError: (e) => {
      toast.error(e.message);
    },
  });
  const removeFiles = useMutation({
    mutationFn: async () => {
      const { data, error } = await getNeon().rpc("delete_admin_quiz_files", { p_admin_email: adminEmail });
      if (error !== null) {
        throw new Error(error.message);
      }
      const result = cleanupResultSchema.parse(data);
      return { deleted: result.deleted, live: result.live_skipped };
    },
    onSuccess: ({ deleted, live }) => {
      toast.success(`Files deleted from ${deleted} quiz${deleted === 1 ? "" : "zes"}. Results are kept.`);
      if (live > 0) {
        toast.warning(`${live} live quiz${live === 1 ? " was" : "zes were"} skipped. End ${live === 1 ? "it" : "them"} first.`);
      }
      setOpen(false);
      void queryClient.invalidateQueries({ queryKey: ["super-quizzes"] });
      void queryClient.invalidateQueries({ queryKey: ["quizzes"] });
    },
    onError: (e) => {
      toast.error(e.message);
    },
  });
  return (
    <div className="flex flex-wrap gap-2">
      <Button size="sm" variant="outline" disabled={backup.isPending} onClick={() => { backup.mutate(); }}>
        <Download className="size-4" /> {backup.isPending ? "Preparing..." : "Results backup (Excel/CSV)"}
      </Button>
      <Button size="sm" variant="outline" className="text-destructive" onClick={() => { setOpen(true); }}>
        <FileX className="size-4" /> Delete all quiz files
      </Button>
      <AlertDialog
        open={open}
        onOpenChange={(next) => {
          if (!removeFiles.isPending) {
            setOpen(next);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="break-all">Delete all quiz files of {adminEmail}?</AlertDialogTitle>
            <AlertDialogDescription>
              The questions and answer keys of every quiz this admin owns are removed and cannot be brought back. Student
              results stay, and you can still download them. Live quizzes are skipped. Download a results backup first if
              you need one.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={removeFiles.isPending}>Cancel</AlertDialogCancel>
            <Button variant="destructive" disabled={removeFiles.isPending} onClick={() => { removeFiles.mutate(); }}>
              <FileX className="size-4" /> {removeFiles.isPending ? "Deleting..." : "Delete files"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
