// Per-question flags for the admin's justifications view and PDF: which question a student was on when a
// focus violation closed the quiz (docs/sql/0019_focus_question_index.sql), so the teacher can take a viva there.

export interface FocusEventForFlags {
  email: string;
  event_type: string;
  occurred_at: string;
  // Original question index; null for reports saved before docs/sql/0019 or without a known question.
  question_index?: number | null;
}

export interface QuestionFlag {
  question_index: number;
  // Short labels, oldest first, without repeats.
  events: Array<string>;
  // Every violation closes the attempt, so a student who went on to submit must have had a retake approved.
  retake_requested: boolean;
}

export interface StudentFlags {
  byQuestion: Map<number, QuestionFlag>;
  // Violations of this student that carry no question (older reports).
  unplaced: number;
}

export function flagEventLabel(event: string): string {
  switch (event) {
    case "keyboard_shortcut": return "Restricted key used";
    case "menu_access": return "Menu / clipboard used";
    case "tab_switch": return "Tab / app switch";
    case "fullscreen_exit": return "Left fullscreen";
    case "quiz_closed": return "Quiz closed";
    case "session_reopened": return "Connection lost";
    default: return "Focus interruption";
  }
}

export function studentFlags(events: ReadonlyArray<FocusEventForFlags>, email: string, submitted: boolean): StudentFlags {
  const mine = events
    .filter((event) => event.email.toLowerCase() === email.toLowerCase())
    .toSorted((a, b) => Date.parse(a.occurred_at) - Date.parse(b.occurred_at));
  const byQuestion = new Map<number, QuestionFlag>();
  let unplaced = 0;
  for (const event of mine) {
    const index = event.question_index ?? null;
    if (index === null) {
      unplaced += 1;
      continue;
    }
    const label = flagEventLabel(event.event_type);
    const flag = byQuestion.get(index) ?? { question_index: index, events: [], retake_requested: submitted };
    if (!flag.events.includes(label)) {
      flag.events.push(label);
    }
    byQuestion.set(index, flag);
  }
  return { byQuestion, unplaced };
}

export function flagText(flag: QuestionFlag): string {
  return [...flag.events, ...(flag.retake_requested ? ["Retake requested"] : [])].join(" + ");
}

// Adds the flags to a result row; submitted rows always count as having needed a retake (see QuestionFlag).
export function attachFlags<T extends { email: string }>(
  row: T,
  events: ReadonlyArray<FocusEventForFlags>,
): T & { question_flags: Array<QuestionFlag>; unplaced_flags: number } {
  const flags = studentFlags(events, row.email, true);
  return Object.assign({}, row, { question_flags: [...flags.byQuestion.values()], unplaced_flags: flags.unplaced });
}
