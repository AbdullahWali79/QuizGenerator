import { useState } from "react";
import type { ReactElement } from "react";
import { toast } from "sonner";
import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { FileDown, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getNeon } from "@/integrations/neon/client";
import { gradeLabel, scoreBuckets } from "@/lib/quiz-parse";
import { attemptBreakdown, classSummary, finalScore, formatScore, savedAnswers, shownScore } from "@/lib/quiz-results";
import { downloadJustificationsPdf, downloadResultsPdf } from "@/lib/results-pdf";
import type { DisabledRow, PdfBrand } from "@/lib/results-pdf";
import { fetchQuizBranding } from "@/lib/admin-controls";
import { fetchQuizWatermark } from "@/lib/watermark";
import { focusEventLabel } from "@/lib/quiz-session";
import { attachFlags, flagText } from "@/lib/quiz-flags";
import { RetakeRequests } from "@/components/quiz/RetakeRequests";
import { AttendancePanel, attendanceKey } from "@/components/quiz/AttendancePanel";
import { disableReasonLabel, fetchAttendance } from "@/lib/quiz-attendance";
import { justificationResponsesSchema } from "@/lib/quiz-justification";
import { passesCertificate } from "@/lib/certificate";
import { fetchQuizExtras } from "@/lib/premium";
import { CertificateButton } from "@/components/quiz/CertificateButton";
import { QuestionAnalysis } from "@/components/quiz/QuestionAnalysis";
import { formatDuration, pickStandouts, timeTakenMs } from "@/lib/quiz-standouts";

async function fetchPdfBrand(quizId: string): Promise<PdfBrand> {
  const [watermark, branding] = await Promise.all([fetchQuizWatermark(quizId), fetchQuizBranding(quizId)]);
  return { watermark, hideAppBranding: branding.hideAppBranding };
}

