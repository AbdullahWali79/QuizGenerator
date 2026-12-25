import type { ReactElement } from "react";
import { formatScore } from "@/lib/quiz-results";
import type { ResultBreakdown } from "@/lib/quiz-results";

export function ResultBreakdownGrid({ breakdown }: { breakdown: ResultBreakdown }): ReactElement {
  const items: Array<{ label: string; value: string; emphasis?: boolean }> = [
    { label: "Total questions", value: String(breakdown.total) },
    { label: "Attempted", value: String(breakdown.attempted) },
    { label: "Correct", value: String(breakdown.correct) },
    { label: "Wrong", value: String(breakdown.wrong) },
    { label: "Skipped", value: String(breakdown.unattempted) },
    { label: breakdown.marked === undefined ? "Final score" : "Final marks", value: formatScore(breakdown), emphasis: true },
  ];
  return (
    <dl className="mt-6 grid grid-cols-2 gap-3 text-left sm:grid-cols-3" aria-label="Result breakdown">
      {items.map((item) => (
        <div key={item.label} className={`rounded-lg border p-3 ${item.emphasis === true ? "border-primary bg-secondary" : "border-border"}`}>
          <dt className="text-xs text-muted-foreground">{item.label}</dt>
          <dd className={`font-display text-2xl font-semibold ${item.emphasis === true ? "text-primary" : ""}`}>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}
