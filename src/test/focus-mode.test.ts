import { describe, expect, it } from "vitest";
import { isBlockedQuizShortcut } from "@/lib/focus-mode";

function shortcut(key: string, modifiers: Partial<Pick<KeyboardEvent, "ctrlKey" | "metaKey" | "altKey">> = {}) {
  return {
    key,
    ctrlKey: modifiers.ctrlKey ?? false,
    metaKey: modifiers.metaKey ?? false,
    altKey: modifiers.altKey ?? false,
  };
}

describe("isBlockedQuizShortcut", () => {
  it("blocks browser tab and window shortcuts", () => {
    expect(isBlockedQuizShortcut(shortcut("t", { ctrlKey: true }))).toBe(true);
    expect(isBlockedQuizShortcut(shortcut("Tab", { ctrlKey: true }))).toBe(true);
    expect(isBlockedQuizShortcut(shortcut("Tab", { altKey: true }))).toBe(true);
    expect(isBlockedQuizShortcut(shortcut("w", { metaKey: true }))).toBe(true);
  });

  it("blocks fullscreen, developer tools, and screenshot keys", () => {
    expect(isBlockedQuizShortcut(shortcut("Escape"))).toBe(true);
    expect(isBlockedQuizShortcut(shortcut("F11"))).toBe(true);
    expect(isBlockedQuizShortcut(shortcut("F12"))).toBe(true);
    expect(isBlockedQuizShortcut(shortcut("PrintScreen"))).toBe(true);
    expect(isBlockedQuizShortcut(shortcut("ContextMenu"))).toBe(true);
  });

  it("keeps answer navigation and number keys working", () => {
    expect(isBlockedQuizShortcut(shortcut("Tab"))).toBe(false);
    expect(isBlockedQuizShortcut(shortcut("ArrowDown"))).toBe(false);
    expect(isBlockedQuizShortcut(shortcut(" "))).toBe(false);
    expect(isBlockedQuizShortcut(shortcut("1"))).toBe(false);
  });
});
