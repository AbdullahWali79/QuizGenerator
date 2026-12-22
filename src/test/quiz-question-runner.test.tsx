import { useState } from "react";
import type { ReactElement } from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QuizQuestionRunner } from "@/components/quiz/QuizQuestionRunner";

const sampleQuestions = [
  { q: "What is 2 + 2?", options: ["3", "4", "5"] },
  { q: "Capital of Japan?", options: ["Tokyo", "Osaka"] },
  { q: "Boiling point of water?", options: ["90C", "100C"] },
];

function RunnerHarness({
  questionSeconds,
  questionRemainingMs,
  expiredQuestions = [],
  requiresJustification = false,
  onSubmit,
}: {
  questionSeconds: number;
  questionRemainingMs: number;
  expiredQuestions?: ReadonlyArray<boolean>;
  requiresJustification?: boolean;
  onSubmit?: () => void;
}): ReactElement {
  const [current, setCurrent] = useState(0);
  const [answers, setAnswers] = useState<Array<number>>([-1, -1, -1]);
  const [justifications, setJustifications] = useState<Array<string>>(["", "", ""]);
  const [confirmOpen, setConfirmOpen] = useState(false);

  return (
    <QuizQuestionRunner
      title="Physics Test"
      questions={sampleQuestions}
      order={[0, 1, 2]}
      optionOrders={[[0, 1, 2], [0, 1], [0, 1]]}
      current={current}
      answers={answers}
      justifications={justifications}
      remainingMs={15 * 60_000}
      questionSeconds={questionSeconds}
      questionRemainingMs={questionRemainingMs}
      expiredQuestions={expiredQuestions}
      requiresJustification={requiresJustification}
      submitting={false}
      confirmOpen={confirmOpen}
      onSelectAnswer={(qi, oi) => {
        setAnswers((prev) => prev.map((value, index) => (index === qi ? oi : value)));
      }}
      onChangeJustification={(qi, value) => {
        setJustifications((prev) => prev.map((text, index) => (index === qi ? value : text)));
      }}
      onPrevious={() => {
        if (current > 0) {
          setCurrent(current - 1);
        }
      }}
      onNext={() => {
        if (current + 1 < sampleQuestions.length) {
          setCurrent(current + 1);
        }
      }}
      onJumpTo={(position) => {
        if (position >= 0 && position < sampleQuestions.length) {
          setCurrent(position);
        }
      }}
      onOpenSubmitConfirm={() => { setConfirmOpen(true); }}
      onCloseSubmitConfirm={() => { setConfirmOpen(false); }}
      onConfirmSubmit={() => {
        setConfirmOpen(false);
        onSubmit?.();
      }}
    />
  );
}

describe("flexible per-question timer, Previous/Next and bottom question navigator", () => {
  afterEach(() => { cleanup(); });

  it("disables per-question timer when set to 0 and allows Previous/Next and direct clicks in the bottom question table", () => {
    const submitted = vi.fn<() => void>();
    render(<RunnerHarness questionSeconds={0} questionRemainingMs={0} onSubmit={submitted} />);

    expect(screen.getByTestId("total-timer")).toHaveTextContent("15:00");
    expect(screen.queryByTestId("question-timer")).not.toBeInTheDocument();
    expect(screen.getByText("No per-question time limit")).toBeInTheDocument();

    const prevBtn = screen.getByRole("button", { name: /Previous/u });
    const nextBtn = screen.getByRole("button", { name: /^Next$/u });
    expect(prevBtn).toBeDisabled();
    expect(nextBtn).toBeEnabled();

    fireEvent.click(screen.getByLabelText("3"));

    // Jump directly to Question 3 from the bottom Question Navigator table without clicking Next twice
    const navigator = screen.getByLabelText("Question navigator");
    fireEvent.click(within(navigator).getByRole("listitem", { name: "Question 3: Missing" }));
    expect(screen.getByText("Question 3 of 3")).toBeInTheDocument();
    expect(screen.getByText("Boiling point of water?")).toBeInTheDocument();
    fireEvent.click(screen.getByLabelText("100C"));

    // Question 2 is still missing; jump directly to Question 1 via the bottom table and modify the answer
    expect(within(navigator).getByText("Answered: 2")).toBeInTheDocument();
    expect(within(navigator).getByText("Missing: 1")).toBeInTheDocument();
    fireEvent.click(within(navigator).getByRole("listitem", { name: "Question 1: Done" }));
    expect(screen.getByText("Question 1 of 3")).toBeInTheDocument();
    expect(screen.getByLabelText("3")).toBeChecked();
    fireEvent.click(screen.getByLabelText("4"));
    expect(screen.getByLabelText("4")).toBeChecked();

    // Submit early via confirmation modal
    fireEvent.click(screen.getByRole("button", { name: "Submit quiz" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("You have answered 2 of 3 questions. 1 will be counted as skipped.");
    fireEvent.click(screen.getByRole("button", { name: "Yes, submit quiz" }));
    expect(submitted).toHaveBeenCalledTimes(1);
  });

  it("shows countdown, Previous/Next and missing-reason status in the bottom table when per-question timer > 0", () => {
    render(<RunnerHarness questionSeconds={60} questionRemainingMs={45_000} requiresJustification />);

    expect(screen.getByTestId("total-timer")).toHaveTextContent("15:00");
    expect(screen.getByTestId("question-timer")).toHaveTextContent("45s");

    fireEvent.click(screen.getByLabelText("4"));
    const navigator = screen.getByLabelText("Question navigator");
    expect(within(navigator).getByText("Needs reason: 1")).toBeInTheDocument();
    expect(within(navigator).getByRole("listitem", { name: "Question 1: Reason" })).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Why did you select this option?"), {
      target: { value: "2 plus 2 equals 4." },
    });
    expect(within(navigator).getByRole("listitem", { name: "Question 1: Done" })).toBeInTheDocument();

    // Jump forward to Question 3 and back to Question 2 via Previous
    fireEvent.click(within(navigator).getByRole("listitem", { name: "Question 3: Missing" }));
    expect(screen.getByText("Question 3 of 3")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Previous/u }));
    expect(screen.getByText("Question 2 of 3")).toBeInTheDocument();
  });

  it("locks answer and justification editing once a question's timer expires", () => {
    render(
      <RunnerHarness
        questionSeconds={30}
        questionRemainingMs={0}
        expiredQuestions={[true, false, false]}
        requiresJustification
      />,
    );

    expect(screen.getByTestId("question-timer")).toHaveTextContent("0s");
    expect(screen.getByText(/Time for this question has expired/u)).toBeInTheDocument();
    expect(screen.getByLabelText("4")).toBeDisabled();
    expect(screen.getByLabelText("Why did you select this option?")).toBeDisabled();
    expect(screen.getByRole("listitem", { name: "Question 1: Expired" })).toBeInTheDocument();
  });
});
