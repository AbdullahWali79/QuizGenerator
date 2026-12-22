// Mirrors public.quiz_session_ends_at (docs/sql/0012_per_student_timer.sql). Since
// docs/sql/0013_shared_server_timer.sql every student shares the quiz deadline: the server-stamped
// time the admin pressed Start plus duration_minutes. It runs on through interruptions, approved
// retakes and reloads, so every student sees the admin's time and nobody gets extra minutes.

export interface StudentTiming {
  startedAt: string | null | undefined;
  durationMinutes: number | undefined;
}

// Largest live extension an admin can add at once; the server also caps a quiz at 24 hours.
export const MAX_EXTENSION_MINUTES = 240;
export const MAX_QUIZ_MINUTES = 1440;

export function studentDeadlineMs(timing: StudentTiming): number | null {
  if (timing.startedAt === undefined || timing.startedAt === null || timing.durationMinutes === undefined) {
    return null;
  }
  const start = new Date(timing.startedAt).getTime();
  if (Number.isNaN(start)) {
    return null;
  }
  return start + Math.max(0, timing.durationMinutes) * 60_000;
}

// Remaining time; an admin "End quiz" ends every student's time at once.
export function remainingQuizMs(deadlineMs: number | null, nowMs: number, quizEnded: boolean): number | null {
  if (quizEnded) {
    return 0;
  }
  return deadlineMs === null ? null : Math.max(0, deadlineMs - nowMs);
}

// Validates an admin's "Add time" request and returns the new quiz duration, or an error message.
export function extendedDuration(
  currentMinutes: number,
  addMinutes: number,
): { ok: true; minutes: number } | { ok: false; error: string } {
  if (!Number.isInteger(addMinutes) || addMinutes < 1 || addMinutes > MAX_EXTENSION_MINUTES) {
    return { ok: false, error: `Add between 1 and ${MAX_EXTENSION_MINUTES} minutes.` };
  }
  const minutes = currentMinutes + addMinutes;
  if (minutes > MAX_QUIZ_MINUTES) {
    return { ok: false, error: "A quiz cannot be longer than 24 hours." };
  }
  return { ok: true, minutes };
}

export interface QuizCountdown {
  remainingMs: number;
  // Share of the quiz time still left, from 1 (just started) to 0 (time up).
  fraction: number;
}

// The admin's view of a live quiz: time left since the admin pressed Start (duration includes any added time).
export function quizCountdown(
  startedAt: string | null | undefined,
  durationMinutes: number,
  nowMs: number,
): QuizCountdown | null {
  const deadline = studentDeadlineMs({ startedAt, durationMinutes });
  const totalMs = Math.max(0, durationMinutes) * 60_000;
  if (deadline === null || totalMs === 0) {
    return null;
  }
  const remainingMs = Math.max(0, Math.min(totalMs, deadline - nowMs));
  return { remainingMs, fraction: remainingMs / totalMs };
}

// 75 seconds -> "1:15", 3_725 seconds -> "1:02:05".
export function formatClock(ms: number): string {
  const totalSeconds = Math.ceil(Math.max(0, ms) / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  const ss = String(seconds).padStart(2, "0");
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${ss}` : `${minutes}:${ss}`;
}

// Milliseconds until a student may submit (docs/sql/0017_min_submit_time.sql): minSubmitMinutes after the
// shared quiz start, never later than the deadline. 0 when submitting is allowed (also once the quiz has ended).
export function submitLockMs(timing: StudentTiming, minSubmitMinutes: number, nowMs: number, quizEnded: boolean): number {
  if (quizEnded || minSubmitMinutes <= 0 || timing.startedAt === undefined || timing.startedAt === null) {
    return 0;
  }
  const start = new Date(timing.startedAt).getTime();
  if (Number.isNaN(start)) {
    return 0;
  }
  const deadline = studentDeadlineMs(timing);
  const unlockAt = Math.min(start + minSubmitMinutes * 60_000, deadline ?? Number.POSITIVE_INFINITY);
  return Math.max(0, unlockAt - nowMs);
}

// "1:05:09" or "4:09" for a countdown.
export function formatCountdown(ms: number): string {
  const total = Math.ceil(Math.max(0, ms) / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, "0");
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}` : `${minutes}:${seconds}`;
}
