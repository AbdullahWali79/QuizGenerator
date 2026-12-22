import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QuizFocusMode } from "@/components/quiz/QuizFocusMode";
import type { FocusViolation } from "@/components/quiz/QuizFocusMode";

describe("quiz focus enforcement", () => {
  let fullscreen: Element | null;
  let hidden: boolean;
  const exit = vi.fn(() => { fullscreen = null; return Promise.resolve(); });

  beforeEach(() => {
    fullscreen = document.documentElement;
    hidden = false;
    Object.defineProperty(document, "fullscreenElement", { configurable: true, get: () => fullscreen });
    Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
    Object.defineProperty(document, "fullscreenEnabled", { configurable: true, value: true });
    Object.defineProperty(document, "exitFullscreen", { configurable: true, value: exit });
    Object.defineProperty(document.documentElement, "requestFullscreen", {
      configurable: true,
      value: vi.fn(() => { fullscreen = document.documentElement; return Promise.resolve(); }),
    });
    exit.mockClear();
  });

  afterEach(() => { cleanup(); });

  it("closes questions after an app switch and cannot resume without approval", () => {
    const report = vi.fn<(event: FocusViolation) => void>();
    render(<QuizFocusMode active onViolation={report} onClose={vi.fn<() => void>()}><p>Question content</p></QuizFocusMode>);
    expect(screen.getByText("Question content")).toBeInTheDocument();
    hidden = true;
    fireEvent(document, new Event("visibilitychange"));
    fireEvent(window, new Event("blur"));
    expect(screen.queryByText("Question content")).not.toBeInTheDocument();
    expect(report).toHaveBeenCalledTimes(1);
    expect(report).toHaveBeenCalledWith("tab_switch");
    hidden = false;
    expect(screen.queryByRole("button", { name: "Resume in fullscreen" })).not.toBeInTheDocument();
    expect(screen.queryByText("Question content")).not.toBeInTheDocument();
    fullscreen = null;
    fireEvent(document, new Event("fullscreenchange"));
    expect(report).toHaveBeenCalledTimes(1);
  });

  it("blocks page-delivered shortcuts but preserves answer navigation", () => {
    const report = vi.fn<(event: FocusViolation) => void>();
    render(<QuizFocusMode active onViolation={report} onClose={vi.fn<() => void>()}><p>Question content</p></QuizFocusMode>);
    const shortcut = new KeyboardEvent("keydown", { key: "t", ctrlKey: true, cancelable: true });
    fireEvent(document, shortcut);
    expect(shortcut.defaultPrevented).toBe(true);
    expect(report).toHaveBeenCalledWith("keyboard_shortcut");
    expect(screen.queryByText("Question content")).not.toBeInTheDocument();
    const navigation = new KeyboardEvent("keydown", { key: "Tab", cancelable: true });
    fireEvent(document, navigation);
    expect(navigation.defaultPrevented).toBe(false);
  });

  it("closes mobile quizzes on app switches even without browser fullscreen support", () => {
    Object.defineProperty(document, "fullscreenEnabled", { configurable: true, value: false });
    fullscreen = null;
    const report = vi.fn<(event: FocusViolation) => void>();
    render(<QuizFocusMode active onViolation={report} onClose={vi.fn<() => void>()}><p>Question content</p></QuizFocusMode>);
    expect(screen.getByText("Question content")).toBeInTheDocument();
    hidden = true;
    fireEvent(document, new Event("visibilitychange"));
    expect(report).toHaveBeenCalledWith("tab_switch");
    expect(screen.queryByText("Question content")).not.toBeInTheDocument();
  });

  it("closes the quiz on context-menu access", () => {
    const report = vi.fn<(event: FocusViolation) => void>();
    render(<QuizFocusMode active onViolation={report} onClose={vi.fn<() => void>()}><p>Question content</p></QuizFocusMode>);
    fireEvent.contextMenu(document);
    expect(report).toHaveBeenCalledWith("menu_access");
    expect(screen.queryByText("Question content")).not.toBeInTheDocument();
  });

  it("closes the quiz on fullscreen exit", () => {
    const report = vi.fn<(event: FocusViolation) => void>();
    render(<QuizFocusMode active onViolation={report} onClose={vi.fn<() => void>()}><p>Question content</p></QuizFocusMode>);
    fullscreen = null;
    fireEvent(document, new Event("fullscreenchange"));
    expect(report).toHaveBeenCalledWith("fullscreen_exit");
    expect(screen.queryByText("Question content")).not.toBeInTheDocument();
  });

  it("releases fullscreen and event handlers after submission or close", () => {
    const report = vi.fn<(event: FocusViolation) => void>();
    const { rerender } = render(<QuizFocusMode active onViolation={report} onClose={vi.fn<() => void>()}><p>Question content</p></QuizFocusMode>);
    rerender(<QuizFocusMode active={false} onViolation={report} onClose={vi.fn<() => void>()}><p>Result</p></QuizFocusMode>);
    fireEvent(window, new Event("blur"));
    expect(report).not.toHaveBeenCalled();
    expect(exit).toHaveBeenCalledTimes(1);
    const shortcut = new KeyboardEvent("keydown", { key: "t", ctrlKey: true, cancelable: true });
    fireEvent(document, shortcut);
    expect(shortcut.defaultPrevented).toBe(false);
  });

  it("ignores Esc and fullscreen exit while waiting for the admin to start", () => {
    const report = vi.fn<(event: FocusViolation) => void>();
    const { rerender } = render(<QuizFocusMode active armed={false} onViolation={report} onClose={vi.fn<() => void>()}><p>Please wait</p></QuizFocusMode>);
    const escape = new KeyboardEvent("keydown", { key: "Escape", cancelable: true });
    fireEvent(document, escape);
    fullscreen = null;
    fireEvent(document, new Event("fullscreenchange"));
    expect(report).not.toHaveBeenCalled();
    expect(screen.getByText("Please wait")).toBeInTheDocument();
    rerender(<QuizFocusMode active armed onViolation={report} onClose={vi.fn<() => void>()}><p>Question content</p></QuizFocusMode>);
    expect(report).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Enter fullscreen" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Enter fullscreen" }));
  });

  it("closes on Esc once the quiz is live", () => {
    const report = vi.fn<(event: FocusViolation) => void>();
    render(<QuizFocusMode active armed onViolation={report} onClose={vi.fn<() => void>()}><p>Question content</p></QuizFocusMode>);
    fireEvent(document, new KeyboardEvent("keydown", { key: "Escape", cancelable: true }));
    expect(report).toHaveBeenCalledWith("keyboard_shortcut");
    expect(screen.queryByText("Question content")).not.toBeInTheDocument();
  });

  it("requires confirmation before closing an unsubmitted quiz", () => {
    const close = vi.fn<() => void>();
    render(<QuizFocusMode active onViolation={vi.fn<(event: FocusViolation) => void>()} onClose={close}><p>Question content</p></QuizFocusMode>);
    fireEvent.click(screen.getByRole("button", { name: /^Close quiz$/u }));
    expect(close).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Close without submitting" }));
    expect(close).toHaveBeenCalledTimes(1);
  });
});