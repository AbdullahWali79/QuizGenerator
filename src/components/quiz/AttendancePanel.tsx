import type { ReactElement } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, UserCheck } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  attendanceState,
  attendanceStateLabel,
  disableReasonLabel,
  disableStudent,
  enableStudent,
  fetchAttendance,
} from "@/lib/quiz-attendance";
import type { AttendanceRow, DisableReason } from "@/lib/quiz-attendance";
import { SERVER_SESSION_GRACE_MS } from "@/lib/quiz-session";

export const attendanceKey = (quizId: string): Array<string> => ["attendance", quizId];

// Everyone who opened the quiz link. The admin can disable a student (absent: taking it from home;
// cheating) and enable them again. Disabled students are left out of the marks in the results PDF.
export function AttendancePanel({ quizId }: { quizId: string }): ReactElement {
  const queryClient = useQueryClient();
  const attendance = useQuery({
    queryKey: attendanceKey(quizId),
    refetchInterval: 5000,
    queryFn: () => fetchAttendance(quizId),
  });
  const change = useMutation({
    mutationFn: ({ row, reason }: { row: AttendanceRow; reason: DisableReason | null }) =>
      reason === null ? enableStudent(quizId, row.user_id) : disableStudent(quizId, row.user_id, reason),
    onSuccess: (rows, { row, reason }) => {
      queryClient.setQueryData(attendanceKey(quizId), rows);
      toast.success(reason === null ? `${row.student_name} enabled` : `${row.student_name} disabled (${disableReasonLabel(reason).toLowerCase()})`);
    },
    onError: (error) => { toast.error(error.message); },
  });
  const rows = attendance.data ?? [];
  const now = Date.now();
  const states = rows.map((row) => ({ row, state: attendanceState(row, now, SERVER_SESSION_GRACE_MS) }));
  const taking = states.filter((item) => item.state === "taking").length;
  const disabled = states.filter((item) => item.state === "disabled").length;

  const ask = (row: AttendanceRow, reason: DisableReason): void => {
    const why = reason === "absent" ? "absent (not in the university)" : "cheating";
    if (window.confirm(`Disable ${row.student_name} (${row.roll_number}) as ${why}? They are closed out now and their marks are left out of the results.`)) {
      change.mutate({ row, reason });
    }
  };

  return (
    <section className="space-y-3 border-b border-border pb-4" aria-label="Attendance">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-display text-xl font-semibold">Attendance ({rows.length})</h3>
        <p className="text-xs text-muted-foreground">{taking} taking now · {disabled} disabled</p>
      </div>
      {attendance.isError ? <p className="text-sm text-destructive">{attendance.error.message}</p> : attendance.isPending ? <p className="text-muted-foreground">Loading attendance...</p> : rows.length === 0 ? <p className="text-sm text-muted-foreground">No student has opened this quiz yet.</p> : (
        <ul className="max-h-72 divide-y divide-border overflow-auto rounded-md border border-border">
          {states.map(({ row, state }) => (
            <li key={row.user_id} className="flex flex-wrap items-center justify-between gap-3 p-3">
              <div className="min-w-0 flex-1 break-words">
                <p className="font-medium">{row.student_name} · {row.roll_number}</p>
                <p className="break-all text-xs text-muted-foreground">{row.email}</p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <Badge variant={state === "disabled" ? "destructive" : state === "taking" ? "default" : "secondary"}>
                  {state === "disabled" && row.disabled_reason !== null ? `Disabled · ${disableReasonLabel(row.disabled_reason)}` : attendanceStateLabel(state)}
                </Badge>
                {state === "disabled" ? (
                  <Button size="sm" variant="outline" disabled={change.isPending} onClick={() => { change.mutate({ row, reason: null }); }}>
                    <UserCheck className="size-4" /> Enable
                  </Button>
                ) : (
                  <>
                    <Button size="sm" variant="outline" disabled={change.isPending} onClick={() => { ask(row, "absent"); }}>
                      <Ban className="size-4" /> Absent
                    </Button>
                    <Button size="sm" variant="outline" className="text-destructive" disabled={change.isPending} onClick={() => { ask(row, "cheating"); }}>
                      <Ban className="size-4" /> Cheating
                    </Button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
