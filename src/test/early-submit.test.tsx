import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ResultBreakdownGrid } from "@/components/quiz/ResultBreakdownGrid";
import { SubmitConfirmDialog } from "@/components/quiz/SubmitConfirmDialog";
import { buildBreakdown } from "@/lib/quiz-results";

describe("early submission", () => {
  afterEach(() => { cleanup(); });

  it("asks for confirmation and shows answered and skipped counts", () => {
    const cancel = vi.fn<() => void>();
    const confirm = vi.fn<() => void>();
    render(<SubmitConfirmDialog answered={12} total={20} missingReasons={0} busy={false} onCancel={cancel} onConfirm={confirm} />);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByText(/answered 12 of 20 questions\. 8 will be counted as skipped/u)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Keep working" }));
    expect(cancel).toHaveBeenCalledTimes(1);
    expect(confirm).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Yes, submit quiz" }));
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it("warns about selected answers without a written reason and blocks double submits", () => {
    render(<SubmitConfirmDialog answered={3} total={5} missingReasons={2} busy onCancel={vi.fn<() => void>()} onConfirm={vi.fn<() => void>()} />);
    expect(screen.getByText(/2 selected answers have no written reason/u)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Submitting..." })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Keep working" })).toBeDisabled();
  });

  it("blocks submission when selected answers are missing justification and offers jumping to the first one", () => {
    const confirm = vi.fn<() => void>();
    const jump = vi.fn<() => void>();
    render(
      <SubmitConfirmDialog
        answered={1}
        total={3}
        missingReasons={2}
        missingQuestionNumbers={[1, 3]}
        busy={false}
        onCancel={vi.fn<() => void>()}
        onConfirm={confirm}
        onJumpToMissing={jump}
      />,
    );
    expect(screen.getByText(/2 selected answers have no written reason \(Q1, Q3\)/u)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Yes, submit quiz" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "Go to Q1" }));
    expect(jump).toHaveBeenCalledTimes(1);
    expect(confirm).not.toHaveBeenCalled();
  });

  it("shows the full result breakdown", () => {
    render(<ResultBreakdownGrid breakdown={buildBreakdown([0, 1, -1, 2, -1], 2, 5)} />);
    const grid = screen.getByLabelText("Result breakdown");
    expect(grid).toHaveTextContent("Total questions5");
    expect(grid).toHaveTextContent("Attempted3");
    expect(grid).toHaveTextContent("Correct2");
    expect(grid).toHaveTextContent("Wrong1");
    expect(grid).toHaveTextContent("Skipped2");
    expect(grid).toHaveTextContent("Final score2 / 5");
  });
});
