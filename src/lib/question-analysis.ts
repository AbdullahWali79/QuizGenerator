import { questionStats } from "./answer-key-pdf";
import type { SubmittedAnswers } from "./answer-key-pdf";

export type QuestionLevel = "easy" | "medium" | "hard";

export interface QuestionReport {
  index: number;
  asked: number;
  correct: number;
  wrong: number;
  skipped: number;
  correctPercent: number;
  level: QuestionLevel;
  // The wrong option most students picked; null when nobody answered wrongly.
  topWrong: { option: number; count: number } | null;
}

function levelOf(percent: number): QuestionLevel {
  if (percent >= 80) {
    return "easy";
  }
  return percent < 40 ? "hard" : "medium";
}

function wrongChoices(
  answerKey: ReadonlyArray<number>,
  attempts: ReadonlyArray<SubmittedAnswers>,
  indicesByUser: ReadonlyMap<string, ReadonlyArray<number>>,
): Array<Map<number, number>> {
  const counts = answerKey.map(() => new Map<number, number>());
  for (const attempt of attempts) {
    const own = indicesByUser.get(attempt.user_id) ?? [];
    attempt.answers.forEach((choice, position) => {
      const bank = own.length > 0 ? own[position] : position;
      const map = bank === undefined ? undefined : counts[bank];
      if (bank !== undefined && map !== undefined && choice >= 0 && choice !== answerKey[bank]) {
        map.set(choice, (map.get(choice) ?? 0) + 1);
      }
    });
  }
  return counts;
}

// Hardest first (most often answered wrongly); questions no student was given are left out.
export function analyseQuestions(
  answerKey: ReadonlyArray<number>,
  attempts: ReadonlyArray<SubmittedAnswers>,
  indicesByUser: ReadonlyMap<string, ReadonlyArray<number>>,
): Array<QuestionReport> {
  const choices = wrongChoices(answerKey, attempts, indicesByUser);
  return questionStats(answerKey, attempts, indicesByUser)
    .map((stat, index): QuestionReport => {
      const percent = stat.asked === 0 ? 0 : Math.round((stat.correct / stat.asked) * 100);
      const top = [...(choices[index] ?? new Map<number, number>())].toSorted((a, b) => b[1] - a[1])[0];
      return {
        index,
        asked: stat.asked,
        correct: stat.correct,
        wrong: stat.answered - stat.correct,
        skipped: stat.asked - stat.answered,
        correctPercent: percent,
        level: levelOf(percent),
        topWrong: top === undefined ? null : { option: top[0], count: top[1] },
      };
    })
    .filter((report) => report.asked > 0)
    .toSorted((a, b) => b.wrong / b.asked - a.wrong / a.asked || a.correctPercent - b.correctPercent || a.index - b.index);
}
