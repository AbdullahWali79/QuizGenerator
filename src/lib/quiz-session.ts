import { z } from "zod";

export const quizSessionSchema = z.object({
  status: z.enum(["new", "active", "blocked", "requested", "approved", "rejected", "completed"]),
  token: z.string().nullable().optional(),
  started_at: z.string().nullable().optional(),
  name: z.string().nullable().optional(),
  roll: z.string().nullable().optional(),
  duration_minutes: z.number().optional(),
  quiz_status: z.string().optional(),
  // Server clock at the time of the answer (docs/sql/0013_shared_server_timer.sql).
  server_now: z.string().nullable().optional(),
  // Whether the admin has opened answer review (docs/sql/0015_student_result_review.sql).
  review_enabled: z.boolean().optional(),
  // Why the admin disabled this student (docs/sql/0018_student_attendance_disable.sql).
  disabled_reason: z.enum(["absent", "cheating"]).nullable().optional(),
});

export type QuizSession = z.infer<typeof quizSessionSchema>;

export function canBeginQuizSession(status: QuizSession["status"]): boolean {
  return status === "new" || status === "approved";
}

export function focusEventLabel(event: string): string {
  switch (event) {
    case "fullscreen_exit": return "Fullscreen exit";
    case "tab_switch": return "Tab / app / window switch";
    case "keyboard_shortcut": return "Restricted keyboard shortcut";
    case "menu_access": return "Menu / clipboard access";
    case "quiz_closed": return "Quiz closed";
    case "session_reopened": return "Quiz reopened / connection lost";
    default: return "Focus interruption";
  }
}

// Spreads polling, heartbeats and retries across 200 concurrent student devices so requests never synchronize into spikes.
export function jitteredMs(baseMs: number, spreadMs: number, random: () => number = Math.random): number {
  const spread = Math.max(0, Math.trunc(spreadMs));
  if (spread === 0) {
    return Math.max(0, baseMs);
  }
  const offset = Math.min(spread - 1, Math.floor(Math.max(0, random()) * spread));
  return Math.max(0, baseMs + offset);
}

// Retries only genuine network/gateway/rate-limit blips; permanent validation and security rejections fail immediately.
export function isTransientRpcError(message: string): boolean {
  return /failed to fetch|network|timeout|timed out|abort|rate limit|too many requests|502|503|504|connection|temporarily unavailable/iu.test(
    message,
  );
}

export function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export async function callRpcWithRetry<T>(
  invoke: () => PromiseLike<{ data: T; error: { message: string } | null }>,
  baseDelayMs = 400,
  attempt = 1,
  maxAttempts = 3,
): Promise<T> {
  const { data, error } = await invoke();
  if (error === null) {
    return data;
  }
  if (attempt < maxAttempts && isTransientRpcError(error.message)) {
    await waitMs(jitteredMs(baseDelayMs * attempt, Math.max(1, baseDelayMs)));
    return callRpcWithRetry(invoke, baseDelayMs, attempt + 1, maxAttempts);
  }
  throw new Error(error.message);
}

// Mirrors the server rule in quiz_session_action/submit_attempt: an active session that has not
// sent a heartbeat for this long is closed and needs admin approval.
export const SERVER_SESSION_GRACE_MS = 180_000;

// Heartbeats and retries give up on a hung request so a slow network cannot freeze reconnection.
export const QUIZ_RPC_TIMEOUT_MS = 8000;

export function isBrowserOffline(): boolean {
  return typeof navigator !== "undefined" && !navigator.onLine;
}

// Resolves when the browser reports a connection again, or after timeoutMs, whichever comes first.
export function waitForOnline(timeoutMs: number): Promise<void> {
  if (!isBrowserOffline()) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    const done = (): void => {
      window.removeEventListener("online", done);
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, timeoutMs);
    window.addEventListener("online", done);
  });
}