export function ResultsPanel({
  quizId,
  title,
  adminEmail,
  analysis = false,
}: {
  quizId: string;
  title: string;
  adminEmail: string;
  // Shows the question analysis, part of the Premium package.
  analysis?: boolean;
}): ReactElement {
  const [downloading, setDownloading] = useState(false);
  const [reasonSearch, setReasonSearch] = useState("");
  const { data, isLoading } = useQuery({
    queryKey: ["attempts", quizId],
    refetchInterval: 5000,
    queryFn: async () => {
      // Students who never pressed Submit get a result from their autosaved answers once the quiz is over
      // (docs/sql/0020). Not applied yet or not over yet: nothing happens.
      await getNeon().rpc("finalize_quiz_attempts", { _quiz_id: quizId });
      const [attempts, sessions] = await Promise.all([
        getNeon()
          .from("attempts")
          // "*" also works before docs/sql/0025 adds marks and max_marks.
          .select("*")
          .eq("quiz_id", quizId)
          .order("score", { ascending: false }),
        getNeon().from("quiz_student_sessions").select("user_id, started_at").eq("quiz_id", quizId),
      ]);
      if (attempts.error !== null) {
        throw new Error(attempts.error.message);
      }
      // Start times only break ties between equal scores; without them the submission time is used.
      const startedAt = new Map((sessions.data ?? []).map((session) => [session.user_id, session.started_at]));
      return attempts.data.map((row) => ({
        id: row.id, user_id: row.user_id, student_name: row.student_name, roll_number: row.roll_number,
        email: row.email, score: row.score, total: row.total, marks: row.marks, max_marks: row.max_marks, submitted_at: row.submitted_at,
        time_taken_ms: timeTakenMs(startedAt.get(row.user_id), row.submitted_at),
        answers: savedAnswers(row.answers),
        justifications: justificationResponsesSchema.parse(row.justifications),
      })).toSorted((a, b) => finalScore(b).score - finalScore(a).score);
    },
  });
  // Same query key as the Attendance section, so both share one request. Before docs/sql/0018 is applied
  // it fails; results then simply show everyone.
  const attendance = useQuery({ queryKey: attendanceKey(quizId), refetchInterval: 5000, queryFn: () => fetchAttendance(quizId) });
  const disabledIds = new Set((attendance.data ?? []).filter((row) => row.disabled_reason !== null).map((row) => row.user_id));
  const allRows = data ?? [];
  const rows = allRows.filter((row) => !disabledIds.has(row.user_id));
  const submittedIds = new Set(allRows.map((row) => row.user_id));
  const disabledRows: Array<DisabledRow> = [];
  for (const entry of attendance.data ?? []) {
    if (entry.disabled_reason !== null) {
      disabledRows.push({
        student_name: entry.student_name, roll_number: entry.roll_number, email: entry.email, reason: entry.disabled_reason,
        disabled_at: entry.disabled_at, submitted: submittedIds.has(entry.user_id),
      });
    }
  }
  const reports = useQuery({
    queryKey: ["focus-violations", quizId],
    refetchInterval: 5000,
    queryFn: async () => {
      const withQuestion = await getNeon().from("quiz_focus_violations")
        .select("id, email, student_name, roll_number, event_type, occurred_at, question_index")
        .eq("quiz_id", quizId).order("occurred_at", { ascending: false });
      if (withQuestion.error === null) {
        return withQuestion.data;
      }
      // Before docs/sql/0019 there is no question_index column; the report still works, without question flags.
      const { data: events, error } = await getNeon().from("quiz_focus_violations")
        .select("id, email, student_name, roll_number, event_type, occurred_at")
        .eq("quiz_id", quizId).order("occurred_at", { ascending: false });
      if (error !== null) {
        throw new Error(error.message);
      }
      return events.map((event) => Object.assign({ question_index: null }, event));
    },
  });
  const events = reports.data ?? [];
  const violationCount = (email: string): number => events.filter((event) => event.email === email).length;
  const needle = reasonSearch.trim().toLowerCase();
  const flaggedRows = rows.map((row) => attachFlags(row, events));
  const reasonRows = flaggedRows.filter((row) => row.justifications.length > 0 && (needle === "" ||
    `${row.student_name} ${row.roll_number} ${row.email}`.toLowerCase().includes(needle)));
  const summary = classSummary(rows);
  // Standouts and the chart use the marks when the quiz had its own marking.
  const finalRows = rows.map((row) => ({ ...row, ...finalScore(row) }));
  const extras = useQuery({ queryKey: ["quiz-extras", quizId], queryFn: () => fetchQuizExtras(quizId) });
  const passMark = extras.data?.certificate_percent ?? null;
  const passed = finalRows.filter((row) => passesCertificate(row.score, row.total, passMark));
  const total = rows[0]?.total ?? 0;
  const standouts = pickStandouts(finalRows);

  return (
    <div className="min-w-0 space-y-4">
      <AttendancePanel quizId={quizId} />
      <RetakeRequests quizId={quizId} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Students" value={String(rows.length)} />
        <Stat label="Total questions" value={String(total)} />
        <Stat label="Average" value={summary.average} />
        <Stat label="Highest" value={summary.highest} />
      </div>
      {standouts.length > 0 ? (
        <div className="grid gap-3 sm:grid-cols-3" aria-label="Best, average and lowest student">
          {standouts.map(({ kind, label, row, tiedWith }) => (
            <div
              key={kind}
              className={`rounded-md border bg-background p-3 ${kind === "best" ? "border-green-600/40" : kind === "lowest" ? "border-destructive/40" : "border-border"}`}
            >
              <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
              <div className="mt-1 truncate font-medium">{row.student_name}</div>
              <div className="truncate text-xs text-muted-foreground">{row.roll_number} · {row.email}</div>
              <div className="mt-1 text-sm">
                <span className="font-semibold">{row.score} / {row.total}</span>{" "}
                <span className="text-muted-foreground">· {gradeLabel(row.score, row.total)} · {formatDuration(row.time_taken_ms)}</span>
              </div>
              {tiedWith > 0 ? (
                <p className="mt-1 text-[11px] text-muted-foreground">
                  Same score as {tiedWith} other{tiedWith === 1 ? "" : "s"}; picked by time taken.
                </p>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
      <div className="h-48 rounded-md border border-border bg-background p-2">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={scoreBuckets(finalRows)}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" />
            <XAxis dataKey="range" fontSize={11} />
            <YAxis allowDecimals={false} fontSize={11} />
            <Tooltip />
            <Bar dataKey="students" fill="var(--primary)" radius={[4, 4, 0, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        {passMark === null ? null : (
          <CertificateButton
            quizId={quizId}
            label={`Certificates PDF (${passed.length} passed)`}
            filename={title}
            certificates={passed.map((row) => ({
              student: row.student_name, roll: row.roll_number, quiz: title, marks: row.score, maxMarks: row.total,
              submittedAt: row.submitted_at, issuer: extras.data?.issuer ?? "",
            }))}
          />
        )}
        <Button
          disabled={isLoading || reports.isPending || reports.isError || downloading || attendance.isPending}
          onClick={() => {
            setDownloading(true);
            void (async (): Promise<void> => {
              try {
                await downloadResultsPdf(title, adminEmail, rows.map((row) => ({ ...row, focus_violations: violationCount(row.email) })), events, disabledRows, await fetchPdfBrand(quizId));
              } catch (error) {
                toast.error(error instanceof Error ? `Could not download PDF: ${error.message}` : "Could not download the report. Please try again.");
              } finally {
                setDownloading(false);
              }
            })();
          }}
        >
          <FileDown className="size-4" /> {downloading ? "Preparing PDF..." : "Download complete PDF"}
        </Button>
      </div>
      <div className="max-h-80 overflow-auto rounded-md border border-border">
        <table className="w-full min-w-[920px] text-sm">
          <thead className="sticky top-0 bg-muted text-left">
            <tr>
              <th className="p-2">#</th>
              <th className="p-2">Name</th>
              <th className="p-2">Roll No</th>
              <th className="p-2">Attempted</th>
              <th className="p-2">Correct</th>
              <th className="p-2">Wrong</th>
              <th className="p-2">Skipped</th>
              <th className="p-2">Score</th>
              <th className="p-2">Grade</th>
              <th className="p-2">Focus exits</th>
              <th className="p-2">Submitted</th>
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <tr>
                <td className="p-3 text-muted-foreground" colSpan={11}>
                  Loading...
                </td>
              </tr>
            ) : null}
            {!isLoading && rows.length === 0 ? (
              <tr>
                <td className="p-3 text-muted-foreground" colSpan={11}>
                  No students have submitted this quiz yet.
                </td>
              </tr>
            ) : null}
            {rows.map((r, i) => {
              const breakdown = attemptBreakdown(r);
              return (
              <tr key={r.id} className="border-t border-border">
                <td className="p-2">{i + 1}</td>
                <td className="p-2">
                  <div>{r.student_name}</div>
                  <div className="text-xs text-muted-foreground">{r.email}</div>
                </td>
                <td className="p-2">{r.roll_number}</td>
                <td className="p-2">{breakdown.attempted}</td>
                <td className="p-2">{breakdown.correct}</td>
                <td className="p-2">{breakdown.wrong}</td>
                <td className="p-2">{breakdown.unattempted}</td>
                <td className="p-2 font-medium">{formatScore(breakdown)}</td>
                <td className="p-2">{gradeLabel(shownScore(breakdown).score, shownScore(breakdown).total)}</td>
                <td className="p-2">{reports.isError ? "Unavailable" : reports.isPending ? "Loading..." : violationCount(r.email)}</td>
                <td className="p-2 whitespace-nowrap text-xs">{new Date(r.submitted_at).toLocaleString()}</td>
              </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {analysis ? <QuestionAnalysis quizId={quizId} attempts={rows} /> : null}
      {disabledRows.length > 0 ? (
        <section className="space-y-2" aria-label="Disabled students">
          <h3 className="font-display text-xl font-semibold">Disabled students ({disabledRows.length})</h3>
          <p className="text-xs text-muted-foreground">Their marks are not shown or counted, in this table and in the PDF.</p>
          <ul className="divide-y divide-border rounded-md border border-border text-sm">
            {disabledRows.map((row) => (
              <li key={`${row.roll_number}-${row.email}`} className="flex flex-wrap items-center justify-between gap-2 p-3">
                <span className="min-w-0 break-words">{row.student_name} · {row.roll_number}<span className="block break-all text-xs text-muted-foreground">{row.email}</span></span>
                <span className="font-medium">{disableReasonLabel(row.reason)}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      {rows.some((row) => row.justifications.length > 0) ? (
        <section className="space-y-3 border-t border-border pt-4" aria-label="Student justifications">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-xl font-semibold">Student justifications</h3>
            <Button
              variant="outline"
              size="sm"
              onClick={() => {
                void (async (): Promise<void> => {
                  try {
                    downloadJustificationsPdf(title, adminEmail, flaggedRows, await fetchPdfBrand(quizId));
                  } catch (error) {
                    toast.error(error instanceof Error ? `Could not download PDF: ${error.message}` : "Could not download the justifications. Please try again.");
                  }
                })();
              }}
            >
              <FileDown className="size-4" /> Download justifications PDF
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">Reasons are for review only. Marks are based on selected options.</p>
          <Input
            type="search"
            value={reasonSearch}
            placeholder="Filter student by name, roll number or email"
            aria-label="Filter students"
            onChange={(event) => { setReasonSearch(event.target.value); }}
          />
          {reasonRows.length === 0 ? <p className="text-sm text-muted-foreground">No student matches this filter.</p> : null}
          {reasonRows.map((row) => {
            const flags = new Map(row.question_flags.map((flag) => [flag.question_index, flag]));
            const answered = new Set(row.justifications.map((response) => response.question_index));
            const silent = row.question_flags.filter((flag) => !answered.has(flag.question_index)).toSorted((a, b) => a.question_index - b.question_index);
            return (
              <details key={row.id} className="rounded-md border border-border p-3">
                <summary className="cursor-pointer text-sm font-medium">
                  {row.student_name} · {row.roll_number}
                  {row.question_flags.length > 0 ? (
                    <span className="ml-2 inline-flex items-center gap-1 rounded bg-destructive/10 px-1.5 py-0.5 text-xs font-medium text-destructive">
                      <TriangleAlert className="size-3" /> {row.question_flags.length} flagged question{row.question_flags.length === 1 ? "" : "s"}
                    </span>
                  ) : null}
                </summary>
                <div className="mt-3 space-y-3">
                  {row.unplaced_flags > 0 ? <p className="text-xs text-muted-foreground">{row.unplaced_flags} more focus violation{row.unplaced_flags === 1 ? "" : "s"} saved without a known question.</p> : null}
                  {row.justifications.map((response) => {
                    const flag = flags.get(response.question_index);
                    return (
                      <div key={response.question_index} className={`space-y-1 border-t border-border pt-3 text-sm break-words ${flag === undefined ? "" : "rounded-md border-destructive/40 bg-destructive/5 px-2"}`}>
                        <p className="font-medium">{response.question_index + 1}. {response.question}</p>
                        <p><span className="text-muted-foreground">Selected option: </span>{response.selected_option}</p>
                        <p className="whitespace-pre-wrap"><span className="text-muted-foreground">Justification: </span>{response.justification}</p>
                        {flag === undefined ? null : (
                          <p className="flex items-center gap-1 text-xs font-semibold text-destructive"><TriangleAlert className="size-3.5" /> {flagText(flag)} - consider a viva on this question</p>
                        )}
                      </div>
                    );
                  })}
                  {silent.map((flag) => (
                    <div key={`silent-${flag.question_index}`} className="space-y-1 rounded-md border border-destructive/40 bg-destructive/5 px-2 py-2 text-sm">
                      <p className="font-medium">{flag.question_index + 1}. (no justification saved)</p>
                      <p className="flex items-center gap-1 text-xs font-semibold text-destructive"><TriangleAlert className="size-3.5" /> {flagText(flag)} - consider a viva on this question</p>
                    </div>
                  ))}
                </div>
              </details>
            );
          })}
        </section>
      ) : null}
      <section className="space-y-3 border-t border-border pt-4">
        <h3 className="font-display text-xl font-semibold">Focus violation report</h3>
        {reports.isError ? <p className="text-destructive">Could not load focus reports. Please try again.</p> : reports.isPending ?
          <p className="text-muted-foreground">Loading focus reports...</p> : events.length === 0 ?
            <p className="text-sm text-muted-foreground">No focus exits recorded.</p> : (
              <div className="max-h-64 overflow-auto rounded-md border border-border">
                <table className="w-full min-w-[820px] text-sm">
                  <thead className="sticky top-0 bg-muted text-left"><tr>
                    <th className="p-2">Student</th><th className="p-2">Roll No</th><th className="p-2">Event</th><th className="p-2">Time</th>
                  </tr></thead>
                  <tbody>{events.map((event) => <tr key={event.id} className="border-t border-border">
                    <td className="p-2">{event.student_name}<div className="text-xs text-muted-foreground">{event.email}</div></td>
                    <td className="p-2">{event.roll_number}</td>
                    <td className="p-2">{focusEventLabel(event.event_type)}</td>
                    <td className="p-2 whitespace-nowrap">{new Date(event.occurred_at).toLocaleString()}</td>
                  </tr>)}</tbody>
                </table>
              </div>
            )}
      </section>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }): ReactElement {
  return (
    <div className="rounded-md border border-border bg-background p-3">
      <div className="text-xs uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="font-display text-2xl font-semibold">{value}</div>
    </div>
  );
}
