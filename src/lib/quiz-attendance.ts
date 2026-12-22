import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";

// Attendance and "disable student" from docs/sql/0018_student_attendance_disable.sql. They go through
// quiz_session_action ('attendance' | 'disable' | 'enable', JSON in _name) because the generated Supabase
// types do not list new functions.
export const disableReasonSchema = z.enum(["absent", "cheating"]);
export type DisableReason = z.infer<typeof disableReasonSchema>;

export const attendanceRowSchema = z.object({
  user_id: z.string(),
  email: z.string(),
  student_name: z.string(),
  roll_number: z.string(),
  status: z.string(),
  started_at: z.string().nullable(),
  last_seen_at: z.string().nullable(),
  disabled_reason: disableReasonSchema.nullable(),
  disabled_at: z.string().nullable(),
  submitted: z.boolean(),
});

export type AttendanceRow = z.infer<typeof attendanceRowSchema>;

const attendanceListSchema = z.array(attendanceRowSchema);

export const ATTENDANCE_SQL_MISSING = "Attendance needs the database update docs/sql/0018_student_attendance_disable.sql.";

export function disableReasonLabel(reason: DisableReason): string {
  return reason === "absent" ? "Absent" : "Cheating";
}

export type AttendanceState = "disabled" | "submitted" | "taking" | "interrupted" | "waiting";

// What the admin sees for a student. A student seen in the last 3 minutes (the server's last-seen window)
// with an active session is "taking" the quiz.
export function attendanceState(row: AttendanceRow, now: number, graceMs: number): AttendanceState {
  if (row.disabled_reason !== null) {
    return "disabled";
  }
  if (row.submitted || row.status === "completed") {
    return "submitted";
  }
  if (row.status === "active") {
    const seen = row.last_seen_at === null ? 0 : Date.parse(row.last_seen_at);
    return now - seen <= graceMs ? "taking" : "interrupted";
  }
  if (row.status === "new") {
    return "waiting";
  }
  return "interrupted";
}

const STATE_LABELS: Record<AttendanceState, string> = {
  disabled: "Disabled",
  submitted: "Submitted",
  taking: "Taking quiz now",
  interrupted: "Interrupted",
  waiting: "Joined",
};

export function attendanceStateLabel(state: AttendanceState): string {
  return STATE_LABELS[state];
}

async function callAttendance(quizId: string, action: "attendance" | "disable" | "enable", payload: string): Promise<Array<AttendanceRow>> {
  const { data, error } = await supabase.rpc("quiz_session_action", { _quiz_id: quizId, _action: action, _name: payload });
  if (error !== null) {
    throw new Error(error.message.includes("invalid session action") ? ATTENDANCE_SQL_MISSING : error.message);
  }
  return attendanceListSchema.parse(data);
}

export function fetchAttendance(quizId: string): Promise<Array<AttendanceRow>> {
  return callAttendance(quizId, "attendance", "");
}

export function disableStudent(quizId: string, userId: string, reason: DisableReason): Promise<Array<AttendanceRow>> {
  return callAttendance(quizId, "disable", JSON.stringify({ user_id: userId, reason }));
}

export function enableStudent(quizId: string, userId: string): Promise<Array<AttendanceRow>> {
  return callAttendance(quizId, "enable", JSON.stringify({ user_id: userId }));
}
