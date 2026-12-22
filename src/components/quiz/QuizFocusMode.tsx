import { useEffect, useRef, useState } from "react";
import type { ReactElement, ReactNode } from "react";
import { Maximize, ShieldAlert, ShieldCheck, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { isBlockedQuizShortcut, playQuizAlarm, prepareQuizAlarm } from "@/lib/focus-mode";

export type FocusViolation = "fullscreen_exit" | "tab_switch" | "keyboard_shortcut" | "menu_access" | "quiz_closed" | "session_reopened";

export async function enterQuizFullscreen(): Promise<boolean> {
  try {
    prepareQuizAlarm();
    if (!document.fullscreenEnabled) {
      // Mobile browsers without the fullscreen API still support visibility detection.
      return true;
    }
    if (document.fullscreenElement === null) {
      await document.documentElement.requestFullscreen({ navigationUI: "hide" });
    }
    return true;
  } catch {
    toast.error("Fullscreen permission is required to continue.");
    return false;
  }
}

// `active` keeps the focus layout; `armed` turns on violation detection. A quiz waiting for the
// admin to start is active but not armed, so pressing Esc or leaving fullscreen there is harmless.
export function QuizFocusMode({ active, armed = true, children, onViolation, onClose }: {
  active: boolean;
  armed?: boolean;
  children: ReactNode;
  onViolation: (event: FocusViolation) => void;
  onClose: () => void;
}): ReactElement {
  const [blocked, setBlocked] = useState(false);
  const [needsFullscreen, setNeedsFullscreen] = useState(false);
  const [closing, setClosing] = useState(false);
  const incident = useRef(false);
  const awaitingFullscreen = useRef(false);

  useEffect(() => {
    if (!active) {
      setBlocked(false);
      setNeedsFullscreen(false);
      setClosing(false);
      incident.current = false;
      awaitingFullscreen.current = false;
      if (document.fullscreenElement !== null) {
        void document.exitFullscreen().catch(() => null);
      }
      return () => { incident.current = false; };
    }
    if (!armed) {
      awaitingFullscreen.current = false;
      setNeedsFullscreen(false);
      return () => { awaitingFullscreen.current = false; };
    }
    // Fullscreen may have been left while waiting for the start: ask to re-enter instead of closing.
    awaitingFullscreen.current = !incident.current && document.fullscreenEnabled && document.fullscreenElement === null;
    setNeedsFullscreen(awaitingFullscreen.current);
    const interrupt = (event: FocusViolation): void => {
      setBlocked(true);
      if (!incident.current) {
        incident.current = true;
        playQuizAlarm();
        onViolation(event);
      }
    };
    const fullscreenChange = (): void => {
      if (document.fullscreenElement !== null) {
        awaitingFullscreen.current = false;
        setNeedsFullscreen(false);
        return;
      }
      if (document.fullscreenEnabled && !awaitingFullscreen.current) {
        interrupt("fullscreen_exit");
      }
    };
    const visibilityChange = (): void => {
      if (document.hidden) {
        interrupt("tab_switch");
      }
    };
    const blur = (): void => { interrupt("tab_switch"); };
    const keydown = (event: KeyboardEvent): void => {
      if (isBlockedQuizShortcut(event)) {
        event.preventDefault();
        event.stopPropagation();
        interrupt("keyboard_shortcut");
      }
    };
    const prevent = (event: Event): void => {
      event.preventDefault();
      interrupt("menu_access");
    };
    const leave = (): void => { interrupt("quiz_closed"); };
    document.addEventListener("fullscreenchange", fullscreenChange);
    document.addEventListener("visibilitychange", visibilityChange);
    document.addEventListener("keydown", keydown, true);
    document.addEventListener("contextmenu", prevent);
    document.addEventListener("copy", prevent);
    document.addEventListener("cut", prevent);
    document.addEventListener("paste", prevent);
    window.addEventListener("blur", blur);
    window.addEventListener("pagehide", leave);
    return () => {
      document.removeEventListener("fullscreenchange", fullscreenChange);
      document.removeEventListener("visibilitychange", visibilityChange);
      document.removeEventListener("keydown", keydown, true);
      document.removeEventListener("contextmenu", prevent);
      document.removeEventListener("copy", prevent);
      document.removeEventListener("cut", prevent);
      document.removeEventListener("paste", prevent);
      window.removeEventListener("blur", blur);
      window.removeEventListener("pagehide", leave);
    };
  }, [active, armed, onViolation]);

  useEffect(() => () => {
    if (document.fullscreenElement !== null) {
      void document.exitFullscreen().catch(() => null);
    }
  }, []);

  if (!active) {
    return <>{children}</>;
  }

  return (
    <div className="select-none">
      <div className="mb-5 flex items-center justify-between gap-3 border-b border-border pb-3">
        <div className="flex items-center gap-2 text-sm text-primary">
          <ShieldCheck className="size-4 shrink-0" /> Quiz focus mode
        </div>
        <Button variant="ghost" size="sm" onClick={() => { setClosing(true); }}>
          <X className="size-4" /> Close quiz
        </Button>
      </div>
      {closing ? (
        <section className="space-y-4 py-8 text-center" aria-label="Close quiz confirmation">
          <h1 className="font-display text-2xl font-semibold">Close this quiz?</h1>
          <p className="text-muted-foreground">Your answers will not be submitted. Admin approval will be required to take this quiz again.</p>
          <div className="flex flex-wrap justify-center gap-3">
            <Button variant="outline" onClick={() => { setClosing(false); }}>Keep taking quiz</Button>
            <Button variant="destructive" onClick={onClose}>Close without submitting</Button>
          </div>
        </section>
      ) : blocked ? (
        <section className="mx-auto max-w-md space-y-4 py-10 text-center" aria-label="Quiz closed">
          <ShieldAlert className="mx-auto size-10 text-destructive" />
          <h1 className="font-display text-2xl font-semibold">Quiz closed</h1>
          <p className="text-muted-foreground">Admin approval is required before you can take this quiz again.</p>
        </section>
      ) : needsFullscreen ? (
        <section className="mx-auto max-w-md space-y-4 py-10 text-center" aria-label="Quiz started">
          <h1 className="font-display text-2xl font-semibold">The quiz has started</h1>
          <p className="text-muted-foreground">Enter fullscreen to see the questions.</p>
          <Button onClick={() => { void enterQuizFullscreen(); }}><Maximize className="size-4" /> Enter fullscreen</Button>
        </section>
      ) : children}
    </div>
  );
}