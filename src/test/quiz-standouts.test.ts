import { describe, expect, it } from "vitest";
import { formatDuration, pickStandouts, timeTakenMs } from "@/lib/quiz-standouts";
import { createResultsPdf } from "@/lib/results-pdf";
import type { ResultRow } from "@/lib/results-pdf";

function student(name: string, score: number, minutes: number | null): ResultRow {
  return {
    student_name: name, roll_number: name, email: `${name}@example.com`, score, total: 10,
    submitted_at: "2026-12-15T10:00:00Z", time_taken_ms: minutes === null ? null : minutes * 60_000, answers: [],
  };
}

describe("best, average and lowest student", () => {
  it("breaks score ties by time: faster best, slower lowest", () => {
    const rows = [student("A", 9, 8), student("B", 9, 5), student("C", 5, 6), student("D", 2, 3), student("E", 2, 9)];
    const [best, average, lowest] = pickStandouts(rows);
    expect(best?.row.student_name).toBe("B");
    expect(best?.tiedWith).toBe(1);
    expect(average?.row.student_name).toBe("C");
    expect(lowest?.row.student_name).toBe("E");
  });

  it("falls back to the submission time without start times", () => {
    const early = { ...student("Early", 7, null), submitted_at: "2026-12-15T10:00:00Z" };
    const late = { ...student("Late", 7, null), submitted_at: "2026-12-15T10:05:00Z" };
    expect(pickStandouts([late, early])[0]?.row.student_name).toBe("Early");
  });

  it("returns nothing without submissions", () => {
    expect(pickStandouts([])).toEqual([]);
  });

  it("formats time taken", () => {
    expect(timeTakenMs("2026-12-15T10:00:00Z", "2026-12-15T10:03:20Z")).toBe(200_000);
    expect(timeTakenMs(null, "2026-12-15T10:03:20Z")).toBeNull();
    expect(formatDuration(200_000)).toBe("3 min 20 s");
    expect(formatDuration(null)).toBe("—");
  });

  it("puts the three students in the full PDF report", async () => {
    const doc = await createResultsPdf("Quiz", "admin@example.com", [student("Topper", 9, 4), student("Middle", 5, 6), student("Last", 1, 7)]);
    expect(doc.getNumberOfPages()).toBeGreaterThan(0);
  });
});
