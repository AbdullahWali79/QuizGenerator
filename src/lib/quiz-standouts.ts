// Best, average and lowest student of a quiz, for the Results panel and the full PDF report.
// Ties on score are broken by time: time taken (submitted_at minus the student's own start) when known,
// otherwise the submission time. The best and the average student are the faster ones, the lowest the slower one.

export interface StandoutCandidate {
  student_name: string;
  roll_number: string;
  email: string;
  score: number;
  total: number;
  submitted_at: string;
  time_taken_ms?: number | null | undefined;
}

export type StandoutKind = "best" | "average" | "lowest";

export interface Standout<T extends StandoutCandidate> {
  kind: StandoutKind;
  label: string;
  row: T;
  // Other students with exactly the same score as the picked one (the time decided between them).
  tiedWith: number;
}

export const STANDOUT_LABELS: Record<StandoutKind, string> = {
  best: "Best student",
  average: "Average student",
  lowest: "Lowest student",
};

function percent(row: StandoutCandidate): number {
  return row.total > 0 ? row.score / row.total : 0;
}

// Negative when a was faster than b.
function compareTime(a: StandoutCandidate, b: StandoutCandidate): number {
  const aTaken = a.time_taken_ms ?? null;
  const bTaken = b.time_taken_ms ?? null;
  if (aTaken !== null && bTaken !== null && aTaken !== bTaken) {
    return aTaken - bTaken;
  }
  return Date.parse(a.submitted_at) - Date.parse(b.submitted_at);
}

function pick<T extends StandoutCandidate>(
  rows: ReadonlyArray<T>,
  kind: StandoutKind,
  distance: (row: T) => number,
  slowerWins: boolean,
): Standout<T> | null {
  const ordered = rows.toSorted((a, b) => {
    const byScore = distance(a) - distance(b);
    if (byScore !== 0) {
      return byScore;
    }
    return slowerWins ? compareTime(b, a) : compareTime(a, b);
  });
  const first = ordered[0];
  if (first === undefined) {
    return null;
  }
  const tiedWith = rows.filter((row) => row !== first && row.score === first.score && row.total === first.total).length;
  return { kind, label: STANDOUT_LABELS[kind], row: first, tiedWith };
}

export function pickStandouts<T extends StandoutCandidate>(rows: ReadonlyArray<T>): Array<Standout<T>> {
  if (rows.length === 0) {
    return [];
  }
  const average = rows.reduce((sum, row) => sum + percent(row), 0) / rows.length;
  return [
    pick(rows, "best", (row) => -percent(row), false),
    pick(rows, "average", (row) => Math.abs(percent(row) - average), false),
    pick(rows, "lowest", (row) => percent(row), true),
  ].filter((item): item is Standout<T> => item !== null);
}

export function formatDuration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || ms < 0) {
    return "—";
  }
  const seconds = Math.round(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  return minutes > 0 ? `${minutes} min ${seconds % 60} s` : `${seconds} s`;
}

// Time taken from the student's own start (quiz_student_sessions.started_at) to submission.
export function timeTakenMs(startedAt: string | null | undefined, submittedAt: string): number | null {
  if (startedAt === null || startedAt === undefined) {
    return null;
  }
  const taken = Date.parse(submittedAt) - Date.parse(startedAt);
  return Number.isFinite(taken) && taken >= 0 ? taken : null;
}
